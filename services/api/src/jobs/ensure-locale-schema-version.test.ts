import { describe, expect, it } from 'vitest'
import { ensureLocaleSchemaVersion } from './ensure-locale-schema-version.js'

describe('ensureLocaleSchemaVersion', () => {
  it('模型省略 schemaVersion 时补成 1', () => {
    const locale = {
      locale: 'en',
      slug: 'about',
      title: 'About',
      summary: '',
      cover: null,
      seo: { title: 'About', description: '', ogImage: null },
      blocks: [],
      sourceHash: null,
      updatedAt: '2026-01-01T00:00:00.000Z',
    }
    ensureLocaleSchemaVersion(locale)
    expect(locale.schemaVersion).toBe(1)
  })

  it('模型写出错误 schemaVersion 时改回 1', () => {
    const locale = { schemaVersion: 2, locale: 'en', title: 'About' }
    ensureLocaleSchemaVersion(locale)
    expect(locale.schemaVersion).toBe(1)
  })

  it('传入 targetLocale 时强制写入 locale 字段', () => {
    const locale = { schemaVersion: 1, title: '首页', blocks: [] }
    ensureLocaleSchemaVersion(locale, 'zh-CN')
    expect(locale.schemaVersion).toBe(1)
    expect(locale.locale).toBe('zh-CN')
  })

  it('传入 targetLocale 时覆盖模型写错的语言代码', () => {
    const locale = { schemaVersion: 1, locale: 'en', title: '首页' }
    ensureLocaleSchemaVersion(locale, 'zh-CN')
    expect(locale.locale).toBe('zh-CN')
  })
})
