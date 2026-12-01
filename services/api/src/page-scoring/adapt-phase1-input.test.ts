import { describe, expect, it } from 'vitest'
import { resolvePhase1Urgency, scorePhase1Audit } from '@olps/page-scoring'
import {
  buildPhase1AuditInput,
  reportFieldsFromPhase1Result,
  type OlpsPhase1AdaptInput,
} from './adapt-phase1-input.js'

const WEAK_BODY = '<html><body><p>x</p></body></html>'

const STRONG_BODY = [
  '<html><head><meta name="viewport" content="width=device-width"></head><body>',
  '<h1>Industrial mini excavator for construction buyers</h1>',
  '<p>Our company Acme Machinery supplies compact excavators for rental fleets and contractors.</p>',
  '<p>Key specs include digging depth, bucket capacity, and transport weight for job-site planning.</p>',
  '<p>Customers get project cases, years in business, and country-wide delivery support.</p>',
  '<p>Contact us by phone +1-555-0100 or email sales@acme.example to request a quote.</p>',
  '<form action="/contact"><label>Name<input name="name"></label>',
  '<label>Email<input name="email" type="email"></label>',
  '<button type="submit">Request a quote</button></form>',
  '<a href="/privacy">Privacy Policy</a>',
  '</body></html>',
].join('')

function baseAdapt(overrides: Partial<OlpsPhase1AdaptInput> & Pick<OlpsPhase1AdaptInput, 'html'>): OlpsPhase1AdaptInput {
  return {
    title: '',
    metaDescription: '',
    locale: 'en-US',
    ...overrides,
  }
}

describe('buildPhase1AuditInput', () => {
  it('requires html and maps siteUrl/companyName without inventing searchTerm', () => {
    expect(() => buildPhase1AuditInput(baseAdapt({ html: undefined as unknown as string }))).toThrow(/html/i)

    const input = buildPhase1AuditInput(baseAdapt({
      html: WEAK_BODY,
      title: 'Acme mini excavator',
      metaDescription: 'Compact excavators for contractors',
      companyName: 'Acme Machinery',
      siteUrl: 'https://acme.example/',
      compliancePages: { contactHtml: '<html><body>Contact</body></html>' },
    }))

    expect(input.html).toContain('<title>Acme mini excavator</title>')
    expect(input.html).toMatch(/<meta[^>]+name=["']description["'][^>]+content=["']Compact excavators for contractors["']/i)
    expect(input.finalUrl).toBe('https://acme.example/')
    expect(input.compliancePages?.brandName).toBe('Acme Machinery')
    expect(input.compliancePages?.contactHtml).toContain('Contact')
    expect(input.searchTerm).toBeUndefined()
    expect(input.searchTerms).toBeUndefined()
  })

  it('omits finalUrl and brandName when siteUrl/companyName are absent', () => {
    const input = buildPhase1AuditInput(baseAdapt({ html: WEAK_BODY }))
    expect(input.finalUrl).toBeUndefined()
    expect(input.compliancePages?.brandName).toBeUndefined()
  })
})

describe('reportFieldsFromPhase1Result', () => {
  it('maps summary score fields and breakdown slices', () => {
    const audit = scorePhase1Audit(buildPhase1AuditInput(baseAdapt({
      html: STRONG_BODY,
      title: 'Industrial mini excavator for construction buyers',
      metaDescription: 'Compact excavators with specs, cases, and quote form for contractors',
      companyName: 'Acme Machinery',
      siteUrl: 'https://acme.example/',
    })))

    const fields = reportFieldsFromPhase1Result(audit)

    expect(fields.score).toBe(audit.summary.phase1Score)
    expect(fields.urgency).toBe(audit.summary.urgency)
    expect(fields.grade).toBe(audit.summary.grade)
    expect(fields.ruleVersion).toBe(audit.summary.ruleVersion)
    expect(fields.summary).toEqual(audit.summary)
    expect(fields.breakdown).toEqual({
      dimensions: audit.dimensions,
      strengths: audit.strengths,
      improvements: audit.improvements,
      projectedUplift: audit.projectedUplift,
      advice: audit.advice,
    })
  })
})

describe('adapt + scorePhase1Audit', () => {
  it('scores empty SEO / weak HTML below a titled page with reasonable body copy', () => {
    const weak = scorePhase1Audit(buildPhase1AuditInput(baseAdapt({
      html: WEAK_BODY,
      title: '',
      metaDescription: '',
    })))
    const strong = scorePhase1Audit(buildPhase1AuditInput(baseAdapt({
      html: STRONG_BODY,
      title: 'Industrial mini excavator for construction buyers',
      metaDescription: 'Compact excavators with specs, cases, and quote form for contractors',
      companyName: 'Acme Machinery',
      siteUrl: 'https://acme.example/',
    })))

    expect(weak.summary.phase1Score).toBeLessThan(strong.summary.phase1Score)

    const weakFields = reportFieldsFromPhase1Result(weak)
    const strongFields = reportFieldsFromPhase1Result(strong)
    expect(weakFields.urgency).toBe(resolvePhase1Urgency(weakFields.score).level)
    expect(strongFields.urgency).toBe(resolvePhase1Urgency(strongFields.score).level)
  })
})
