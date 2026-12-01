import type { BlockNode } from '@olps/domain'
import { ContentError, type ManagedContent } from '../content-sandbox.js'

const SCHEMA_PLACEHOLDER_MEDIA_ID = '00000000-0000-4000-8000-000000000099'

export const EXAMPLE_MEDIA_ID_PLACEHOLDER = '<mediaId from draft media library>'
export const EXAMPLE_ASSET_ID_PLACEHOLDER = '<assetId from knowledgeAssets>'

export type OutlineBlock = { id: string; type: string; requirements: string }

export type CatalogueBlockFields = {
  type: string
  fields: Array<{ key: string; type: string; required?: boolean }>
}

/** 写入提示词的媒体选用说明（对齐 LPS：有图映射、无图占位/省略、禁止编造） */
export function mediaGuidanceForPrompt(assetCount: number): string {
  if (assetCount > 0) {
    return '媒体字段只能引用 knowledgeAssets 清单中的 assetId，或草稿里已有的 mediaId；按 role 选用（禁止把 qr_code 等专用角色当作产品主图）。禁止编造 id，禁止照抄 fieldShapes 里的占位字符串。'
  }
  return 'knowledgeAssets 为空，没有可用素材。禁止编造 mediaId/assetId，禁止输出 media-example-id 一类示例值。不要选择含必填 media/mediaList 的区块；可选媒体字段请省略或输出 null。'
}

/** 无可用素材时，去掉含必填 media / mediaList 字段的大纲区块 */
export function filterOutlineBlocksForAvailableMedia(
  blocks: OutlineBlock[],
  catalogue: CatalogueBlockFields[],
  assetCount: number,
): OutlineBlock[] {
  if (assetCount > 0) return blocks
  const forbidden = new Set(
    catalogue
      .filter((entry) =>
        entry.fields.some(
          (field) => field.required && (field.type === 'media' || field.type === 'mediaList'),
        ),
      )
      .map((entry) => entry.type),
  )
  return blocks.filter((block) => !forbidden.has(block.type))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function assertOneMediaRef(
  value: unknown,
  fieldKey: string,
  allowedAssetIds: Set<string>,
  required: boolean,
): void {
  if (value === null || value === undefined) {
    if (required) throw new ContentError('VALIDATION_FAILED', { field: fieldKey, reason: '媒体字段不能为空' })
    return
  }
  if (!isRecord(value)) {
    throw new ContentError('VALIDATION_FAILED', { field: fieldKey, reason: '媒体字段必须是对象' })
  }
  const mediaId = value.mediaId
  const assetId = value.assetId
  if (typeof mediaId === 'string') {
    if (!mediaId.trim()) {
      throw new ContentError('VALIDATION_FAILED', { field: fieldKey, mediaId })
    }
    if (
      mediaId === EXAMPLE_MEDIA_ID_PLACEHOLDER ||
      mediaId === 'media-example-id' ||
      mediaId.includes('example')
    ) {
      throw new ContentError('VALIDATION_FAILED', { field: fieldKey, mediaId, reason: '禁止使用示例 mediaId' })
    }
    return
  }
  if (typeof assetId === 'string') {
    if (!assetId.trim()) {
      throw new ContentError('VALIDATION_FAILED', { field: fieldKey, assetId })
    }
    if (
      assetId === EXAMPLE_ASSET_ID_PLACEHOLDER ||
      assetId === 'asset-example-id' ||
      assetId.includes('example')
    ) {
      throw new ContentError('VALIDATION_FAILED', { field: fieldKey, assetId, reason: '禁止使用示例 assetId' })
    }
    if (!allowedAssetIds.has(assetId)) {
      throw new ContentError('VALIDATION_FAILED', { field: fieldKey, assetId, reason: 'assetId 不在 knowledgeAssets 清单中' })
    }
    return
  }
  throw new ContentError('VALIDATION_FAILED', { field: fieldKey, reason: '媒体字段需要 mediaId 或 assetId' })
}

/** 校验生成 props 中的媒体引用：允许清单内 assetId；拒绝空值与示例占位 */
export function assertGenerationMediaRefs(
  props: Record<string, unknown>,
  fields: Array<{ key: string; type: string; required?: boolean }>,
  allowedAssetIds: Set<string>,
): void {
  for (const field of fields) {
    if (field.type === 'media') {
      assertOneMediaRef(props[field.key], field.key, allowedAssetIds, Boolean(field.required))
      continue
    }
    if (field.type !== 'mediaList') continue
    const list = props[field.key]
    if (list === null || list === undefined) {
      if (field.required) {
        throw new ContentError('VALIDATION_FAILED', { field: field.key, reason: '媒体列表不能为空' })
      }
      continue
    }
    if (!Array.isArray(list)) {
      throw new ContentError('VALIDATION_FAILED', { field: field.key, reason: '媒体列表必须是数组' })
    }
    if (field.required && list.length === 0) {
      throw new ContentError('VALIDATION_FAILED', { field: field.key, reason: '媒体列表不能为空' })
    }
    for (const [index, entry] of list.entries()) {
      assertOneMediaRef(entry, `${field.key}[${index}]`, allowedAssetIds, true)
    }
  }
}

function rewriteMediaValueForSchema(value: unknown): unknown {
  if (!isRecord(value)) return value
  if (typeof value.assetId === 'string' && value.assetId.trim()) {
    return { mediaId: SCHEMA_PLACEHOLDER_MEDIA_ID }
  }
  return value
}

/** 生成期校验用克隆：把合法 assetId 临时换成占位 mediaId，以便走仅接受 mediaId 的 schema */
export function contentCloneForMediaSchemaValidation(content: ManagedContent): ManagedContent {
  const clone = structuredClone(content)
  const walk = (blocks: BlockNode[]): void => {
    for (const block of blocks) {
      for (const [key, value] of Object.entries(block.props)) {
        if (Array.isArray(value)) {
          block.props[key] = value.map((entry) => rewriteMediaValueForSchema(entry))
          continue
        }
        block.props[key] = rewriteMediaValueForSchema(value)
      }
      walk(block.children)
    }
  }
  walk((clone.locale.blocks as BlockNode[]) ?? [])
  return clone
}
