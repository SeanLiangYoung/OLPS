import type {
  Phase1AuditInput,
  Phase1AuditResult,
  Phase1AuditUrgency,
} from '@olps/page-scoring'

export type OlpsPhase1AdaptInput = {
  html: string
  title: string
  metaDescription: string
  companyName?: string | null
  siteUrl?: string | null
  locale: string
  /** 可选同站补充页 HTML，用于 compliance 跨页规则；可先只传 landing html */
  compliancePages?: Phase1AuditInput['compliancePages']
}

export type PageScoreReportFields = {
  score: number
  urgency: Phase1AuditUrgency
  grade: string
  summary: Record<string, unknown>
  breakdown: Record<string, unknown>
  ruleVersion: string
}

export function buildPhase1AuditInput(input: OlpsPhase1AdaptInput): Phase1AuditInput {
  if (typeof input.html !== 'string') {
    throw new Error('html is required')
  }

  const siteUrl = normalizeOptionalText(input.siteUrl)
  const companyName = normalizeOptionalText(input.companyName)
  const compliancePages = mergeCompliancePages(input.compliancePages, companyName)

  return {
    html: injectTitleAndDescription(input.html, input.title, input.metaDescription),
    ...(siteUrl ? { finalUrl: siteUrl } : {}),
    ...(compliancePages ? { compliancePages } : {}),
  }
}

export function reportFieldsFromPhase1Result(result: Phase1AuditResult): PageScoreReportFields {
  return {
    score: result.summary.phase1Score,
    urgency: result.summary.urgency,
    grade: result.summary.grade,
    ruleVersion: result.summary.ruleVersion,
    summary: { ...result.summary },
    breakdown: {
      dimensions: result.dimensions,
      strengths: result.strengths,
      improvements: result.improvements,
      projectedUplift: result.projectedUplift,
      advice: result.advice,
    },
  }
}

function mergeCompliancePages(
  pages: Phase1AuditInput['compliancePages'] | undefined,
  companyName: string | undefined,
): Phase1AuditInput['compliancePages'] | undefined {
  if (!pages && !companyName) {
    return undefined
  }

  return {
    ...(pages ?? {}),
    ...(companyName ? { brandName: companyName } : {}),
  }
}

function normalizeOptionalText(value: string | null | undefined): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function injectTitleAndDescription(html: string, title: string, metaDescription: string): string {
  let next = ensureHead(html)
  next = upsertTitle(next, title)
  next = upsertMetaDescription(next, metaDescription)
  return next
}

function ensureHead(html: string): string {
  if (/<head\b/i.test(html)) {
    return html
  }
  if (/<html\b[^>]*>/i.test(html)) {
    return html.replace(/<html\b[^>]*>/i, (open) => `${open}<head></head>`)
  }
  return `<head></head>${html}`
}

function upsertTitle(html: string, title: string): string {
  const tag = `<title>${escapeHtmlText(title)}</title>`
  if (/<title\b[^>]*>[\s\S]*?<\/title>/i.test(html)) {
    return html.replace(/<title\b[^>]*>[\s\S]*?<\/title>/i, tag)
  }
  return html.replace(/<head\b[^>]*>/i, (open) => `${open}${tag}`)
}

function upsertMetaDescription(html: string, metaDescription: string): string {
  const tag = `<meta name="description" content="${escapeHtmlAttr(metaDescription)}">`
  if (/<meta\b(?=[^>]*\bname=["']description["'])[^>]*>/i.test(html)) {
    return html.replace(/<meta\b(?=[^>]*\bname=["']description["'])[^>]*>/i, tag)
  }
  return html.replace(/<head\b[^>]*>/i, (open) => `${open}${tag}`)
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function escapeHtmlAttr(value: string): string {
  return escapeHtmlText(value).replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}
