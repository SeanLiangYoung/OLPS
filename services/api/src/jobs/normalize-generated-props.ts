/** AI 生成结果中的字段定义，形状与 BlockFieldDefinition 的 key/type 一致 */
export type NormalizeField = {
  key: string
  type: string
}

type TipTapParagraph = {
  type: 'paragraph'
  content?: Array<{ type: 'text'; text: string }>
}

type TipTapDoc = {
  type: 'doc'
  content: TipTapParagraph[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 空字符串对应 TipTap 可接受的空 doc（至少一个空 paragraph） */
function emptyRichtextDoc(): TipTapDoc {
  return { type: 'doc', content: [{ type: 'paragraph' }] }
}

function stringToRichtextDoc(value: string): TipTapDoc {
  if (value === '') return emptyRichtextDoc()
  const paragraphs = value.split('\n\n').map((segment): TipTapParagraph => {
    if (segment === '') return { type: 'paragraph' }
    return { type: 'paragraph', content: [{ type: 'text', text: segment }] }
  })
  return { type: 'doc', content: paragraphs }
}

function normalizeRichtext(value: unknown): unknown {
  if (typeof value === 'string') return stringToRichtextDoc(value)
  // 已是 tip tap doc 原样保留；其它 object 原样返回，交给后续 ajv 判定
  return value
}

/**
 * 将字符串链接规范为 external。
 * 以 `/` 开头的路径在本函数无法查询站点对象时同样转为 external；
 * internal（指向 page/collection 等）的解析留给后续接入层。
 */
function normalizeLink(value: unknown): unknown {
  if (isRecord(value) && typeof value.kind === 'string') return value
  if (typeof value !== 'string') return value

  const trimmed = value.trim()
  if (
    trimmed.startsWith('http:') ||
    trimmed.startsWith('https:') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('tel:') ||
    trimmed.startsWith('/')
  ) {
    return { kind: 'external', url: trimmed, newWindow: false }
  }
  return value
}

function normalizeMedia(value: unknown): unknown {
  // 纯字符串不转换；已含 mediaId / assetId 的对象保留
  if (isRecord(value) && (typeof value.mediaId === 'string' || typeof value.assetId === 'string')) {
    return value
  }
  return value
}

function normalizeFieldValue(type: string, value: unknown): unknown {
  switch (type) {
    case 'richtext':
      return normalizeRichtext(value)
    case 'link':
      return normalizeLink(value)
    case 'media':
      return normalizeMedia(value)
    default:
      return value
  }
}

/** 将 AI 生成的 props 按字段类型规范化为仓库可校验的形状；仅改动 fields 声明的 key */
export function normalizeGeneratedProps(
  props: Record<string, unknown>,
  fields: NormalizeField[],
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...props }
  for (const field of fields) {
    if (!(field.key in next)) continue
    next[field.key] = normalizeFieldValue(field.type, next[field.key])
  }
  return next
}
