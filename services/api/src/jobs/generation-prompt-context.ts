import type { SiteModel } from '@olps/render'
import {
  absoluteUrlForGroup,
  absoluteUrlForItem,
  absoluteUrlForPage,
  collectionIndexUrl,
} from '@olps/render'

export type GenerationKnowledgeDocument = {
  documentId: string
  title: string
  content: string
}

export type GenerationKnowledgeAsset = {
  assetId: string
  role: string | null
  sourcePath: string
  mimeType: string
  caption: string | null
  width: number | null
  height: number | null
}

export type GenerationLinkTarget = {
  ref: 'page' | 'collection' | 'group' | 'item'
  id: string
  title: string
  path: string
}

export type OutlineCatalogueBlock = {
  type: string
  name: string
  description: string
  accepts: string[]
  fieldTypes: string[]
}

export type BlockPromptField = {
  key: string
  type: string
  label: string
  required: boolean
  translatable: boolean
}

/** 大纲步骤：只返回 id/type/requirements */
export const OUTLINE_GENERATION_OUTPUT =
  '{blocks:[{id,type,requirements}]} 只返回区块大纲。每个元素只能包含 id、type、requirements 三个字符串字段，禁止返回 props、text、content、heading 等正文或属性。'

/** 区块步骤：顶层只能 props + children，禁止抄写 ManagedContent 外壳 */
export const BLOCK_GENERATION_OUTPUT =
  '顶层只能是 {props, children}。props 必须符合本区块 fields 与 fieldShapes；无子区块时 children 为 []。禁止返回 ref、meta、locale、id、type、blocks、seo、title、summary 等页面或内容对象字段。'

export const BLOCK_GENERATION_SHAPE_REMINDER =
  '上一次输出不是 {props, children} 形状。本次顶层只能包含 props 与 children，禁止返回 ref、meta、locale。'

/** 新建空壳：只返回 locale 语言文件，禁止回传 ManagedContent 的 ref/meta */
export const LOCALE_SHELL_GENERATION_OUTPUT =
  '顶层只能是 {locale:...}。locale 含 schemaVersion:1、locale、适用于 URL 的英文 slug（collection 没有 slug）、title、summary、cover、seo、blocks 空数组、sourceHash:null、updatedAt；item 还需要 fields。pageRole 为 home 或 not-found 时 slug 必须为空字符串，其余页面与条目的 slug 不得为空。禁止返回 ref、meta 或整页内容对象。'

export const LOCALE_SHELL_GENERATION_SHAPE_REMINDER =
  '上一次输出不是 {locale:...} 形状。本次顶层只能包含 locale，禁止返回 ref、meta。'

/** 翻译：只返回包在 locale 里的完整目标语言文件 */
export const TRANSLATE_LOCALE_OUTPUT =
  '顶层只能是 {locale:...}。locale 为完整目标语言文件：在源语言文件基础上翻译全部可见文字，locale 字段改为 targetLocale，保持 schemaVersion、slug、cover、seo、blocks 的 id/type/children 结构及所有媒体 ID 与站内引用不变；item 保留 fields。禁止把 title、slug、blocks、seo 等语言文件字段直接放在顶层，禁止返回 ref、meta。'

export const TRANSLATE_LOCALE_SHAPE_REMINDER =
  '上一次输出不是 {locale:...} 形状。本次顶层只能包含 locale（值为完整语言文件对象），禁止把 title、slug、blocks、seo 放在顶层，禁止返回 ref、meta。'

/** 搜索引擎信息：只返回单个节点的 seo 对象 */
export const SEO_GENERATION_OUTPUT =
  '顶层只能是 {seo:{title,description,ogImage}}。title 最多 60 字符，description 最多 160 字符，ogImage 为 null 或 {mediaId}。禁止返回 pages、nodes、blocks、locale、ref、meta、整站结构或其他字段。'

export const SEO_GENERATION_SHAPE_REMINDER =
  '上一次输出不是 {seo:...} 形状。本次顶层只能包含 seo（含 title、description、ogImage），禁止返回 pages、nodes、blocks、locale、ref、meta。'

function fieldsNeedLink(fields: Array<{ type: string }>): boolean {
  return fields.some((field) => field.type === 'link')
}

function fieldsNeedMedia(fields: Array<{ type: string }>): boolean {
  return fields.some((field) => field.type === 'media' || field.type === 'mediaList')
}

/** 组装大纲模型调用的精简上下文 */
export function buildOutlinePromptContext(input: {
  locale: string
  pageRole: string | null
  title: string
  requirements: string
  knowledge: GenerationKnowledgeDocument[]
  knowledgeAssets: GenerationKnowledgeAsset[]
  blocks: OutlineCatalogueBlock[]
  mediaGuidance: string
}): Record<string, unknown> {
  return {
    locale: input.locale,
    pageRole: input.pageRole,
    title: input.title,
    requirements: input.requirements,
    knowledge: input.knowledge,
    knowledgeAssets: input.knowledgeAssets,
    mediaGuidance: input.mediaGuidance,
    blocks: input.blocks,
    output: OUTLINE_GENERATION_OUTPUT,
  }
}

/** 组装单区块（含 rewrite_block）模型调用的精简上下文 */
export function buildBlockPromptContext(input: {
  locale: string
  pageRole: string | null
  title: string
  knowledge: GenerationKnowledgeDocument[]
  knowledgeAssets: GenerationKnowledgeAsset[]
  linkTargets: GenerationLinkTarget[]
  block: { id: string; type: string; requirements: string }
  fields: BlockPromptField[]
  fieldShapes: Record<string, unknown>
  mediaGuidance: string
  existingProps?: Record<string, unknown>
}): Record<string, unknown> {
  const context: Record<string, unknown> = {
    locale: input.locale,
    pageRole: input.pageRole,
    title: input.title,
    knowledge: input.knowledge,
    block: input.block,
    fields: input.fields,
    fieldShapes: input.fieldShapes,
    mediaGuidance: input.mediaGuidance,
    output: BLOCK_GENERATION_OUTPUT,
  }
  if (fieldsNeedMedia(input.fields)) context.knowledgeAssets = input.knowledgeAssets
  if (fieldsNeedLink(input.fields)) context.linkTargets = input.linkTargets
  if (input.existingProps) context.existingProps = input.existingProps
  return context
}

/** 组装新建内容 locale 空壳调用的精简上下文（不含 ref/meta 外壳） */
export function buildLocaleShellPromptContext(input: {
  locale: string
  pageRole: string | null
  node: {
    nodeId: string
    ref: string
    title: string
    requirements: string
    collectionId?: string
  }
  knowledge: GenerationKnowledgeDocument[]
  shellLocale: Record<string, unknown>
}): Record<string, unknown> {
  return {
    locale: input.locale,
    pageRole: input.pageRole,
    node: input.node,
    knowledge: input.knowledge,
    shellLocale: input.shellLocale,
    output: LOCALE_SHELL_GENERATION_OUTPUT,
  }
}

/** 组装翻译调用的精简上下文（只给源语言文件，不含 ManagedContent 外壳） */
export function buildTranslatePromptContext(input: {
  targetLocale: string
  pageRole: string | null
  sourceLocale: Record<string, unknown>
  knowledge: GenerationKnowledgeDocument[]
  knowledgeAssets: GenerationKnowledgeAsset[]
}): Record<string, unknown> {
  return {
    targetLocale: input.targetLocale,
    pageRole: input.pageRole,
    sourceLocale: input.sourceLocale,
    knowledge: input.knowledge,
    knowledgeAssets: input.knowledgeAssets,
    output: TRANSLATE_LOCALE_OUTPUT,
  }
}

/** 组装搜索引擎信息调用的精简上下文（当前节点 locale，不含整棵 nodes / 区块目录） */
export function buildSeoPromptContext(input: {
  locale: string
  pageRole: string | null
  title: string
  instruction?: string
  company: { name: string; address: string; phone: string; email: string }
  knowledge: GenerationKnowledgeDocument[]
  knowledgeAssets: GenerationKnowledgeAsset[]
  localeContent: Record<string, unknown>
}): Record<string, unknown> {
  const context: Record<string, unknown> = {
    locale: input.locale,
    pageRole: input.pageRole,
    title: input.title,
    company: input.company,
    knowledge: input.knowledge,
    knowledgeAssets: input.knowledgeAssets,
    localeContent: input.localeContent,
    output: SEO_GENERATION_OUTPUT,
  }
  if (input.instruction !== undefined) context.instruction = input.instruction
  return context
}

/** 从站点模型收集当前 locale 下可供 internal link 引用的目标 */
export function buildGenerationLinkTargets(model: SiteModel, locale: string): GenerationLinkTarget[] {
  const targets: GenerationLinkTarget[] = []

  for (const page of model.pages) {
    const path = absoluteUrlForPage(page, locale)
    if (!path) continue
    const localized = page.locales[locale]
    targets.push({
      ref: 'page',
      id: page.meta.pageId,
      title: String(localized?.title ?? page.meta.pageId),
      path,
    })
  }

  for (const collection of model.collections) {
    const prefix = collection.definition.prefix
    if (collection.indexLocales[locale]) {
      targets.push({
        ref: 'collection',
        id: collection.definition.collectionId,
        title: String(collection.indexLocales[locale]?.title ?? collection.definition.name),
        path: collectionIndexUrl(locale, prefix),
      })
    }
    for (const group of collection.groups) {
      const path = absoluteUrlForGroup(collection, group, locale)
      if (!path) continue
      targets.push({
        ref: 'group',
        id: group.meta.groupId,
        title: String(group.locales[locale]?.title ?? group.meta.groupId),
        path,
      })
    }
    for (const item of collection.items) {
      const path = absoluteUrlForItem(collection, item, locale)
      if (!path) continue
      targets.push({
        ref: 'item',
        id: item.meta.itemId,
        title: String(item.locales[locale]?.title ?? item.meta.itemId),
        path,
      })
    }
  }

  return targets
}

/** 从 ManagedContent 取出 pageRole；非 page 或无 role 时为 null */
export function pageRoleFromContent(content: {
  ref: string
  meta: Record<string, unknown>
}): string | null {
  if (content.ref !== 'page') return null
  const role = content.meta.role
  return typeof role === 'string' ? role : null
}
