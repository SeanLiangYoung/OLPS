import { describe, expect, it } from 'vitest'
import { extractDeclaredBrandName } from '../src/extract-declared-brand-name.js'

describe('extractDeclaredBrandName', () => {
  it('prefers og:site_name over later fallbacks', () => {
    expect(extractDeclaredBrandName(`
      <html><head>
        <meta property="og:site_name" content="Acme Machinery">
        <meta name="application-name" content="Acme App">
        <title>Products | Other Brand</title>
        <script type="application/ld+json">{"@type":"Organization","name":"Json Brand"}</script>
      </head></html>
    `)).toBe('Acme Machinery')
  })

  it('uses application-name when Open Graph is absent', () => {
    expect(extractDeclaredBrandName(
      '<html><head><meta name="application-name" content="Acme App"></head></html>',
    )).toBe('Acme App')
  })

  it('uses Organization name from JSON-LD before the document title', () => {
    expect(extractDeclaredBrandName(`
      <html><head>
        <title>Products | Title Brand</title>
        <script type="application/ld+json">{"@graph":[{"@type":"WebSite","name":"Site Brand"},{"@type":"Organization","name":"Jingdong Rubber"}]}</script>
      </head></html>
    `)).toBe('Jingdong Rubber')
  })

  it('uses the last title segment after an encoded en-dash', () => {
    expect(extractDeclaredBrandName(
      '<html><head><title>Silicone Rubber Sheet-Neoprene Rubber Sheet &#8211; JINGDONG RUBBER</title></head></html>',
    )).toBe('JINGDONG RUBBER')
  })

  it('does not treat a single-segment title as a brand', () => {
    expect(extractDeclaredBrandName(
      '<html><head><title>Silicone Rubber Sheet Neoprene Rubber Sheet</title></head></html>',
    )).toBeUndefined()
  })
})
