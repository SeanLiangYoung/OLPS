import type { BlockNode } from '@olps/domain'
import { normalizeGeneratedProps, type NormalizeField } from './normalize-generated-props.js'

type BlockField = NormalizeField & { type: string }

type BlockRegistryLike = {
  get(type: string): { fields: BlockField[] } | undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function keepSourceField(type: string): boolean {
  return type === 'media' || type === 'mediaList' || type === 'link'
}

/** 按源区块树合并译文：只保留字段定义内的 props，媒体与链接沿用源语言 */
function mergeTranslatedBlocks(
  sourceBlocks: BlockNode[],
  translatedBlocks: BlockNode[],
  registry: BlockRegistryLike,
): BlockNode[] {
  return sourceBlocks.map((sourceBlock, index) => {
    const translatedBlock = translatedBlocks[index]
    const definition = registry.get(sourceBlock.type)
    if (!definition) {
      return {
        id: sourceBlock.id,
        type: sourceBlock.type,
        props: { ...sourceBlock.props },
        children: mergeTranslatedBlocks(sourceBlock.children, translatedBlock?.children ?? [], registry),
      }
    }

    const translatedProps = isRecord(translatedBlock?.props) ? translatedBlock.props : {}
    const merged: Record<string, unknown> = {}
    for (const field of definition.fields) {
      if (keepSourceField(field.type) || !(field.key in translatedProps)) {
        merged[field.key] = sourceBlock.props[field.key]
        continue
      }
      merged[field.key] = translatedProps[field.key]
    }

    return {
      id: sourceBlock.id,
      type: sourceBlock.type,
      props: normalizeGeneratedProps(merged, definition.fields),
      children: mergeTranslatedBlocks(sourceBlock.children, translatedBlock?.children ?? [], registry),
    }
  })
}

/**
 * 以源语言文件为骨架套用模型译文。
 * 丢弃模型在 props 顶层多写的键（例如误放入的 children），并保留媒体与站内链接。
 */
export function applyTranslatedLocale(input: {
  sourceLocale: Record<string, unknown>
  translatedLocale: Record<string, unknown>
  targetLocale: string
  registry: BlockRegistryLike
}): Record<string, unknown> {
  const { sourceLocale, translatedLocale, targetLocale, registry } = input
  const next = structuredClone(sourceLocale)
  next.locale = targetLocale

  if (typeof translatedLocale.title === 'string') next.title = translatedLocale.title
  if (typeof translatedLocale.summary === 'string') next.summary = translatedLocale.summary

  const sourceSeo = isRecord(sourceLocale.seo) ? sourceLocale.seo : {}
  const translatedSeo = isRecord(translatedLocale.seo) ? translatedLocale.seo : {}
  next.seo = {
    ...sourceSeo,
    ...(typeof translatedSeo.title === 'string' ? { title: translatedSeo.title } : {}),
    ...(typeof translatedSeo.description === 'string' ? { description: translatedSeo.description } : {}),
  }

  if (isRecord(sourceLocale.fields) && isRecord(translatedLocale.fields)) {
    const fields: Record<string, unknown> = { ...sourceLocale.fields }
    for (const [key, value] of Object.entries(translatedLocale.fields)) {
      if (key in fields) fields[key] = value
    }
    next.fields = fields
  }

  const sourceBlocks = Array.isArray(sourceLocale.blocks) ? (sourceLocale.blocks as BlockNode[]) : []
  const translatedBlocks = Array.isArray(translatedLocale.blocks)
    ? (translatedLocale.blocks as BlockNode[])
    : []
  next.blocks = mergeTranslatedBlocks(sourceBlocks, translatedBlocks, registry)
  return next
}
