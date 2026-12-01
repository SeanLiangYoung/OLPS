import type { ContentRef } from '@olps/domain'
import type { SiteModel } from '@olps/render'
import {
  absoluteUrlForGroup,
  absoluteUrlForItem,
  absoluteUrlForPage,
  collectionIndexUrl,
} from '@olps/render'

export type GeneratedLinkIndex = Map<string, ContentRef>

/** 去掉 query/hash，统一成以 `/` 开头、目录路径以 `/` 结尾的形式 */
export function normalizeGeneratedLinkPath(url: string): string {
  const withoutHash = url.trim().split('#')[0] ?? ''
  const withoutQuery = withoutHash.split('?')[0] ?? ''
  if (withoutQuery === '') return '/'
  const withLeading = withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`
  if (withLeading.endsWith('.html')) return withLeading
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`
}

function registerPath(index: GeneratedLinkIndex, path: string, target: ContentRef): void {
  const key = normalizeGeneratedLinkPath(path)
  if (!index.has(key)) index.set(key, target)
}

function registerSlugAliases(
  index: GeneratedLinkIndex,
  locale: string,
  absolute: string,
  target: ContentRef,
): void {
  registerPath(index, absolute, target)
  const localePrefix = `/${locale}/`
  if (absolute.startsWith(localePrefix) && absolute !== localePrefix) {
    registerPath(index, absolute.slice(localePrefix.length - 1), target)
  }
}

/** 从 site model 当前 locale 的 slug / 公开路径建立 path → ContentRef 索引 */
export function buildGeneratedLinkIndex(model: SiteModel, locale: string): GeneratedLinkIndex {
  const index: GeneratedLinkIndex = new Map()

  for (const page of model.pages) {
    const absolute = absoluteUrlForPage(page, locale)
    if (!absolute) continue
    const target: ContentRef = { ref: 'page', id: page.meta.pageId }
    registerSlugAliases(index, locale, absolute, target)
    const slug = page.locales[locale]?.slug
    if (typeof slug === 'string' && slug !== '') {
      registerPath(index, `/${slug}/`, target)
    }
  }

  for (const collection of model.collections) {
    const prefix = collection.definition.prefix
    if (collection.indexLocales[locale]) {
      const absolute = collectionIndexUrl(locale, prefix)
      const target: ContentRef = { ref: 'collection', id: collection.definition.collectionId }
      registerSlugAliases(index, locale, absolute, target)
      registerPath(index, `/${prefix}/`, target)
    }

    for (const group of collection.groups) {
      const absolute = absoluteUrlForGroup(collection, group, locale)
      if (!absolute) continue
      const target: ContentRef = { ref: 'group', id: group.meta.groupId }
      registerSlugAliases(index, locale, absolute, target)
      const slug = group.locales[locale]?.slug
      if (typeof slug === 'string' && slug !== '') {
        registerPath(index, `/${prefix}/${slug}/`, target)
      }
    }

    for (const item of collection.items) {
      const absolute = absoluteUrlForItem(collection, item, locale)
      if (!absolute) continue
      const target: ContentRef = { ref: 'item', id: item.meta.itemId }
      registerSlugAliases(index, locale, absolute, target)
      const slug = item.locales[locale]?.slug
      if (typeof slug === 'string' && slug !== '') {
        registerPath(index, `/${prefix}/${slug}/`, target)
      }
    }
  }

  return index
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function resolveLinkValue(value: unknown, index: GeneratedLinkIndex): unknown {
  if (!isRecord(value)) return value
  if (value.kind !== 'external' || typeof value.url !== 'string') return value
  if (!value.url.startsWith('/')) return value
  const matched = index.get(normalizeGeneratedLinkPath(value.url))
  if (!matched) return value
  return { kind: 'internal', target: { ref: matched.ref, id: matched.id } }
}

function walk(value: unknown, index: GeneratedLinkIndex): unknown {
  if (Array.isArray(value)) return value.map((entry) => walk(entry, index))
  if (!isRecord(value)) return value
  if (typeof value.kind === 'string' && (value.kind === 'external' || value.kind === 'internal')) {
    return resolveLinkValue(value, index)
  }
  const next: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) {
    next[key] = walk(child, index)
  }
  return next
}

/**
 * 将 props 中 external 且 url 以 `/` 开头、能匹配站点对象的 link 改为 internal；
 * 匹配不到则保持 external。
 */
export function resolveGeneratedLinks(
  props: Record<string, unknown>,
  index: GeneratedLinkIndex,
): Record<string, unknown> {
  return walk(props, index) as Record<string, unknown>
}
