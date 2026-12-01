export const CONTENT_SCORE_V23_RULE_VERSION = 'content-score-v2.3' as const

export type ContentScoreV23CheckStatus = 'scored' | 'missing_data' | 'not_applicable'

export type ContentTermMatch = 'exact' | 'semantic' | 'none'
export type ContentIntentMatch = 'complete' | 'partial' | 'none'

export interface KeywordIntentResult {
  searchTerm: string
  intent: ContentIntentMatch
}
export type ImageFormat = 'webp' | 'avif' | 'jpeg' | 'png' | 'gif' | 'svg' | 'other'
export type ImageDimensionCoverage = 'all' | 'partial' | 'none'
export type ValuePropositionPlacement = 'first_viewport' | 'below_fold' | 'none'
export type SocialProofLevel = 'case_study' | 'logo_only' | 'none'
export type CtaProminence = 'prominent' | 'present' | 'none'
export type ProductFactsAccuracy = 'exact' | 'minor_deviation' | 'multiple_deviations'
export type CompanyFactsAccuracy = 'exact' | 'mismatch'
export type HallucinationLevel = 'none' | 'one' | 'multiple'

export interface ContentImageFact {
  format: ImageFormat
  bytes?: number
  width?: number
  height?: number
}

/**
 * Facts are deliberately optional where the generator's HTML alone cannot
 * prove the requirement. Providers can fill these fields later without
 * changing the scoring formula.
 */
export interface ContentScoreV23Input {
  messageMatch: {
    h1?: ContentTermMatch
    first100?: ContentTermMatch
    metaTitleMatches?: boolean
    metaDescriptionMatches?: boolean
    intent?: ContentIntentMatch
  }
  cwv: {
    heroImage?: ContentImageFact
    imageDimensionCoverage?: ImageDimensionCoverage
    inlineScriptBytes?: number
  }
  relevance: {
    valueProposition?: ValuePropositionPlacement
    socialProof?: SocialProofLevel
    coreContentCharacterCount?: number
    primaryImage?: ContentImageFact
    hasResponsiveMobileCss?: boolean
  }
  conversion: {
    cta?: CtaProminence
    conversionSteps?: number
    formFieldCount?: number
    hasTrustSignals?: boolean
    hasFooterContact?: boolean
  }
  accuracy?: {
    productFacts?: ProductFactsAccuracy
    companyFacts?: CompanyFactsAccuracy
    hallucinations?: HallucinationLevel
  }
}

export interface ContentScoreV23Check {
  id: string
  label: string
  description: string
  maxScore: number
  score: number | null
  status: ContentScoreV23CheckStatus
  missingReason?: string
}

export interface ContentScoreV23Group {
  id: 'message-match' | 'core-web-vitals' | 'content-relevance' | 'conversion-path' | 'content-accuracy'
  label: string
  maxScore: number
  /** Null when at least one rule in the group cannot yet be verified. */
  score: number | null
  checks: ContentScoreV23Check[]
}

export interface ContentScoreV23Result {
  ruleVersion: typeof CONTENT_SCORE_V23_RULE_VERSION
  groups: ContentScoreV23Group[]
  /** Sum of verified MM + CWV + CR + CP items only; never a final score. */
  scoredSubtotal: number
  scoredBaseMaximum: number
  /** MM + CWV + CR + CP only when all 100 base points are verified. */
  baseScore: number | null
  /** AC only when all 40 accuracy points are verified. */
  accuracyScore: number | null
  accuracyBonus: number | null
  /** Final v2.3 Content_Score. Null means the evidence is incomplete. */
  totalScore: number | null
}
