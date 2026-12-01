export type PageScoreUrgency = 'critical' | 'high' | 'medium' | 'low'
export type ScoreBadgeType = 'success' | 'primary' | 'warning' | 'danger' | 'info'

const URGENCY_DOT_COLOR: Record<PageScoreUrgency, string> = {
  critical: '#f56c6c',
  high: '#f56c6c',
  medium: '#e6a23c',
  low: '#67c23a',
}

const NO_REPORT_DOT_COLOR = '#c0c4cc'

export function urgencyDotColor(
  urgency: PageScoreUrgency | null | undefined,
): string {
  if (!urgency) return NO_REPORT_DOT_COLOR
  return URGENCY_DOT_COLOR[urgency] ?? NO_REPORT_DOT_COLOR
}

export function scoreBadgeType(score: number | null | undefined): ScoreBadgeType {
  if (score == null || Number.isNaN(score)) return 'info'
  if (score >= 80) return 'success'
  if (score >= 65) return 'primary'
  if (score >= 50) return 'warning'
  return 'danger'
}
