import { describe, expect, it } from 'vitest'
import { scoreComplianceV23 } from '../src/index.js'

const landingHtml = `<!doctype html>
<html><body>
  <main>
    <button>Get a Quote</button>
    <input type="search" aria-label="Search products">
    <p>Privacy Policy: we collect contact details to respond to enquiries and protect personal information.</p>
  </main>
  <nav><a href="/contact">Contact Us</a><a href="/about">About Us</a><a href="https://linkedin.com/company/acme">LinkedIn</a></nav>
  <footer>
    <p>Acme Machinery Co., Ltd. · Since 2008 · China</p>
    <p>Phone: +86 138 0000 1234</p>
    <p>Email: sales@acme.example</p>
    <p>Address: No. 88 Industrial Road, Qingdao, Shandong, China</p>
    <a href="/privacy">Privacy Policy</a>
  </footer>
</body></html>`

describe('scoreComplianceV23', () => {
  it('uses the documented item values, excluding C-07 until asset provenance exists', () => {
    const result = scoreComplianceV23({
      landingHtml,
      contactHtml: '<p>+86 138 0000 1234 sales@acme.example No. 88 Industrial Road, Qingdao, China</p>',
      aboutHtml: '<p>Founded 2008 in China</p>',
      privacyHtml: '<p>Contact Acme at sales@acme.example or +86 138 0000 1234.</p>',
      productListHtml: '<label>Filter products <input aria-label="Filter products"></label><label>Sort products <select aria-label="Sort products"><option>Price</option></select></label>',
      finalUrl: 'https://acme-machinery.example/',
      brandName: 'Acme Machinery',
      ctaProminence: 'prominent',
      assetProvenance: 'customer_authorized',
      socialLinkAvailability: 'all_available',
    })

    expect(result.groups.map((group) => [group.id, group.maxScore])).toEqual([
      ['lps-controlled', 18],
      ['website', 16],
      ['privacy-security', 30],
    ])
    expect(result.rawMaxScore).toBe(64)
    expect(result.rawScore).toBe(64)
    expect(result.isComplete).toBe(true)
    expect(result.normalizedScore).toBe(100)
    expect(check(result, 'C-01')).toMatchObject({ score: 5, status: 'passed' })
    expect(check(result, 'W-08')).toMatchObject({ score: 2, status: 'passed' })
    expect(check(result, 'P-01')).toMatchObject({ score: 12, status: 'passed' })
    expect(check(result, 'P-02')).toMatchObject({ score: 10, status: 'passed' })
    expect(result.groups.flatMap((group) => group.checks).find((item) => item.id === 'C-07')).toBeUndefined()
    expect(result.groups.flatMap((group) => group.checks).find((item) => item.id === 'P-03')).toBeUndefined()
    expect(result.groups.flatMap((group) => group.checks).find((item) => item.id === 'P-04')).toBeUndefined()
  })

  it('marks unavailable provider facts as missing instead of scoring them as failures', () => {
    const result = scoreComplianceV23({ landingHtml })

    expect(result.groups.flatMap((group) => group.checks).find((item) => item.id === 'C-07')).toBeUndefined()
    expect(check(result, 'P-02')).toMatchObject({ status: 'missing_data', score: 0, maxScore: 10 })
    expect(check(result, 'P-05')).toMatchObject({ status: 'missing_data', score: 0, maxScore: 4 })
    expect(check(result, 'P-06')).toMatchObject({ status: 'missing_data', score: 0, maxScore: 4 })
    expect(result.groups.flatMap((group) => group.checks).find((item) => item.id === 'P-03')).toBeUndefined()
    expect(result.groups.flatMap((group) => group.checks).find((item) => item.id === 'P-04')).toBeUndefined()
    expect(result.isComplete).toBe(false)
    expect(result.normalizedScore).toBeNull()
  })

  it('fails P-05 when the homepage snapshot found no privacy page', () => {
    const result = scoreComplianceV23({
      landingHtml,
      privacyPageAvailability: 'absent',
    })

    expect(check(result, 'P-05')).toMatchObject({
      status: 'failed',
      score: 0,
      maxScore: 4,
      detail: '未发现隐私政策页面。',
    })
  })

  it('keeps P-05 missing when a discovered privacy page could not be fetched', () => {
    const result = scoreComplianceV23({
      landingHtml,
      privacyPageAvailability: 'unavailable',
    })

    expect(check(result, 'P-05')).toMatchObject({ status: 'missing_data', score: 0, maxScore: 4 })
  })

  it('scores captured privacy HTML even if availability was marked absent', () => {
    const result = scoreComplianceV23({
      landingHtml,
      privacyHtml: '<p>Contact Acme at sales@acme.example or +86 138 0000 1234.</p>',
      privacyPageAvailability: 'absent',
    })

    expect(check(result, 'P-05')).toMatchObject({ status: 'passed', score: 4 })
  })

  it('derives P-06 brand from page metadata when brandName is omitted', () => {
    const result = scoreComplianceV23({
      landingHtml: '<html><head><title>Silicone Rubber Sheet &#8211; JINGDONG RUBBER</title></head><body></body></html>',
      finalUrl: 'https://www.jingdongrubber.com/',
    })

    expect(check(result, 'P-06')).toMatchObject({ status: 'passed', score: 4 })
  })

  it('detects contact and about links in WordPress menus without nav or footer tags', () => {
    const result = scoreComplianceV23({
      landingHtml: `<html><body>
        <ul class="menu">
          <li><a href="/company-profile/">ABOUT US</a></li>
          <li><a href="/contact-us-2/">Contact Us</a></li>
        </ul>
        <main><p>Industrial rubber sheets.</p></main>
      </body></html>`,
    })

    expect(check(result, 'W-01')).toMatchObject({ status: 'passed', score: 3 })
    expect(check(result, 'W-05')).toMatchObject({ status: 'passed', score: 3 })
  })

  it('accepts +86/0086 landlines, not only 11-digit mobiles', () => {
    expect(check(scoreComplianceV23({
      landingHtml: '<footer>Tel: 0086-531-88661668</footer>',
    }), 'C-02')).toMatchObject({ status: 'passed', score: 3 })
    expect(check(scoreComplianceV23({
      landingHtml: '<footer>Phone 0086-317-2276855/2211585</footer>',
    }), 'C-02')).toMatchObject({ status: 'passed', score: 3 })
    expect(check(scoreComplianceV23({
      landingHtml: '<footer>Call +86 531 8866 1668</footer>',
    }), 'C-02')).toMatchObject({ status: 'passed', score: 3 })
    expect(check(scoreComplianceV23({
      landingHtml: '<footer><a href="tel:+86-531-88661668">Call us</a></footer>',
    }), 'C-02')).toMatchObject({ status: 'passed', score: 3 })
  })

  it('detects common company-year phrasings, not only Since YYYY', () => {
    expect(check(scoreComplianceV23({
      landingHtml: '<p>Jingdong rubber factory was built in 1985, it has been a leader in China.</p>',
    }), 'C-05')).toMatchObject({ status: 'passed', score: 2 })
    expect(check(scoreComplianceV23({
      landingHtml: '<p>Jingdong Rubber Co., Ltd. was founded in 2002 with a registered capital of 50 million yuan.</p>',
    }), 'C-05')).toMatchObject({ status: 'passed', score: 2 })
    expect(check(scoreComplianceV23({
      landingHtml: '<p>Over 40 years of experience in exporting rubber sheets.</p>',
    }), 'C-05')).toMatchObject({ status: 'passed', score: 2 })
    expect(check(scoreComplianceV23({
      landingHtml: '<p>Established in 1998. Serving customers worldwide.</p>',
    }), 'C-05')).toMatchObject({ status: 'passed', score: 2 })
    expect(check(scoreComplianceV23({
      landingHtml: '<p>本公司始建于1985年，专业生产橡胶板。</p>',
    }), 'C-05')).toMatchObject({ status: 'passed', score: 2 })
    expect(check(scoreComplianceV23({
      landingHtml: '<footer>© Copyright Jingdong rubber 2020. All rights reserved.</footer>',
    }), 'C-05')).toMatchObject({ status: 'failed', score: 0 })
    expect(check(scoreComplianceV23({
      landingHtml: '<p>3 years warranty. ISO 9001 certified.</p>',
    }), 'C-05')).toMatchObject({ status: 'failed', score: 0 })
  })

  it('detects about-page founding year for W-06', () => {
    expect(check(scoreComplianceV23({
      landingHtml: '<p>Industrial rubber sheets.</p>',
      aboutHtml: '<p>Jingdong Rubber Co., Ltd. was founded in 2002 with a registered capital of 50 million yuan.</p>',
    }), 'W-06')).toMatchObject({ status: 'passed', score: 1 })
  })

  it('keeps C-02 failed for foreign numbers and non-phone digit runs', () => {
    expect(check(scoreComplianceV23({
      landingHtml: '<footer>Call +44 20 7946 0958 or SKU 2024001234</footer>',
    }), 'C-02')).toMatchObject({ status: 'failed', score: 0 })
    expect(check(scoreComplianceV23({
      landingHtml: '<footer>Since 2000-8612345678 Industrial Road</footer>',
    }), 'C-02')).toMatchObject({ status: 'failed', score: 0 })
  })

  it('records the SSL redline when the verified final URL is HTTP', () => {
    const result = scoreComplianceV23({
      landingHtml,
      finalUrl: 'http://acme-machinery.example/',
    })

    expect(check(result, 'P-02')).toMatchObject({ status: 'failed', score: 0, maxScore: 10 })
    expect(result.redlines).toMatchObject({ ssl: 'failed', recommendPauseAds: false })
  })
})

function check(result: ReturnType<typeof scoreComplianceV23>, id: string) {
  const found = result.groups.flatMap((group) => group.checks).find((item) => item.id === id)
  expect(found).toBeDefined()
  return found!
}
