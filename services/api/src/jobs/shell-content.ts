import type { CmsJobRequest } from './schema.js'
import type { ManagedContent } from '../content-sandbox.js'
import { prefixFromNodeTitle, slugFromNodeTitle } from './normalize-special-page-slug.js'

export type ShellNode = NonNullable<CmsJobRequest['node']>

/** 按结构节点创建待生成的空内容（draft、blocks 为空） */
export function shellContentFromNode(node: ShellNode, locale: string): ManagedContent {
  const now = new Date().toISOString()
  const role = node.ref === 'page' ? (node.meta?.role as string | null | undefined) ?? null : null
  const meta: Record<string, unknown> = {
    schemaVersion: 1,
    [`${node.ref}Id`]: node.nodeId,
    status: 'draft',
    createdAt: now,
    updatedAt: now,
    ...node.meta,
  }
  if (node.ref === 'page') Object.assign(meta, { role: role ?? null, template: meta.template ?? 'page' })
  if (node.ref === 'item') {
    Object.assign(meta, {
      primaryGroupId: meta.primaryGroupId ?? null,
      groupIds: meta.groupIds ?? [],
      order: meta.order ?? 0,
      publishedAt: null,
      fields: meta.fields ?? {},
    })
  }
  if (node.ref === 'collection') {
    Object.assign(meta, {
      name: node.title,
      labels: { [locale]: node.title },
      prefix: prefixFromNodeTitle(node.title, node.nodeId, meta.prefix),
      levels: meta.levels ?? [],
      fields: meta.fields ?? [],
      structuredData: meta.structuredData ?? null,
      feed: meta.feed ?? false,
    })
  }
  if (node.ref === 'group') {
    Object.assign(meta, {
      parentGroupId: meta.parentGroupId ?? null,
      levelId: meta.levelId,
      order: meta.order ?? 0,
    })
  }
  const localized: Record<string, unknown> = {
    schemaVersion: 1,
    locale,
    slug: slugFromNodeTitle(node.title, role, node.nodeId),
    title: node.title,
    summary: '',
    cover: null,
    seo: { title: node.title.slice(0, 60), description: '', ogImage: null },
    blocks: [],
    sourceHash: null,
    updatedAt: now,
  }
  if (node.ref === 'collection') delete localized.slug
  if (node.ref === 'item') localized.fields = {}
  return {
    ref: node.ref,
    meta,
    locale: localized,
    ...(node.collectionId ? { collectionId: node.collectionId } : {}),
  }
}
