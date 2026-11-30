import { describe, expect, it } from 'vitest'
import { validateSchema } from '@olps/domain'
import {
  normalizeSpecialPageSlug,
  slugFromNodeTitle,
} from './normalize-special-page-slug.js'
import type { ManagedContent } from '../content-sandbox.js'

function page(role: string | null, slug: string): ManagedContent {
  return {
    ref: 'page',
    meta: {
      schemaVersion: 1,
      pageId: '11111111-1111-4111-8111-111111111101',
      role,
      template: 'page',
      status: 'draft',
      createdAt: '2026-11-20T00:00:00.000Z',
      updatedAt: '2026-11-20T00:00:00.000Z',
    },
    locale: {
      schemaVersion: 1,
      locale: 'en',
      slug,
      title: 'Home',
      summary: '',
      cover: null,
      seo: { title: 'Home', description: '', ogImage: null },
      blocks: [],
      sourceHash: null,
      updatedAt: '2026-11-20T00:00:00.000Z',
    },
  }
}

describe('normalizeSpecialPageSlug', () => {
  it('将 home 与 not-found 的 slug 清空', () => {
    const home = page('home', 'home')
    normalizeSpecialPageSlug(home)
    expect(home.locale.slug).toBe('')

    const missing = page('not-found', '404')
    normalizeSpecialPageSlug(missing)
    expect(missing.locale.slug).toBe('')
  })

  it('不改动普通页面的 slug', () => {
    const about = page('about', 'about')
    normalizeSpecialPageSlug(about)
    expect(about.locale.slug).toBe('about')
  })

  it('修复 generate_nodes 合并已有 home 页面后的 slug 校验失败', () => {
    // 复现：newContent 按标题写出 slug=home，再合并已有 meta.role=home
    const content = page('home', slugFromNodeTitle('Home', null))
    expect(content.locale.slug).toBe('home')
    expect(
      validateSchema('page-locale', content.locale, { pageRole: 'home' }).valid,
    ).toBe(false)

    normalizeSpecialPageSlug(content)
    expect(
      validateSchema('page-locale', content.locale, { pageRole: 'home' }).valid,
    ).toBe(true)
  })
})

describe('slugFromNodeTitle', () => {
  it('home 与 not-found 返回空字符串', () => {
    expect(slugFromNodeTitle('Home', 'home')).toBe('')
    expect(slugFromNodeTitle('Page Not Found', 'not-found')).toBe('')
  })

  it('普通标题生成英文 slug', () => {
    expect(slugFromNodeTitle('About Us', 'about')).toBe('about-us')
    expect(slugFromNodeTitle('About Us', null)).toBe('about-us')
  })

  it('中文标题在提供 nodeId 时使用占位 slug', () => {
    expect(slugFromNodeTitle('解决方案', null, 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee')).toBe(
      'content-aaaaaaaabbbb',
    )
  })
})
