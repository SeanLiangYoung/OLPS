import path from 'node:path'
import { Hono } from 'hono'
import { z } from 'zod'
import { assertValidSchema, canonicalizeLocale, type ManagedSiteSettings, type SchemaName } from '@olps/domain'
import { requireAuth, type AuthVariables } from './auth-middleware.js'
import { ContentError, withContentTransaction, type ContentContext } from './content-sandbox.js'
import { indexContent } from './content-index.js'
import { packageFixedStrings } from './fixed-strings.js'
import { expectedRevision, managedResourceContext, readResource, resourceErrorResponse, resourceRevision, writeResource } from './managed-resource-context.js'

export type LocaleRemovalImpact = {
  pageCount: number
  collectionCount: number
  groupCount: number
  itemCount: number
}

type LocalizedContentRef = 'page' | 'collection' | 'group' | 'item'

function assertCanonicalLocale(code: string): string {
  try {
    if (canonicalizeLocale(code) !== code) throw new ContentError('VALIDATION_FAILED', { field: 'code' })
  } catch (error) {
    if (error instanceof RangeError) throw new ContentError('VALIDATION_FAILED', { field: 'code' })
    throw error
  }
  return code
}

function localizedContentPath(file: string, locale: string): string {
  return /^source\/collections\/[^/]+\.json$/.test(file)
    ? `${file.slice(0, -5)}/index/${locale}.json`
    : `${path.posix.dirname(file)}/${locale}.json`
}

function contentRefFromLocalizedPath(file: string): LocalizedContentRef | null {
  const parts = file.split('/')
  if (parts[1] === 'pages') return 'page'
  if (parts[3] === 'index') return 'collection'
  if (parts[3] === 'groups') return 'group'
  if (parts[3] === 'items') return 'item'
  return null
}

async function listLocalizedContentFiles(context: ContentContext, locale: string): Promise<string[]> {
  const files = await context.workspace.listFiles('source')
  return files
    .filter(file =>
      /^source\/pages\/[^/]+\/page\.json$/.test(file)
      || /^source\/collections\/[^/]+\.json$/.test(file)
      || /^source\/collections\/[^/]+\/(groups|items)\/[^/]+\/(group|item)\.json$/.test(file))
    .map(file => localizedContentPath(file, locale))
    .filter(target => files.includes(target))
}

function countLocalizedContent(files: string[]): LocaleRemovalImpact {
  const impact: LocaleRemovalImpact = { pageCount: 0, collectionCount: 0, groupCount: 0, itemCount: 0 }
  for (const file of files) {
    const ref = contentRefFromLocalizedPath(file)
    if (ref === 'page') impact.pageCount++
    else if (ref === 'collection') impact.collectionCount++
    else if (ref === 'group') impact.groupCount++
    else if (ref === 'item') impact.itemCount++
  }
  return impact
}

export async function addSiteLocale(context: ContentContext, code: string, dir: 'ltr'|'rtl', revision?: string): Promise<{ created: number; settings: ManagedSiteSettings; revision: string }> {
  assertCanonicalLocale(code)
  return withContentTransaction(context, true, async (client, backups) => {
    const bytes = await context.workspace.readFile('source/site-settings.json')
    if (revision && resourceRevision(bytes) !== revision) throw new ContentError('REVISION_CONFLICT')
    const settings = JSON.parse(bytes.toString()) as ManagedSiteSettings
    if (settings.locales.some(locale => locale.code === code)) throw new ContentError('VALIDATION_FAILED', { field: 'code' })
    const files = await context.workspace.listFiles('source')
    const sources = files
      .filter(file =>
        /^source\/pages\/[^/]+\/page\.json$/.test(file)
        || /^source\/collections\/[^/]+\.json$/.test(file)
        || /^source\/collections\/[^/]+\/(groups|items)\/[^/]+\/(group|item)\.json$/.test(file))
      .map(file => localizedContentPath(file, settings.defaultLocale))
    let created = 0
    for (const source of sources) {
      const parts = source.split('/')
      const ref = contentRefFromLocalizedPath(source)
      if (!ref) throw new ContentError('VALIDATION_FAILED', { field: source })
      const id = ref === 'page' || ref === 'collection' ? parts[2] : parts[4]
      const metaPath = ref === 'collection' ? `source/collections/${id}.json` : `${path.posix.dirname(source)}/${ref}.json`
      const meta = JSON.parse((await context.workspace.readFile(metaPath)).toString()) as Record<string, unknown>
      const localized = JSON.parse((await context.workspace.readFile(source)).toString()) as Record<string, unknown>
      localized.locale = code
      localized.sourceHash = null
      localized.updatedAt = new Date().toISOString()
      const target = `${path.posix.dirname(source)}/${code}.json`
      if (files.includes(target)) throw new ContentError('VALIDATION_FAILED', { field: target })
      assertValidSchema((ref === 'collection' ? 'collection-index-locale' : `${ref}-locale`) as SchemaName, localized, target, ref === 'page' ? { pageRole: meta.role as never } : undefined)
      const output = Buffer.from(`${JSON.stringify(localized, null, 2)}\n`)
      await indexContent(client, context.draftId, ref, id, ref === 'page' ? undefined : parts[2], meta, localized, resourceRevision(output))
      await writeResource(context, backups, target, output)
      created++
    }
    for (const kind of ['themes','plugins']) for (const file of await context.workspace.listFiles(kind)) {
      const parts=file.split('/')
      if(parts.length!==4||parts[2]!=='languages'||parts[3]!==`${settings.defaultLocale}.json`)continue
      const target=`${parts.slice(0,3).join('/')}/${code}.json`
      const packageFiles=await context.workspace.listFiles(`${parts[0]}/${parts[1]}/languages`)
      if(!packageFiles.includes(target)) await writeResource(context,backups,target,await context.workspace.readFile(file))
    }
    const strings = JSON.parse((await context.workspace.readFile(`source/i18n/${settings.defaultLocale}.json`)).toString())
    strings.strings = { ...await packageFixedStrings(context,settings.defaultLocale), ...strings.strings }
    await writeResource(context, backups, `source/i18n/${code}.json`, Buffer.from(`${JSON.stringify(strings, null, 2)}\n`))
    const appearance = JSON.parse((await context.workspace.readFile('source/appearance.json')).toString())
    const addLabels = (items: Array<{ label: Record<string,string>; children: unknown[] }>) => { for (const item of items) { item.label[code] = item.label[settings.defaultLocale] ?? ''; addLabels(item.children as typeof items) } }
    for (const menu of Object.values(appearance.menus)) addLabels(menu as Parameters<typeof addLabels>[0])
    await writeResource(context, backups, 'source/appearance.json', Buffer.from(`${JSON.stringify(appearance, null, 2)}\n`))
    settings.locales.push({ code, dir })
    assertValidSchema('site-settings', settings, 'source/site-settings.json')
    const output = Buffer.from(`${JSON.stringify(settings, null, 2)}\n`)
    await writeResource(context, backups, 'source/site-settings.json', output)
    return { created, settings, revision: resourceRevision(output) }
  })
}

export async function siteLocaleRemovalImpact(context: ContentContext, code: string): Promise<LocaleRemovalImpact> {
  assertCanonicalLocale(code)
  return withContentTransaction(context, false, async () => {
    const settings = JSON.parse((await context.workspace.readFile('source/site-settings.json')).toString()) as ManagedSiteSettings
    if (!settings.locales.some(locale => locale.code === code)) throw new ContentError('NOT_FOUND', { field: 'code' })
    if (settings.defaultLocale === code) throw new ContentError('VALIDATION_FAILED', { field: 'code', reason: '默认语言不能移除' })
    return countLocalizedContent(await listLocalizedContentFiles(context, code))
  })
}

export async function removeSiteLocale(context: ContentContext, code: string, revision?: string): Promise<{ removed: LocaleRemovalImpact; settings: ManagedSiteSettings; revision: string }> {
  assertCanonicalLocale(code)
  return withContentTransaction(context, true, async (client, backups) => {
    const bytes = await context.workspace.readFile('source/site-settings.json')
    if (revision && resourceRevision(bytes) !== revision) throw new ContentError('REVISION_CONFLICT')
    const settings = JSON.parse(bytes.toString()) as ManagedSiteSettings
    if (!settings.locales.some(locale => locale.code === code)) throw new ContentError('NOT_FOUND', { field: 'code' })
    if (settings.defaultLocale === code) throw new ContentError('VALIDATION_FAILED', { field: 'code', reason: '默认语言不能移除' })
    if (settings.locales.length <= 1) throw new ContentError('VALIDATION_FAILED', { field: 'code', reason: '至少保留一种语言' })

    const targets = await listLocalizedContentFiles(context, code)
    const removed = countLocalizedContent(targets)
    for (const target of targets) await writeResource(context, backups, target, null)

    await client.query('DELETE FROM pages WHERE draft_id=$1 AND locale=$2', [context.draftId, code])
    await client.query('DELETE FROM collection_indexes WHERE draft_id=$1 AND locale=$2', [context.draftId, code])
    await client.query('DELETE FROM collection_groups WHERE draft_id=$1 AND locale=$2', [context.draftId, code])
    await client.query('DELETE FROM collection_items WHERE draft_id=$1 AND locale=$2', [context.draftId, code])

    await writeResource(context, backups, `source/i18n/${code}.json`, null)

    const appearance = JSON.parse((await context.workspace.readFile('source/appearance.json')).toString()) as {
      menus: Record<string, Array<{ label: Record<string, string>; children: unknown[] }>>
    }
    const stripLabels = (items: Array<{ label: Record<string, string>; children: unknown[] }>) => {
      for (const item of items) {
        delete item.label[code]
        stripLabels(item.children as typeof items)
      }
    }
    for (const menu of Object.values(appearance.menus)) stripLabels(menu)
    await writeResource(context, backups, 'source/appearance.json', Buffer.from(`${JSON.stringify(appearance, null, 2)}\n`))

    for (const file of await context.workspace.listFiles('source/collections')) {
      if (!/^source\/collections\/[^/]+\.json$/.test(file)) continue
      const definition = JSON.parse((await context.workspace.readFile(file)).toString()) as { labels?: Record<string, string> }
      if (!definition.labels || !(code in definition.labels)) continue
      delete definition.labels[code]
      assertValidSchema('collection', definition, file)
      await writeResource(context, backups, file, Buffer.from(`${JSON.stringify(definition, null, 2)}\n`))
    }

    for (const file of await context.workspace.listFiles('source/media')) {
      if (!file.endsWith('.json')) continue
      const media = JSON.parse((await context.workspace.readFile(file)).toString()) as {
        title?: Record<string, string>
        alt?: Record<string, string>
        caption?: Record<string, string>
      }
      let changed = false
      for (const field of ['title', 'alt', 'caption'] as const) {
        const values = media[field]
        if (!values || !(code in values)) continue
        delete values[code]
        changed = true
      }
      if (!changed) continue
      assertValidSchema('media', media, file)
      await writeResource(context, backups, file, Buffer.from(`${JSON.stringify(media, null, 2)}\n`))
    }

    const redirectsBytes = await readResource(context, 'source/redirects.json')
    if (redirectsBytes) {
      const redirects = JSON.parse(redirectsBytes.toString()) as { redirects: Array<{ locale: string }> }
      const next = redirects.redirects.filter(entry => entry.locale !== code)
      if (next.length !== redirects.redirects.length) {
        redirects.redirects = next
        assertValidSchema('redirects', redirects, 'source/redirects.json')
        await writeResource(context, backups, 'source/redirects.json', Buffer.from(`${JSON.stringify(redirects, null, 2)}\n`))
      }
    }

    settings.locales = settings.locales.filter(locale => locale.code !== code)
    assertValidSchema('site-settings', settings, 'source/site-settings.json')
    const output = Buffer.from(`${JSON.stringify(settings, null, 2)}\n`)
    await writeResource(context, backups, 'source/site-settings.json', output)
    return { removed, settings, revision: resourceRevision(output) }
  })
}

export const localeRoutes = new Hono<{Variables: AuthVariables}>()
localeRoutes.post('/drafts/:draftId/locales', requireAuth, async c => {
  try { const body = z.object({ code:z.string().min(2).max(35), dir:z.enum(['ltr','rtl']) }).strict().parse(await c.req.json()); return c.json(await addSiteLocale(await managedResourceContext(c), body.code, body.dir, expectedRevision(c)), 201) }
  catch (error) { return resourceErrorResponse(error,c) }
})
localeRoutes.get('/drafts/:draftId/locales/:code/impact', requireAuth, async c => {
  try { return c.json(await siteLocaleRemovalImpact(await managedResourceContext(c), c.req.param('code')!)) }
  catch (error) { return resourceErrorResponse(error,c) }
})
localeRoutes.delete('/drafts/:draftId/locales/:code', requireAuth, async c => {
  try { return c.json(await removeSiteLocale(await managedResourceContext(c), c.req.param('code')!, expectedRevision(c))) }
  catch (error) { return resourceErrorResponse(error,c) }
})