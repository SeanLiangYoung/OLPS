import { describe, expect, it } from 'vitest'
import { normalizeLocaleShellOutput } from './normalize-locale-shell-output.js'

describe('normalizeLocaleShellOutput', () => {
  it('已是 {locale: record} 时只保留 locale', () => {
    const locale = { schemaVersion: 1, locale: 'zh-CN', title: '首页', blocks: [] }
    expect(normalizeLocaleShellOutput({ locale, ref: 'page' })).toEqual({ locale })
  })

  it('语言文件本体（locale 为字符串）时包成 {locale: ...}', () => {
    const bare = {
      schemaVersion: 1,
      locale: 'zh-CN',
      slug: '',
      title: '首页',
      summary: '',
      cover: null,
      seo: { title: '首页', description: '', ogImage: null },
      blocks: [],
      sourceHash: null,
      updatedAt: '2026-12-02T00:00:00.000Z',
    }
    expect(normalizeLocaleShellOutput(bare)).toEqual({ locale: bare })
  })

  it('无法识别时原样返回', () => {
    expect(normalizeLocaleShellOutput({ props: {}, children: [] })).toEqual({ props: {}, children: [] })
    expect(normalizeLocaleShellOutput('x')).toBe('x')
  })
})
