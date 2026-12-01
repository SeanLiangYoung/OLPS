export const COMPLIANCE_V23_RULE_VERSION = 'lps-compliance-v2.3' as const
/** C-07 素材权属暂未接入，原始满分 64 = 18 + 16 + 30。 */
export const COMPLIANCE_V23_RAW_MAX_SCORE = 64 as const

export type ComplianceV23CheckStatus = 'passed' | 'failed' | 'missing_data'
export type ComplianceV23Severity = 'critical' | 'warning' | 'info' | 'ok'
export type ComplianceV23CtaProminence = 'prominent' | 'present'
export type ComplianceV23AssetProvenance =
  | 'ai_generated'
  | 'customer_authorized'
  | 'free_stock'
  | 'unknown'
export type ComplianceV23SocialLinkAvailability =
  | 'all_available'
  | 'partial_available'
  | 'unavailable'
/** 首页快照已完成时，隐私子页的核验覆盖。省略表示尚未判断。 */
export type ComplianceV23PageAvailability = 'absent' | 'unavailable'

export interface ComplianceV23Evidence {
  kind: string
  label: string
  value: string
  excerpt?: string
}

export interface ComplianceV23Check {
  id: string
  label: string
  description: string
  status: ComplianceV23CheckStatus
  score: number
  maxScore: number
  detail: string
  evidence: ComplianceV23Evidence[]
  suggestion: string
  severity: ComplianceV23Severity
}

export interface ComplianceV23Group {
  id: 'lps-controlled' | 'website' | 'privacy-security'
  label: string
  score: number
  maxScore: number
  checks: ComplianceV23Check[]
}

/**
 * 所有字段都是已核验事实；省略字段表示当前评估没有该事实，绝不等价于失败。
 * 当前静态评估仅填入 landingHtml 和安全快照提供的 finalUrl。
 */
export interface ComplianceV23Input {
  landingHtml: string
  homeHtml?: string
  contactHtml?: string
  aboutHtml?: string
  privacyHtml?: string
  /** 首页已快照且未发现隐私页时为 absent；发现了但抓取失败时为 unavailable。 */
  privacyPageAvailability?: ComplianceV23PageAvailability
  productListHtml?: string
  /** 安全快照实际跟随重定向后的 URL，不接受未经验证的来源 URL。 */
  finalUrl?: string
  brandName?: string
  ctaProminence?: ComplianceV23CtaProminence
  assetProvenance?: ComplianceV23AssetProvenance
  socialLinkAvailability?: ComplianceV23SocialLinkAvailability
}

export interface ComplianceV23Result {
  ruleVersion: typeof COMPLIANCE_V23_RULE_VERSION
  groups: ComplianceV23Group[]
  rawScore: number
  rawMaxScore: typeof COMPLIANCE_V23_RAW_MAX_SCORE
  /** 仅在全部规则均有事实时返回，防止把未核验项伪装成 0 分。 */
  normalizedScore: number | null
  isComplete: boolean
  redlines: {
    ssl: 'passed' | 'failed' | 'missing_data'
    recommendPauseAds: boolean
  }
}
