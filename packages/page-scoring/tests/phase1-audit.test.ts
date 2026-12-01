import { describe, expect, it } from 'vitest'
import {
  PHASE1_AUDIT_RULE_VERSION,
  scorePhase1Audit,
} from '../src/index.js'
import type { Phase1AuditResult } from '../src/index.js'

describe('scorePhase1Audit', () => {
  it('returns score, urgency, grade, and dimensions for minimal HTML', () => {
    const result = scorePhase1Audit({
      html: '<html><head><title>mini excavator</title></head><body><h1>mini excavator</h1><p>Contact us for product details.</p></body></html>',
      searchTerm: 'mini excavator',
    })

    expect(typeof result.summary.phase1Score).toBe('number')
    expect(result.summary.urgency).toMatch(/^(critical|high|medium|low)$/)
    expect(result.summary.grade).toMatch(/^[A-F]$/)
    expect(result.dimensions.map((dimension) => dimension.key)).toEqual([
      'content',
      'ga',
      'ads',
      'compliance',
      'trustPerf',
    ])
    expect(result.summary.ruleVersion).toBe(PHASE1_AUDIT_RULE_VERSION)
  })

  it('marks trustPerf as not_applicable and excludes it from weighted score without lighthouse evidence', () => {
    const result = scorePhase1Audit({
      html: '<html><head><title>mini excavator</title><meta name="viewport" content="width=device-width"></head><body><p>Readable content</p></body></html>',
      searchTerm: 'mini excavator',
    })
    const trustPerf = findDimension(result, 'trustPerf')

    expect(trustPerf.status).toBe('not_applicable')
    expect(trustPerf.includedInPhase1Score).toBe(false)
    expect(trustPerf.enabledWeight).toBe(0)
    expect(trustPerf.checks.every((check) => check.status === 'not_applicable')).toBe(true)
    expect(result.summary.coverage.trustPerf).toBe('not_applicable')
    expect(result.summary.enabledDimensionCount).toBe(2)
    expect(result.summary.coverage.enabledWeightTotal).toBe(40)
    expect(result.summary.phase1Score).toBe(weightedIncludedScore(result))
  })

  it('keeps GA and Ads as development dimensions outside the weighted score', () => {
    const result = scorePhase1Audit({
      html: '<html><body><h1>widget</h1></body></html>',
      searchTerm: 'widget',
    })

    for (const key of ['ga', 'ads'] as const) {
      const dimension = findDimension(result, key)
      expect(dimension.status).toBe('development')
      expect(dimension.includedInPhase1Score).toBe(false)
      expect(dimension.enabledWeight).toBe(0)
    }
  })

  it('does not expose the internal rule version in user-facing copy', () => {
    const result = scorePhase1Audit({
      html: '<html><head><title>mini excavator</title></head><body><h1>mini excavator</h1><p>Contact us for product details.</p></body></html>',
      searchTerm: 'mini excavator',
    })
    const userFacingCopy = [
      result.dimensions.flatMap((dimension) => dimension.checks).map((check) => `${check.detail} ${check.suggestion}`),
      result.dimensions.map((dimension) => dimension.summary),
      result.advice,
    ].flat().join(' ')

    expect(userFacingCopy).not.toContain('v2.3')
    expect(userFacingCopy).toContain('已经按照规则核验')
  })
})

function findDimension(result: Phase1AuditResult, key: string) {
  const dimension = result.dimensions.find((item) => item.key === key)
  expect(dimension).toBeDefined()
  return dimension!
}

function weightedIncludedScore(result: Phase1AuditResult): number {
  const included = result.dimensions.filter((dimension) => dimension.includedInPhase1Score)
  const weightTotal = included.reduce((sum, dimension) => sum + dimension.enabledWeight, 0)
  if (weightTotal === 0) return 0
  return Math.round(
    included.reduce((sum, dimension) => sum + dimension.score * dimension.weight, 0) / weightTotal,
  )
}
