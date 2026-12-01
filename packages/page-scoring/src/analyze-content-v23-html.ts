import type {
  ContentImageFact,
  ContentScoreV23Input,
  CtaProminence,
  ImageDimensionCoverage,
  ImageFormat,
  SocialProofLevel,
} from './types-content-v23.js'

/** Steps above the scored band force conversion-path score 0 when no path exists. */
export const FAILED_CONVERSION_STEP_COUNT = 6

const CTA_COPY_PATTERN = /\b(?:get|quote|contact|buy|order|request|start|download|submit|inquiry|enquire|询价|联系|咨询|立即)\b/iu

/**
 * Extracts facts that the generated HTML itself can prove.首屏价值主张使用
 * hero/banner 等结构和标题样式做近似判断，不依赖浏览器布局；资产字节数、
 * LLM 意图、QA Profile 准确性等无法从 HTML 证明的事实仍不做推断。
 */
export function analyzeContentV23Html(
  html: string,
  searchTerm: string | readonly string[] | null | undefined,
): ContentScoreV23Input {
  const safeHtml = typeof html === 'string' ? html : ''
  const title = firstMatchText(safeHtml, /<title\b[^>]*>([\s\S]*?)<\/title>/i)
  const metaDescription = extractMetaContent(safeHtml, 'description')
  const h1 = firstMatchText(safeHtml, /<h1\b[^>]*>([\s\S]*?)<\/h1>/i)
  const imageTags = [...safeHtml.matchAll(/<img\b[^>]*>/gi)].map((match) => match[0])
  const hasViewport = /<meta\b(?=[^>]*\bname=["']viewport["'])[^>]*>/i.test(safeHtml)
  const hasResponsiveCss = hasViewport && hasInlineResponsiveCss(safeHtml)
  const form = firstMatchText(safeHtml, /<form\b[^>]*>([\s\S]*?)<\/form>/i)
  const footer = footerLikeHtml(safeHtml)
  const normalizedTerms = normalizeSearchTerms(searchTerm)
  const first100 = first100BodyText(safeHtml)
  const bodyText = visibleBodyText(safeHtml)
  const cta = detectCtaProminence(safeHtml)
  const valueProposition = detectValueProposition(safeHtml)

  return {
    messageMatch: normalizedTerms.length > 0
      ? {
          // Always emit exact|none when a search term exists. Omitting the field
          // used to surface as missing_data even though HTML already proves absence.
          // Multiple keywords stay page-level: any hit passes, scores do not stack.
          h1: bestTermMatch(normalizedTerms.map((term) => containsTerm(h1, term))),
          first100: bestTermMatch(normalizedTerms.map((term) => containsTerm(first100, term))),
          metaTitleMatches: normalizedTerms.some((term) => containsTerm(title, term)),
          metaDescriptionMatches: normalizedTerms.some((term) => containsTerm(metaDescription, term)),
        }
      : {},
    cwv: {
      imageDimensionCoverage: imageDimensionCoverage(imageTags),
      inlineScriptBytes: inlineScriptBytes(safeHtml),
    },
    relevance: {
      socialProof: socialProofLevel(safeHtml, bodyText),
      coreContentCharacterCount: bodyText.length,
      ...(valueProposition ? { valueProposition } : {}),
      ...(primaryImageFact(imageTags) ? { primaryImage: primaryImageFact(imageTags)! } : {}),
      hasResponsiveMobileCss: hasResponsiveCss,
    },
    conversion: {
      cta,
      conversionSteps: estimateConversionSteps(safeHtml, bodyText, cta !== 'none'),
      ...(form ? { formFieldCount: countFormFields(form) } : {}),
      hasTrustSignals: /\b(?:privacy|ssl|iso|certified)\b|认证|隐私/i.test(bodyText),
      hasFooterContact: hasFooterContact(footer),
    },
  }
}

function hasInlineResponsiveCss(html: string): boolean {
  return /@media\b[^{]*\(/i.test(html)
    || /\b(?:sm|md|lg|xl|2xl):[\w-]+/i.test(html)
}

function detectValueProposition(html: string): 'first_viewport' | 'below_fold' | 'none' {
  const hero = html.match(/<(?:header|section|div)\b[^>]*(?:class|id)=["'][^"']*(?:hero|banner|masthead|above[-_]fold)[^"']*["'][^>]*>[\s\S]*?<\/\s*(?:header|section|div)>/i)?.[0]
  if (hero && findValueCandidate(hero)) return 'first_viewport'

  const body = firstMatchText(html, /<body\b[^>]*>([\s\S]*?)<\/body>/i) || html
  return findValueCandidate(body) ? 'below_fold' : 'none'
}

function findValueCandidate(html: string): boolean {
  for (const match of html.matchAll(/<(h[1-3]|p)\b([^>]*)>([\s\S]*?)<\/\1>/gi)) {
    const text = normalizeContentText(match[3] ?? '')
    if (text.length < 12) continue
    const tag = (match[1] ?? '').toLowerCase()
    const attrs = match[2] ?? ''
    if ((tag === 'h1' || tag === 'h2' || tag === 'h3') && isGenericSectionHeading(text)) continue
    if (tag === 'h1' || tag === 'h2' || hasFontSizeAtLeast(attrs, 20)) return true
  }
  return false
}

function isGenericSectionHeading(text: string): boolean {
  return /^(?:recommended products?|featured products?|related products?|product(?:s| specifications?)?|services?|solutions?|about(?: us)?|contact(?: us)?|customer case studies?|case studies?|faq|frequently asked questions|客户案例|产品(?:介绍|规格)?|服务|解决方案|关于(?:我们)?|联系我们|常见问题)$/iu.test(text.trim())
}

function hasFontSizeAtLeast(attrs: string, minimum: number): boolean {
  const style = attribute(attrs, 'style') ?? ''
  const match = style.match(/font-size\s*:\s*(\d+(?:\.\d+)?)px/i)
  return Boolean(match?.[1] && Number(match[1]) >= minimum)
}

function imageDimensionCoverage(imageTags: string[]): ImageDimensionCoverage {
  if (imageTags.length === 0) return 'all'

  const imageDimensions = imageTags.map((tag) =>
    hasPositiveNumberAttribute(tag, 'width') && hasPositiveNumberAttribute(tag, 'height'))

  if (imageDimensions.every(Boolean)) return 'all'
  if (imageDimensions.some(Boolean)) return 'partial'
  return 'none'
}

function primaryImageFact(imageTags: string[]): ContentImageFact | undefined {
  const firstImage = imageTags[0]
  if (!firstImage) return undefined

  const width = numberAttribute(firstImage, 'width')
  const height = numberAttribute(firstImage, 'height')
  if (width === undefined || height === undefined) return undefined

  return {
    format: imageFormat(attribute(firstImage, 'src') ?? ''),
    width,
    height,
  }
}

function inlineScriptBytes(html: string): number {
  const scriptBodies = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
    .map((match) => match[1] ?? '')
    .join('')
  return byteLength(scriptBodies)
}

function countFormFields(form: string): number {
  const inputs = [...form.matchAll(/<input\b[^>]*>/gi)]
    .filter((match) => {
      const type = attribute(match[0], 'type')?.toLowerCase()
      return type !== 'submit' && type !== 'button' && type !== 'reset' && type !== 'hidden'
    })
  const textareas = [...form.matchAll(/<textarea\b[^>]*>/gi)]
  const selects = [...form.matchAll(/<select\b[^>]*>/gi)]
  return inputs.length + textareas.length + selects.length
}

function detectCtaProminence(html: string): CtaProminence {
  const nodes = [...html.matchAll(/<(a|button)\b([^>]*)>([\s\S]*?)<\/\1>/giu)]
  let found = false

  for (const match of nodes) {
    const attrs = match[2] ?? ''
    const label = `${attribute(attrs, 'aria-label') ?? ''} ${stripTags(match[3] ?? '')}`
    if (!CTA_COPY_PATTERN.test(label)) continue
    found = true
    if (hasProminentCtaSizing(attrs)) return 'prominent'
  }

  return found ? 'present' : 'none'
}

function hasProminentCtaSizing(attrs: string): boolean {
  const style = attribute(attrs, 'style')?.toLowerCase() ?? ''
  const width = cssLengthPx(style, 'min-width') ?? cssLengthPx(style, 'width') ?? numberAttribute(`<x ${attrs}>`, 'width')
  const height = cssLengthPx(style, 'min-height') ?? cssLengthPx(style, 'height') ?? numberAttribute(`<x ${attrs}>`, 'height')
  return width !== undefined && height !== undefined && width >= 120 && height >= 48
}

function cssLengthPx(style: string, property: string): number | undefined {
  const match = style.match(new RegExp(`(?:^|;)\\s*${escapeRegExp(property)}\\s*:\\s*(\\d+(?:\\.\\d+)?)px`, 'i'))
  if (!match?.[1]) return undefined
  const parsed = Number(match[1])
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

function estimateConversionSteps(html: string, bodyText: string, hasCta: boolean): number {
  const hasForm = /<form\b/i.test(html)
  const hasSuccess = /\b(?:thank you|thanks for|successfully submitted|submission received|提交成功|谢谢)\b/i.test(bodyText)

  let steps = 0
  if (hasCta) steps += 1
  if (hasForm) steps += 1
  if (hasSuccess && steps > 0) steps += 1

  return steps === 0 ? FAILED_CONVERSION_STEP_COUNT : steps
}

function socialProofLevel(html: string, bodyText: string): SocialProofLevel {
  if (/\b(?:case study|case studies|customer case|testimonial|review)\b|客户案例|客户评价/i.test(bodyText)) {
    return 'case_study'
  }
  if (hasWeakSocialProof(html, bodyText)) return 'logo_only'
  return 'none'
}

function hasWeakSocialProof(html: string, bodyText: string): boolean {
  if (/\b(?:logo|logos)\b|客户标识|客户logo/i.test(bodyText)) return true
  if (
    /\biso\s*[:\-]?\s*\d|\bcertificates?\b|\bcertification\b|资质认证|行业认证|资质证书|获奖/i.test(bodyText)
  ) {
    return true
  }

  const markup = markupWithoutChrome(html)
  return /(?:class|id)=["'][^"']*(?:client-logo|partner-logo|logo-wall|trusted-by|customer-logos?)[^"']*/i.test(markup)
    || /<img\b[^>]*(?:alt|src)=["'][^"']*(?:iso\s*\d|certificate|certification|资质认证|行业认证)[^"']*/i.test(markup)
}

function markupWithoutChrome(html: string): string {
  const body = firstMatchText(html, /<body\b[^>]*>([\s\S]*?)<\/body>/i) || html
  return body
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
}

function footerLikeHtml(html: string): string {
  const semantic = firstMatchText(html, /<footer\b[^>]*>([\s\S]*?)<\/footer>/i)
  if (semantic) return semantic
  const opener = /<(?:div|section|aside)\b[^>]*(?:role=["']contentinfo["']|(?:class|id)=["'](?![^"']*\bmodal-footer\b)[^"']*\b(?:site-footer|page-footer|main-footer|footer\d*)\b[^"']*["'])[^>]*>/i
  const match = opener.exec(html)
  if (!match || match.index === undefined) return ''
  return html.slice(match.index, match.index + 8_000)
}

function hasFooterContact(footer: string): boolean {
  if (!footer) return false
  return /\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i.test(footer)
    || /(?:\+?\d[\d\s().-]{6,}\d)/.test(footer)
    || /\b(?:address|road|street|avenue|city)\b|地址|路|街/i.test(footer)
}

function visibleBodyText(html: string): string {
  const body = firstMatchText(html, /<body\b[^>]*>([\s\S]*?)<\/body>/i) || html
  return stripTags(
    body
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' '),
  ).replace(/\s+/g, ' ').trim()
}

function first100BodyText(html: string): string {
  const body = firstMatchText(html, /<body\b[^>]*>([\s\S]*?)<\/body>/i) || html
  return normalizeContentText(
    body
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
      .replace(/<h[1-6]\b[\s\S]*?<\/h[1-6]>/gi, ' '),
  ).slice(0, 100)
}

function normalizeSearchTerms(
  searchTerm: string | readonly string[] | null | undefined,
): string[] {
  const raw = Array.isArray(searchTerm)
    ? searchTerm
    : typeof searchTerm === 'string'
      ? [searchTerm]
      : []
  const seen = new Set<string>()
  const terms: string[] = []
  for (const item of raw) {
    const normalized = normalizeContentText(typeof item === 'string' ? item : '')
    if (!normalized || seen.has(normalized)) continue
    seen.add(normalized)
    terms.push(normalized)
  }
  return terms
}

function bestTermMatch(hits: boolean[]): 'exact' | 'none' {
  return hits.some(Boolean) ? 'exact' : 'none'
}

function containsTerm(value: string, normalizedTerm: string): boolean {
  return normalizedTerm.length > 0 && normalizeContentText(value).includes(normalizedTerm)
}

function firstMatchText(html: string, pattern: RegExp): string {
  return html.match(pattern)?.[1] ?? ''
}

function extractMetaContent(html: string, name: string): string {
  const meta = html.match(new RegExp(`<meta\\b(?=[^>]*\\bname=["']${escapeRegExp(name)}["'])[^>]*>`, 'i'))?.[0]
  return meta ? attribute(meta, 'content') ?? '' : ''
}

function attribute(tag: string, name: string): string | undefined {
  const quoted = tag.match(new RegExp(`\\b${escapeRegExp(name)}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1]
  if (quoted !== undefined) return quoted
  return tag.match(new RegExp(`\\b${escapeRegExp(name)}\\s*=\\s*([^\\s>]+)`, 'i'))?.[1]
}

function numberAttribute(tag: string, name: string): number | undefined {
  const value = attribute(tag, name)
  if (!value || !/^\d+(?:\.\d+)?$/.test(value)) return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

function hasPositiveNumberAttribute(tag: string, name: string): boolean {
  return numberAttribute(tag, name) !== undefined
}

function imageFormat(source: string): ImageFormat {
  const pathname = source.split(/[?#]/, 1)[0]?.toLowerCase() ?? ''
  if (pathname.endsWith('.webp')) return 'webp'
  if (pathname.endsWith('.avif')) return 'avif'
  if (/\.(?:jpe?g)$/.test(pathname)) return 'jpeg'
  if (pathname.endsWith('.png')) return 'png'
  if (pathname.endsWith('.gif')) return 'gif'
  if (pathname.endsWith('.svg')) return 'svg'
  return 'other'
}

function stripTags(value: string): string {
  return value.replace(/<[^>]*>/g, ' ')
}

/** Kept local so the legacy publish gate's normalizer remains unchanged. */
function normalizeContentText(value: string): string {
  return decodeHtmlEntities(stripTags(value))
    .toLocaleLowerCase()
    .replace(/[\u2018\u2019\u201c\u201d]/g, "'")
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
