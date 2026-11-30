import type { FieldDefinition } from '@olps/domain'
import { loadSiteModel } from '@olps/render'
import {
  ContentError,
  readContent,
  saveContentBatch,
  withContentTransaction,
  type ContentContext,
  type ManagedContent,
} from './content-sandbox.js'
import { assertDraftOrdinaryEditAllowed } from './draft-ordinary-edit-guard.js'
import { nodeRequestSchema, type GenerationNodeRequest } from './jobs/schema.js'
import { shellContentFromNode } from './jobs/shell-content.js'
import { z } from 'zod'

export const saveStructureBodySchema = z.object({
  locale: z.string().min(1),
  nodes: z.array(nodeRequestSchema).min(1),
}).strict()

export type SaveStructureBody = z.infer<typeof saveStructureBodySchema>

type FlatNode = {
  node: GenerationNodeRequest
  parent: GenerationNodeRequest | null
}

function flatten(
  nodes: GenerationNodeRequest[],
  parent: GenerationNodeRequest | null = null,
): FlatNode[] {
  return nodes.flatMap((node) => [
    { node, parent },
    ...flatten(node.children ?? [], node),
  ])
}

function readerFor(context: ContentContext) {
  return {
    readText: async (file: string) => (await context.workspace.readFile(file)).toString(),
    list: async (directory: string) => {
      const files = await context.workspace.listFiles(directory)
      return [...new Set(files.map((file) => file.slice(directory.length + 1).split('/')[0]))].sort()
    },
  }
}

function depthOf(
  nodeId: string,
  byId: Map<string, FlatNode>,
  seen: Set<string> = new Set(),
): number {
  if (seen.has(nodeId)) throw new ContentError('VALIDATION_FAILED', { field: 'parentGroupId' })
  seen.add(nodeId)
  const entry = byId.get(nodeId)
  if (!entry?.parent || entry.parent.ref !== 'group') return 0
  return 1 + depthOf(entry.parent.nodeId, byId, seen)
}

function prepareGroupMeta(
  entry: FlatNode,
  byId: Map<string, FlatNode>,
  levelsByCollection: Map<string, Array<{ levelId: string; name: string }>>,
): GenerationNodeRequest {
  const { node, parent } = entry
  const collectionId = node.collectionId
  if (!collectionId) throw new ContentError('VALIDATION_FAILED', { field: 'collectionId', nodeId: node.nodeId })
  const parentGroupId = parent?.ref === 'group' ? parent.nodeId : (node.meta?.parentGroupId as string | null | undefined) ?? null
  let levelId = typeof node.meta?.levelId === 'string' ? node.meta.levelId : undefined
  if (!levelId) {
    const levels = levelsByCollection.get(collectionId) ?? []
    const depth = parentGroupId ? 1 + depthOf(parentGroupId, byId) : 0
    levelId = levels[depth]?.levelId
  }
  if (!levelId) {
    throw new ContentError('VALIDATION_FAILED', {
      field: 'levelId',
      nodeId: node.nodeId,
      collectionId,
    })
  }
  const order = typeof node.meta?.order === 'number' ? node.meta.order : 0
  return {
    ...node,
    meta: {
      ...node.meta,
      parentGroupId,
      levelId,
      order,
    },
  }
}

/** 待生成条目先填入可通过校验的占位字段，后续生成会覆盖 */
function placeholderFieldValue(field: FieldDefinition, title: string): unknown {
  switch (field.type) {
    case 'text':
      return title.trim() || 'pending'
    case 'richtext':
      return {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: title.trim() || 'pending' }] }],
      }
    case 'number':
      return 0
    case 'boolean':
      return false
    case 'date':
      return new Date().toISOString().slice(0, 10)
    case 'select':
      return field.options?.[0]?.value ?? 'pending'
    case 'table':
      return field.required
        ? [
            Object.fromEntries(
              (field.columns ?? []).map((column) => [column.key, column.type === 'number' ? 0 : 'pending']),
            ),
          ]
        : []
    case 'mediaList':
      if (field.required) {
        throw new ContentError('VALIDATION_FAILED', {
          field: `fields.${field.key}`,
          reason: `内容类型要求填写「${field.label}」，当前无法自动创建待生成条目`,
        })
      }
      return []
    case 'media':
    case 'reference':
    case 'link':
      if (field.required) {
        throw new ContentError('VALIDATION_FAILED', {
          field: `fields.${field.key}`,
          reason: `内容类型要求填写「${field.label}」，当前无法自动创建待生成条目`,
        })
      }
      return null
    default:
      return null
  }
}

function applyItemFieldPlaceholders(
  content: ManagedContent,
  fields: FieldDefinition[],
): ManagedContent {
  if (content.ref !== 'item') return content
  const shared = { ...(content.meta.fields as Record<string, unknown>) }
  const localized = { ...(content.locale.fields as Record<string, unknown>) }
  for (const field of fields) {
    if (!field.required) {
      if (field.translatable) localized[field.key] = localized[field.key] ?? null
      else shared[field.key] = shared[field.key] ?? null
      continue
    }
    if (field.translatable) {
      if (localized[field.key] == null || localized[field.key] === '') {
        localized[field.key] = placeholderFieldValue(field, String(content.locale.title ?? ''))
      }
    } else if (shared[field.key] == null || shared[field.key] === '') {
      shared[field.key] = placeholderFieldValue(field, String(content.locale.title ?? ''))
    }
  }
  return {
    ...content,
    meta: { ...content.meta, fields: shared },
    locale: { ...content.locale, fields: localized },
  }
}

function sortKey(content: ManagedContent): number {
  return ['collection', 'group', 'item', 'page'].indexOf(content.ref)
}

function groupDepth(content: ManagedContent, byKey: Map<string, ManagedContent>, ancestors: Set<string> = new Set()): number {
  if (content.ref !== 'group' || !content.meta.parentGroupId) return 0
  const key = `group:${content.meta.parentGroupId}`
  if (ancestors.has(key)) throw new ContentError('VALIDATION_FAILED', { field: 'parentGroupId' })
  ancestors.add(key)
  const parent = byKey.get(key)
  return parent ? 1 + groupDepth(parent, byKey, ancestors) : 0
}

/** 将结构树写入草稿：已存在的跳过，新建内容为 draft 且 blocks 为空（待生成） */
export async function saveStructure(
  context: ContentContext,
  body: SaveStructureBody,
): Promise<{ created: string[]; skipped: string[] }> {
  const nodes = body.nodes
  const flat = flatten(nodes)
  if (new Set(flat.map((entry) => entry.node.nodeId)).size !== flat.length) {
    throw new ContentError('VALIDATION_FAILED', { field: 'nodeId' })
  }

  await withContentTransaction(context, false, async (client) => {
    const row = await client.query('SELECT * FROM site_drafts WHERE draft_id=$1', [context.draftId])
    assertDraftOrdinaryEditAllowed(row.rows[0])
  })

  const model = await loadSiteModel(readerFor(context))
  if (!model.settings.locales.some((locale) => locale.code === body.locale)) {
    throw new ContentError('VALIDATION_FAILED', { field: 'locale' })
  }

  const levelsByCollection = new Map(
    model.collections.map((collection) => [
      collection.definition.collectionId,
      collection.definition.levels.map((level) => ({ levelId: level.levelId, name: level.name })),
    ]),
  )
  const fieldsByCollection = new Map(
    model.collections.map((collection) => [
      collection.definition.collectionId,
      collection.definition.fields as FieldDefinition[],
    ]),
  )
  const byId = new Map(flat.map((entry) => [entry.node.nodeId, entry]))

  const created: string[] = []
  const skipped: string[] = []
  const pending: Array<{ content: ManagedContent; revision: null }> = []

  for (const entry of flat) {
    let node = entry.node
    if (node.ref === 'group') node = prepareGroupMeta(entry, byId, levelsByCollection)
    if ((node.ref === 'group' || node.ref === 'item') && !node.collectionId) {
      throw new ContentError('VALIDATION_FAILED', { field: 'collectionId', nodeId: node.nodeId })
    }
    if (node.ref === 'collection' && Array.isArray(node.meta?.levels)) {
      levelsByCollection.set(
        node.nodeId,
        (node.meta.levels as Array<{ levelId: string; name: string }>).map((level) => ({
          levelId: level.levelId,
          name: level.name,
        })),
      )
    }
    if (node.ref === 'collection' && Array.isArray(node.meta?.fields)) {
      fieldsByCollection.set(node.nodeId, node.meta.fields as FieldDefinition[])
    }
    try {
      await readContent(context, node.ref, node.nodeId, body.locale)
      skipped.push(node.nodeId)
    } catch (error) {
      if (!(error instanceof ContentError && error.code === 'NOT_FOUND')) throw error
      let content = shellContentFromNode(node, body.locale)
      if (content.ref === 'collection') {
        levelsByCollection.set(
          node.nodeId,
          (content.meta.levels as Array<{ levelId: string; name: string }> | undefined)?.map((level) => ({
            levelId: level.levelId,
            name: level.name,
          })) ?? [],
        )
        fieldsByCollection.set(node.nodeId, (content.meta.fields as FieldDefinition[] | undefined) ?? [])
      }
      if (content.ref === 'item') {
        const fields = fieldsByCollection.get(String(content.collectionId)) ?? []
        content = applyItemFieldPlaceholders(content, fields)
      }
      pending.push({ content, revision: null })
      created.push(node.nodeId)
    }
  }

  if (!pending.length) return { created, skipped }

  const byKey = new Map(pending.map((change) => [`${change.content.ref}:${String(change.content.meta[`${change.content.ref}Id`])}`, change.content]))
  pending.sort((a, b) => {
    const rank = sortKey(a.content) - sortKey(b.content)
    if (rank !== 0) return rank
    return groupDepth(a.content, byKey) - groupDepth(b.content, byKey)
  })

  await saveContentBatch(context, pending)
  return { created, skipped }
}
