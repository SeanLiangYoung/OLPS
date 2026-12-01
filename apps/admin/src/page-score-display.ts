export type PageScoreUrgency = 'critical' | 'high' | 'medium' | 'low'
export type PageScoreStatus = 'queued' | 'running' | 'completed' | 'failed'
export type ScoreBadgeType = 'success' | 'primary' | 'warning' | 'danger' | 'info'

export const URGENCY_DOT_GRAY = '#c0c4cc'
export const URGENCY_DOT_RED = '#f56c6c'
export const URGENCY_DOT_YELLOW = '#e6a23c'
export const URGENCY_DOT_GREEN = '#67c23a'

export type PageScoreListItem = {
  reportId: string
  ref: string
  contentId: string
  locale: string
  revision: string
  status: PageScoreStatus
  score: number | null
  urgency: PageScoreUrgency | null
  grade: string | null
  trigger: string
  createdAt: string
  completedAt: string | null
}

export type PageScoreReportSummary = {
  headline?: string
  topIssues?: string[]
  phase1Score?: number
  grade?: string
  urgency?: PageScoreUrgency
  urgencyLabel?: string
  [key: string]: unknown
}

export type PageScoreReportDimension = {
  key: string
  label: string
  status?: string
  score: number
  maxScore: number
  summary?: string
}

export type PageScoreReportBreakdown = {
  dimensions?: PageScoreReportDimension[]
  strengths?: Array<{ id?: string; label?: string; detail?: string }>
  improvements?: Array<{ id?: string; label?: string; detail?: string; suggestion?: string }>
  projectedUplift?: unknown
  advice?: string[]
  [key: string]: unknown
}

export type PageScoreReport = PageScoreListItem & {
  draftId: string
  summary: PageScoreReportSummary | null
  breakdown: PageScoreReportBreakdown | null
  ruleVersion: string | null
  error: string | null
}

/** urgency 色点：无报告灰色；critical/high 红；medium 黄；low 绿 */
export function urgencyDotColor(urgency: PageScoreUrgency | null | undefined): string {
  if (urgency == null) return URGENCY_DOT_GRAY
  if (urgency === 'critical' || urgency === 'high') return URGENCY_DOT_RED
  if (urgency === 'medium') return URGENCY_DOT_YELLOW
  return URGENCY_DOT_GREEN
}

/** score badge：≥80 绿；≥65 蓝；≥50 黄；<50 红；无分数 info */
export function scoreBadgeType(score: number | null | undefined): ScoreBadgeType {
  if (score == null || Number.isNaN(score)) return 'info'
  if (score >= 80) return 'success'
  if (score >= 65) return 'primary'
  if (score >= 50) return 'warning'
  return 'danger'
}

export function pageScoreLookupKey(ref: string, contentId: string): string {
  return `${ref}:${contentId}`
}

export function indexPageScoresByContent(items: PageScoreListItem[]): Map<string, PageScoreListItem> {
  const map = new Map<string, PageScoreListItem>()
  for (const item of items) {
    map.set(pageScoreLookupKey(item.ref, item.contentId), item)
  }
  return map
}

export function pageScoreInFlight(items: Iterable<PageScoreListItem>): boolean {
  for (const item of items) {
    if (item.status === 'queued' || item.status === 'running') return true
  }
  return false
}

export function formatPageScore(score: number | null | undefined): string {
  if (score == null || Number.isNaN(score)) return '—'
  return Number.isInteger(score) ? String(score) : score.toFixed(1)
}

export function urgencyLabel(urgency: PageScoreUrgency | null | undefined): string {
  if (urgency === 'critical') return '紧急'
  if (urgency === 'high') return '高'
  if (urgency === 'medium') return '中'
  if (urgency === 'low') return '低'
  return '—'
}

export function summaryHeadline(summary: PageScoreReportSummary | null | undefined): string {
  if (!summary) return ''
  if (typeof summary.headline === 'string' && summary.headline.trim()) return summary.headline.trim()
  if (typeof summary.urgencyLabel === 'string' && summary.urgencyLabel.trim()) return summary.urgencyLabel.trim()
  return ''
}

export function summaryTopIssues(summary: PageScoreReportSummary | null | undefined): string[] {
  if (!summary || !Array.isArray(summary.topIssues)) return []
  return summary.topIssues.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
}

export function breakdownDimensions(
  breakdown: PageScoreReportBreakdown | null | undefined,
): PageScoreReportDimension[] {
  if (!breakdown || !Array.isArray(breakdown.dimensions)) return []
  return breakdown.dimensions.filter(
    (item): item is PageScoreReportDimension =>
      !!item &&
      typeof item === 'object' &&
      typeof item.key === 'string' &&
      typeof item.label === 'string' &&
      typeof item.score === 'number' &&
      typeof item.maxScore === 'number',
  )
}
