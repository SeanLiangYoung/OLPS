import { normalizeGeneratedProps, type NormalizeField } from './normalize-generated-props.js'
import {
  resolveGeneratedLinks,
  type GeneratedLinkIndex,
} from './resolve-generated-links.js'

/**
 * 区块 ajv/validate 失败后是否再向模型要一次。
 * attempt 从 0 起：仅首次失败（attempt===0）允许重试。
 */
export function shouldRetryBlockValidation(attempt: number): boolean {
  return attempt === 0
}

/** 规范化 props，并把可识别的站内路径 link 转为 internal */
export function finalizeGeneratedBlockProps(
  props: Record<string, unknown>,
  fields: NormalizeField[],
  linkIndex: GeneratedLinkIndex,
): Record<string, unknown> {
  const normalized = normalizeGeneratedProps(props, fields)
  return resolveGeneratedLinks(normalized, linkIndex)
}
