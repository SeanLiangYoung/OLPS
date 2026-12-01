export type DimensionKey = 'content' | 'compliance' | 'ga' | 'ads' | 'trustPerf'

/**
 * V2.4 rich dimension data statuses.
 * Legacy `unavailable` / `partial` retained for compatibility; only `available` is scored.
 */
export type DimensionDataStatus =
  | 'available'
  | 'missing_data'
  | 'not_bound'
  | 'not_authorized'
  | 'reauthorization_required'
  | 'insufficient_data'
  | 'collection_failed'
  | 'not_integrated'
  | 'unavailable'
  | 'partial'

/** @deprecated Prefer DimensionDataStatus; alias kept for existing imports. */
export type DimensionStatus = DimensionDataStatus

export interface DimensionCoverage {
  status: DimensionDataStatus
  includedInScore: boolean
}

export interface ScoreCoverage {
  content: DimensionDataStatus
  compliance: DimensionDataStatus
  ga: DimensionDataStatus
  ads: DimensionDataStatus
  trustPerf: DimensionDataStatus
}

export interface DimensionScores {
  content: number
  compliance: number
  ga?: number
  ads?: number
  trustPerf?: number
}

export interface FinalScoreInput {
  scores: DimensionScores
  coverage: ScoreCoverage
}

export interface FinalScoreResult {
  finalScore: number
  coverage: ScoreCoverage
  includedDimensions: DimensionKey[]
  includedWeightTotal: number
  dimensionContributions: Partial<Record<DimensionKey, number>>
}

export const DIMENSION_WEIGHTS: Record<DimensionKey, number> = {
  content: 25,
  compliance: 15,
  trustPerf: 15,
  ga: 25,
  ads: 20,
}

export const OPTIMIZATION_SCORE_THRESHOLD = 65
