/**
 * Phase 1 landing-page audit contract.
 * Presentation-ready types for Workbench report rendering.
 */

export const PHASE1_AUDIT_RULE_VERSION = 'phase1-audit-v2.3' as const

export const PHASE1_DIMENSION_STATUSES = [
  'available',
  'missing_data',
  'failed',
  'development',
  'not_applicable',
] as const

export type Phase1AuditDimensionStatus = (typeof PHASE1_DIMENSION_STATUSES)[number]

export const PHASE1_CHECK_STATUSES = [
  'passed',
  'failed',
  'missing_data',
  'error',
  'development',
  'not_applicable',
] as const

export type Phase1AuditCheckStatus = (typeof PHASE1_CHECK_STATUSES)[number]

export type Phase1AuditDimensionKey =
  | 'content'
  | 'ga'
  | 'ads'
  | 'compliance'
  | 'trustPerf'

export type Phase1AuditCheckSeverity = 'critical' | 'warning' | 'info' | 'ok'

export type Phase1AuditUrgency = 'critical' | 'high' | 'medium' | 'low'

export interface Phase1AuditEvidence {
  kind: string
  label: string
  value: string
  excerpt?: string
}

export interface Phase1AuditCheck {
  id: string
  label: string
  description: string
  status: Phase1AuditCheckStatus
  /** Null means this rule requires a data source that has not been connected. */
  score: number | null
  maxScore: number
  detail: string
  evidence: Phase1AuditEvidence[]
  suggestion: string
  severity: Phase1AuditCheckSeverity
  groupId: string
  groupLabel: string
  dimensionKey: Phase1AuditDimensionKey
}

export interface Phase1AuditGroup {
  id: string
  label: string
  score: number
  maxScore: number
  checks: Phase1AuditCheck[]
}

export interface Phase1AuditDimension {
  key: Phase1AuditDimensionKey
  label: string
  status: Phase1AuditDimensionStatus
  score: number
  maxScore: number
  weight: number
  enabledWeight: number
  includedInPhase1Score: boolean
  scoreContribution?: number | null
  summary: string
  groups: Phase1AuditGroup[]
  checks: Phase1AuditCheck[]
}

export interface Phase1AuditStrength {
  id: string
  label: string
  detail: string
  checkId: string
  dimensionKey: Phase1AuditDimensionKey
}

export interface Phase1AuditImprovement {
  id: string
  label: string
  detail: string
  suggestion: string
  checkId: string
  dimensionKey: Phase1AuditDimensionKey
  severity: Phase1AuditCheckSeverity
  recoverablePoints: number
}

export interface ProjectedBusinessMetricEstimate {
  current: string
  projected: string
  lift: string
  liftRate: number
}

export type ProjectedBusinessMetric =
  | ProjectedBusinessMetricEstimate
  | 'development'

export interface ProjectedBusinessMetrics {
  bounceRate: ProjectedBusinessMetric
  cpa: ProjectedBusinessMetric
  conversionRate: ProjectedBusinessMetric
}

export interface Phase1ProjectedUplift {
  mode: 'static'
  currentScore: number
  projectedScore: number
  /** Recoverable uplift in Phase 1 score units (projectedScore - currentScore). */
  recoverablePoints: number
  recoverableCheckCount: number
  businessMetrics: ProjectedBusinessMetrics
}

export interface Phase1AuditCounts {
  total: number
  passed: number
  failed: number
  missingData: number
  error: number
  development: number
  notApplicable: number
}

export interface Phase1AuditCoverage {
  content: Phase1AuditDimensionStatus
  ga: Phase1AuditDimensionStatus
  ads: Phase1AuditDimensionStatus
  compliance: Phase1AuditDimensionStatus
  trustPerf: Phase1AuditDimensionStatus
  enabledWeightTotal: number
  plannedWeightTotal: number
}

export interface Phase1AuditSummary {
  phase1Score: number
  grade: string
  urgency: Phase1AuditUrgency
  urgencyLabel: string
  handlingSla: string
  contentScore: number
  complianceScore: number
  enabledDimensionCount: number
  plannedDimensionCount: number
  auditCounts: Phase1AuditCounts
  coverage: Phase1AuditCoverage
  searchTerm: string | null
  searchTerms?: string[]
  ruleVersion: typeof PHASE1_AUDIT_RULE_VERSION
}

export interface Phase1AuditInput {
  html: string
  searchTerm?: string | null
  searchTerms?: string[] | null
  /** 由可信采集层提供的静态内容事实；评分器不自行访问外部资源。 */
  contentFacts?: {
    intent?: import('./types-content-v23.js').ContentIntentMatch
    keywordIntentResults?: import('./types-content-v23.js').KeywordIntentResult[]
    heroImage?: import('./types-content-v23.js').ContentImageFact & {
      url?: string
      device?: 'mobile' | 'desktop'
    }
  }
  /** 安全快照已跟随重定向后的最终 URL；用于 P-02 HTTPS 核验。 */
  finalUrl?: string | null
  /** 服务端同域快照补充页；仅用于需要跨页面证据的合规规则。 */
  compliancePages?: {
    homeHtml?: string
    contactHtml?: string
    aboutHtml?: string
    privacyHtml?: string
    privacyPageAvailability?: 'absent' | 'unavailable'
    productListHtml?: string
    finalUrl?: string | null
    brandName?: string | null
    socialLinkAvailability?: 'all_available' | 'partial_available' | 'unavailable'
  }
  pageVersionId?: string
  route?: string
  contentRef?: string
  contentKind?: string
  /** OLPS Phase1 静态评分不采 Lighthouse；有无证据均不计入加权。 */
  trustPerf?: {
    lighthouse?: {
      mobile?: { score?: number | null }
      desktop?: { score?: number | null }
    }
    custom404StatusCode?: number
  }
}

export interface Phase1AuditResult {
  summary: Phase1AuditSummary
  dimensions: Phase1AuditDimension[]
  strengths: Phase1AuditStrength[]
  improvements: Phase1AuditImprovement[]
  projectedUplift: Phase1ProjectedUplift
  advice: string[]
}
