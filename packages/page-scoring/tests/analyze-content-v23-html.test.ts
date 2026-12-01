import { describe, expect, it } from 'vitest'
import { analyzeContentV23Html } from '../src/index.js'

describe('analyzeContentV23Html', () => {
  it('extracts only static facts that can be proved from generated HTML', () => {
    const html = `<!doctype html>
      <html><head>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Mini Excavator for Sale</title>
        <meta name="description" content="Choose a mini excavator with factory support.">
        <style>@media (max-width: 700px) { .hero { display: block; } }</style>
      </head><body>
        <header class="hero"><h1>Mini Excavator Supplier</h1><p>Find a mini excavator designed for construction contractors.</p></header>
        <main><p>${'Useful product information. '.repeat(20)}</p>
          <section><h2>Customer case study</h2><p>Verified project result</p></section>
          <img src="/images/excavator.webp" width="800" height="600" alt="excavator">
          <form><input name="name"><input name="email"><textarea name="message"></textarea><button>Submit</button></form>
          <p>ISO certified. Read our <a href="/privacy">privacy policy</a>.</p>
        </main>
        <footer>Call +86 138 0000 1234 or email sales@example.com. Qingdao, China</footer>
        <script>window.pageReady = true</script>
      </body></html>`

    const result = analyzeContentV23Html(html, 'mini excavator')

    expect(result.messageMatch).toEqual({
      h1: 'exact',
      first100: 'exact',
      metaTitleMatches: true,
      metaDescriptionMatches: true,
    })
    expect(result.cwv.imageDimensionCoverage).toBe('all')
    expect(result.cwv.inlineScriptBytes).toBe(new TextEncoder().encode('window.pageReady = true').length)
    expect(result.relevance.coreContentCharacterCount).toBeGreaterThanOrEqual(300)
    expect(result.relevance.socialProof).toBe('case_study')
    expect(result.relevance.primaryImage).toEqual({ format: 'webp', width: 800, height: 600 })
    expect(result.relevance.hasResponsiveMobileCss).toBe(true)
    expect(result.conversion.formFieldCount).toBe(3)
    expect(result.conversion.hasTrustSignals).toBe(true)
    expect(result.conversion.hasFooterContact).toBe(true)
    expect(result.conversion.cta).toBe('present')
    expect(result.conversion.conversionSteps).toBe(2)
    expect(result.messageMatch.intent).toBeUndefined()
    expect(result.cwv.heroImage).toBeUndefined()
    expect(result.relevance.valueProposition).toBe('first_viewport')
    expect(result.accuracy).toBeUndefined()
  })

  it('scores missing CTA and conversion path as explicit zero-band facts', () => {
    const result = analyzeContentV23Html(
      '<html><body><p>plain content without actions</p></body></html>',
      'widget',
    )

    expect(result.conversion.cta).toBe('none')
    expect(result.conversion.conversionSteps).toBeGreaterThan(5)
  })

  it('counts CTA, form, and success signals as conversion steps', () => {
    const result = analyzeContentV23Html(`
      <html><body>
        <a href="/contact">Contact Us</a>
        <form><input name="email"><button type="submit">Submit</button></form>
        <p>Thank you for your inquiry.</p>
      </body></html>
    `, 'widget')

    expect(result.conversion.cta).toBe('present')
    expect(result.conversion.conversionSteps).toBe(3)
  })

  it('leaves message-match fields blank when no traceable search term is available', () => {
    const result = analyzeContentV23Html('<html><head><title>Mini Excavator</title></head><body><h1>Mini Excavator</h1></body></html>', null)

    expect(result.messageMatch).toEqual({})
  })

  it('matches Unicode search terms without changing the legacy publish gate normalizer', () => {
    const result = analyzeContentV23Html(`
      <html><head><title>小型挖掘机厂家</title><meta name="description" content="小型挖掘机现货供应"></head>
      <body><h1>小型挖掘机厂家</h1><p>小型挖掘机适合工程作业，附隐私声明。</p><section>客户案例</section><footer>地址：山东省青岛市</footer></body></html>
    `, '小型挖掘机')

    expect(result.messageMatch).toEqual({
      h1: 'exact',
      first100: 'exact',
      metaTitleMatches: true,
      metaDescriptionMatches: true,
    })
    expect(result.relevance.socialProof).toBe('case_study')
    expect(result.conversion.hasTrustSignals).toBe(true)
    expect(result.conversion.hasFooterContact).toBe(true)
  })

  it('treats class=footer regions as footer contact when the footer tag is absent', () => {
    const result = analyzeContentV23Html(`
      <html><body>
        <main><p>Product copy without a semantic footer.</p></main>
        <div class="footer">
          <p>Email sales@jingdongrubber.com Phone 0086-317-2276855</p>
        </div>
      </body></html>
    `, 'rubber sheet')

    expect(result.conversion.hasFooterContact).toBe(true)
  })

  it('does not treat modal-footer copy as page footer contact', () => {
    const result = analyzeContentV23Html(`
      <html><body>
        <main><p>Product copy</p></main>
        <div class="modal-footer">sales@example.com</div>
      </body></html>
    `, 'rubber sheet')

    expect(result.conversion.hasFooterContact).toBe(false)
  })

  it('records explicit negative static facts without inventing external measurements', () => {
    const result = analyzeContentV23Html('<html><body><img src="/image.jpg"><p>plain content</p></body></html>', 'widget')

    expect(result.messageMatch.h1).toBe('none')
    expect(result.messageMatch.first100).toBe('none')
    expect(result.messageMatch.metaTitleMatches).toBe(false)
    expect(result.cwv.imageDimensionCoverage).toBe('none')
    expect(result.cwv.inlineScriptBytes).toBe(0)
    expect(result.relevance.primaryImage).toBeUndefined()
    expect(result.relevance.hasResponsiveMobileCss).toBe(false)
    expect(result.relevance.socialProof).toBe('none')
    expect(result.conversion.formFieldCount).toBeUndefined()
    expect(result.conversion.cta).toBe('none')
    expect(result.conversion.conversionSteps).toBeGreaterThan(5)
    expect(result.cwv.heroImage).toBeUndefined()
  })

  it('classifies a later headline as below-fold when no hero claim is present', () => {
    const result = analyzeContentV23Html(`
      <html><body>
        <header class="site-header"><nav>Home Products Contact</nav></header>
        <main><section class="hero"><img src="/hero.jpg"></section>
          <section><h2 style="font-size: 28px">Industrial rubber sheets for demanding applications</h2></section>
        </main>
      </body></html>
    `, null)

    expect(result.relevance.valueProposition).toBe('below_fold')
  })

  it('does not treat generic section headings as a value proposition', () => {
    const result = analyzeContentV23Html(`
      <html><body>
        <header class="site-header"><nav>Home Products Contact</nav></header>
        <main>
          <section><h2>Recommended Products</h2><p>Browse our catalog.</p></section>
          <section><h2>Customer Case Studies</h2></section>
        </main>
      </body></html>
    `, null)

    expect(result.relevance.valueProposition).toBe('none')
  })

  it('treats viewport plus a typed media query as responsive mobile CSS', () => {
    const result = analyzeContentV23Html(`
      <html><head>
        <meta name="viewport" content="width=device-width">
        <style>@media screen and (max-width: 767px){html, body{height: 100%;overflow-y: auto;}}</style>
      </head><body><p>Adapted layout</p></body></html>
    `, null)

    expect(result.relevance.hasResponsiveMobileCss).toBe(true)
  })

  it('does not treat viewport alone as responsive mobile CSS', () => {
    const result = analyzeContentV23Html(`
      <html><head><meta name="viewport" content="width=device-width"></head>
      <body><p>Desktop-only layout</p></body></html>
    `, null)

    expect(result.relevance.hasResponsiveMobileCss).toBe(false)
  })

  it('does not treat an unconditional print media query as responsive mobile CSS', () => {
    const result = analyzeContentV23Html(`
      <html><head>
        <meta name="viewport" content="width=device-width">
        <style>@media print { body { color: #000; } }</style>
      </head><body><p>Print styles only</p></body></html>
    `, null)

    expect(result.relevance.hasResponsiveMobileCss).toBe(false)
  })

  it('treats ISO certificates in visible copy as weak social proof', () => {
    const result = analyzeContentV23Html(`
      <html><body>
        <p>Having gained ISO 9001 and ISO 14001 certificates, we supply industrial rubber sheets.</p>
      </body></html>
    `, null)

    expect(result.relevance.socialProof).toBe('logo_only')
  })

  it('treats a customer logo wall as weak social proof', () => {
    const result = analyzeContentV23Html(`
      <html><body>
        <div class="partner-logos">
          <img src="/clients/acme.png" alt="Acme">
        </div>
      </body></html>
    `, null)

    expect(result.relevance.socialProof).toBe('logo_only')
  })

  it('does not treat a site brand logo as social proof', () => {
    const result = analyzeContentV23Html(`
      <html><body>
        <div class="logo"><img src="/wp-content/uploads/2020/09/LOGO-1.png" alt="Jingdong"></div>
        <nav>HOME ABOUT US Company Honor Contact Us</nav>
        <p>Industrial rubber sheets for export.</p>
      </body></html>
    `, null)

    expect(result.relevance.socialProof).toBe('none')
  })

  it('aggregates multiple search terms into one page-level Message Match', () => {
    const html = `<!doctype html>
      <html><head>
        <title>Mini Excavator Supplier</title>
        <meta name="description" content="Factory support for mini excavator buyers.">
      </head><body>
        <h1>Mini Excavator Supplier</h1>
        <p>Find a mini excavator designed for construction contractors.</p>
      </body></html>`

    const result = analyzeContentV23Html(html, ['mini excavator', 'small digger'])

    expect(result.messageMatch).toEqual({
      h1: 'exact',
      first100: 'exact',
      metaTitleMatches: true,
      metaDescriptionMatches: true,
    })
    expect(result.messageMatch.h1).not.toBeUndefined()
  })

  it('does not stack Message Match facts when two keywords hit the same placements', () => {
    const once = analyzeContentV23Html(
      '<html><head><title>Mini Excavator</title><meta name="description" content="Mini excavator and small digger"></head><body><h1>Mini Excavator</h1><p>Small digger available now.</p></body></html>',
      'mini excavator',
    )
    const twice = analyzeContentV23Html(
      '<html><head><title>Mini Excavator</title><meta name="description" content="Mini excavator and small digger"></head><body><h1>Mini Excavator</h1><p>Small digger available now.</p></body></html>',
      ['mini excavator', 'small digger'],
    )

    expect(twice.messageMatch.h1).toBe(once.messageMatch.h1)
    expect(twice.messageMatch.metaTitleMatches).toBe(true)
    expect(twice.messageMatch.metaDescriptionMatches).toBe(true)
  })

  it('passes a placement when any keyword matches, even if another misses', () => {
    const result = analyzeContentV23Html(
      '<html><head><title>Mini Excavator</title></head><body><h1>Mini Excavator</h1><p>Industrial equipment.</p></body></html>',
      ['small digger', 'mini excavator'],
    )

    expect(result.messageMatch.h1).toBe('exact')
    expect(result.messageMatch.metaTitleMatches).toBe(true)
    expect(result.messageMatch.first100).toBe('none')
  })

  it('does not treat a script mention of logo as social proof', () => {
    const result = analyzeContentV23Html(`
      <html><body>
        <p>Industrial rubber sheets for export.</p>
        <script>var logo = 1; window.clientWidth = 1024;</script>
      </body></html>
    `, null)

    expect(result.relevance.socialProof).toBe('none')
  })
})
