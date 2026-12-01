import { describe, expect, it } from 'vitest'
import { analyzeContentV23Html, scoreContentV23 } from '../src/index.js'

describe('content static pipeline', () => {
  it('scores pages without title or description low on message match', () => {
    const analyzed = analyzeContentV23Html(
      '<html><body><h1>widget</h1><p>widget details for buyers who need a quote.</p></body></html>',
      'widget',
    )
    const result = scoreContentV23(analyzed)

    expect(analyzed.messageMatch.metaTitleMatches).toBe(false)
    expect(analyzed.messageMatch.metaDescriptionMatches).toBe(false)
    const checks = result.groups.flatMap((group) => group.checks)
    expect(checks.find((item) => item.id === 'mm-title')).toMatchObject({ score: 0, status: 'scored' })
    expect(checks.find((item) => item.id === 'mm-description')).toMatchObject({ score: 0, status: 'scored' })
    expect(result.scoredSubtotal).toBeLessThan(60)
  })

  it('scores empty body content low on relevance and conversion', () => {
    const analyzed = analyzeContentV23Html(
      '<html><head><title>widget</title></head><body></body></html>',
      'widget',
    )
    const result = scoreContentV23(analyzed)
    const relevance = result.groups.find((group) => group.id === 'content-relevance')
    const conversion = result.groups.find((group) => group.id === 'conversion-path')

    expect(analyzed.relevance.coreContentCharacterCount ?? 0).toBeLessThan(50)
    expect(relevance?.score ?? 0).toBeLessThan(10)
    expect(conversion?.score ?? 0).toBeLessThan(10)
  })
})
