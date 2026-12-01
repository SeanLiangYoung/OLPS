export const PACKAGE_NAME = '@olps/page-scoring' as const

export { normalizeText } from './normalize-text.js'
export { extractDeclaredBrandName } from './extract-declared-brand-name.js'
export { analyzeContentV23Html, FAILED_CONVERSION_STEP_COUNT } from './analyze-content-v23-html.js'
export { scoreContentV23 } from './score-content-v23.js'
export { scoreComplianceV23 } from './score-compliance-v23.js'
export { rebuildProjectedUplift, resolvePhase1Urgency, scorePhase1Audit } from './score-phase1-audit.js'
export { CONTENT_SCORE_V23_RULE_VERSION } from './types-content-v23.js'
export {
  COMPLIANCE_V23_RAW_MAX_SCORE,
  COMPLIANCE_V23_RULE_VERSION,
} from './types-compliance-v23.js'
export {
  PHASE1_AUDIT_RULE_VERSION,
  PHASE1_CHECK_STATUSES,
  PHASE1_DIMENSION_STATUSES,
} from './types-phase1-audit.js'
export {
  DIMENSION_WEIGHTS,
  OPTIMIZATION_SCORE_THRESHOLD,
} from './types-final-score.js'
export type {
  CompanyFactsAccuracy,
  ContentImageFact,
  ContentIntentMatch,
  KeywordIntentResult,
  ContentScoreV23Check,
  ContentScoreV23CheckStatus,
  ContentScoreV23Group,
  ContentScoreV23Input,
  ContentScoreV23Result,
  ContentTermMatch,
  CtaProminence,
  HallucinationLevel,
  ImageDimensionCoverage,
  ImageFormat,
  ProductFactsAccuracy,
  SocialProofLevel,
  ValuePropositionPlacement,
} from './types-content-v23.js'
export type {
  ComplianceV23AssetProvenance,
  ComplianceV23Check,
  ComplianceV23CheckStatus,
  ComplianceV23CtaProminence,
  ComplianceV23Evidence,
  ComplianceV23Group,
  ComplianceV23Input,
  ComplianceV23PageAvailability,
  ComplianceV23Result,
  ComplianceV23Severity,
  ComplianceV23SocialLinkAvailability,
} from './types-compliance-v23.js'
export type {
  Phase1AuditCheck,
  Phase1AuditCheckSeverity,
  Phase1AuditCheckStatus,
  Phase1AuditCounts,
  Phase1AuditCoverage,
  Phase1AuditDimension,
  Phase1AuditDimensionKey,
  Phase1AuditDimensionStatus,
  Phase1AuditEvidence,
  Phase1AuditGroup,
  Phase1AuditImprovement,
  Phase1AuditInput,
  Phase1AuditResult,
  Phase1AuditStrength,
  Phase1AuditSummary,
  Phase1AuditUrgency,
  Phase1ProjectedUplift,
  ProjectedBusinessMetric,
  ProjectedBusinessMetricEstimate,
  ProjectedBusinessMetrics,
} from './types-phase1-audit.js'
export type {
  DimensionCoverage,
  DimensionDataStatus,
  DimensionKey,
  DimensionScores,
  DimensionStatus,
  FinalScoreInput,
  FinalScoreResult,
  ScoreCoverage,
} from './types-final-score.js'
