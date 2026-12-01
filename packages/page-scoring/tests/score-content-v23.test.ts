import { describe, expect, it } from 'vitest'
import { scoreContentV23 } from '../src/index.js'
import type { ContentScoreV23Input } from '../src/index.js'

const completeInput: ContentScoreV23Input = {
  messageMatch: {
    h1: 'exact',
    first100: 'exact',
    metaTitleMatches: true,
    metaDescriptionMatches: true,
    intent: 'complete',
  },
  cwv: {
    heroImage: { format: 'webp', bytes: 199_999 },
    imageDimensionCoverage: 'all',
    inlineScriptBytes: 49_999,
  },
  relevance: {
    valueProposition: 'first_viewport',
    socialProof: 'case_study',
    coreContentCharacterCount: 300,
    primaryImage: { format: 'avif', width: 800, height: 600 },
    hasResponsiveMobileCss: true,
  },
  conversion: {
    cta: 'prominent',
    conversionSteps: 3,
    formFieldCount: 5,
    hasTrustSignals: true,
    hasFooterContact: true,
  },
  accuracy: {
    productFacts: 'exact',
    companyFacts: 'exact',
    hallucinations: 'none',
  },
}

describe('scoreContentV23', () => {
  it('implements the v2.3 group maxima and the accuracy bonus cap', () => {
    const result = scoreContentV23(completeInput)

    expect(result.groups.map((group) => [group.id, group.maxScore])).toEqual([
      ['message-match', 30],
      ['core-web-vitals', 25],
      ['content-relevance', 25],
      ['conversion-path', 20],
      ['content-accuracy', 40],
    ])
    expect(result.baseScore).toBe(100)
    expect(result.accuracyScore).toBe(40)
    expect(result.accuracyBonus).toBe(10)
    expect(result.totalScore).toBe(100)
  })

  it('uses every documented score band', () => {
    const result = scoreContentV23({
      ...completeInput,
      messageMatch: {
        h1: 'semantic',
        first100: 'semantic',
        metaTitleMatches: false,
        metaDescriptionMatches: false,
        intent: 'partial',
      },
      cwv: {
        heroImage: { format: 'jpeg', bytes: 200_000 },
        imageDimensionCoverage: 'partial',
        inlineScriptBytes: 50_000,
      },
      relevance: {
        valueProposition: 'below_fold',
        socialProof: 'logo_only',
        coreContentCharacterCount: 299,
        primaryImage: { format: 'webp', width: 640, height: 480 },
        hasResponsiveMobileCss: false,
      },
      conversion: {
        cta: 'present',
        conversionSteps: 5,
        formFieldCount: 8,
        hasTrustSignals: false,
        hasFooterContact: false,
      },
      accuracy: {
        productFacts: 'minor_deviation',
        companyFacts: 'mismatch',
        hallucinations: 'one',
      },
    })

    expect(groupScore(result, 'message-match')).toBe(12)
    expect(groupScore(result, 'core-web-vitals')).toBe(12)
    expect(groupScore(result, 'content-relevance')).toBe(8)
    expect(groupScore(result, 'conversion-path')).toBe(7)
    expect(result.accuracyScore).toBe(16)
    expect(result.accuracyBonus).toBeCloseTo(0.4)
    expect(result.totalScore).toBeCloseTo(39.4)
  })

  it('caps the entire content score when accuracy is below 15', () => {
    const result = scoreContentV23({
      ...completeInput,
      accuracy: {
        productFacts: 'multiple_deviations',
        companyFacts: 'mismatch',
        hallucinations: 'multiple',
      },
    })

    expect(result.baseScore).toBe(100)
    expect(result.accuracyScore).toBe(0)
    expect(result.accuracyBonus).toBe(0)
    expect(result.totalScore).toBe(0)
  })

  it('keeps unverifiable facts blank instead of treating them as failed', () => {
    const result = scoreContentV23({
      ...completeInput,
      messageMatch: {
        ...completeInput.messageMatch,
        intent: undefined,
      },
      cwv: {
        imageDimensionCoverage: 'all',
        inlineScriptBytes: 49_999,
      },
      accuracy: undefined,
    })

    expect(check(result, 'mm-intent')).toMatchObject({
      status: 'missing_data',
      score: null,
      maxScore: 6,
    })
    expect(check(result, 'cwv-lcp')).toMatchObject({
      status: 'missing_data',
      score: null,
      maxScore: 10,
    })
    expect(check(result, 'ac-product-facts')).toMatchObject({
      status: 'not_applicable',
      score: null,
      maxScore: 15,
    })
    expect(check(result, 'ac-company-facts')).toMatchObject({
      status: 'not_applicable',
      score: null,
      maxScore: 10,
    })
    expect(check(result, 'ac-hallucinations')).toMatchObject({
      status: 'not_applicable',
      score: null,
      maxScore: 15,
    })
    expect(result.accuracyScore).toBeNull()
    expect(result.baseScore).toBeNull()
    expect(result.totalScore).toBeNull()
    expect(result.scoredSubtotal).toBe(84)
  })

  it('marks content accuracy as not applicable when no QA Profile facts are provided', () => {
    const result = scoreContentV23({
      ...completeInput,
      accuracy: undefined,
    })

    for (const id of ['ac-product-facts', 'ac-company-facts', 'ac-hallucinations'] as const) {
      expect(check(result, id)).toMatchObject({
        status: 'not_applicable',
        score: null,
        missingReason: '未绑定 QA Profile，准确性不适用。',
      })
    }
    expect(result.accuracyScore).toBeNull()
    expect(result.totalScore).toBeNull()
    expect(result.baseScore).toBe(100)
  })

  it('treats omitted CTA and conversion-step facts as zero instead of missing data', () => {
    const result = scoreContentV23({
      ...completeInput,
      conversion: {
        formFieldCount: 5,
        hasTrustSignals: true,
        hasFooterContact: true,
      },
    })

    expect(check(result, 'cp-cta')).toMatchObject({
      status: 'scored',
      score: 0,
      maxScore: 6,
    })
    expect(check(result, 'cp-steps')).toMatchObject({
      status: 'scored',
      score: 0,
      maxScore: 5,
    })
    expect(groupScore(result, 'conversion-path')).toBe(9)
  })
})

function groupScore(
  result: ReturnType<typeof scoreContentV23>,
  groupId: string,
): number | null {
  return result.groups.find((group) => group.id === groupId)?.score ?? null
}

function check(
  result: ReturnType<typeof scoreContentV23>,
  id: string,
) {
  const found = result.groups.flatMap((group) => group.checks).find((item) => item.id === id)
  expect(found).toBeDefined()
  return found!
}
