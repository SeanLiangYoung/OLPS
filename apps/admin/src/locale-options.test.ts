import { describe, expect, it } from 'vitest'
import {
  filterLocaleOptions,
  localeDisplayName,
  localeOptions,
  localeOptionsExcluding,
  resolveLocaleOption,
} from './locale-options'

describe('localeOptions', () => {
  it('包含常用语言，并用中英文名称展示', () => {
    const french = localeOptions.find((option) => option.code === 'fr')
    expect(french).toMatchObject({
      code: 'fr',
      dir: 'ltr',
      zhName: '法语',
      enName: 'French',
    })
    expect(french?.label).toContain('fr')

    const arabic = localeOptions.find((option) => option.code === 'ar')
    expect(arabic?.dir).toBe('rtl')
  })

  it('支持用中文名、英文名、代码与常见别名搜索', () => {
    const byChinese = filterLocaleOptions(localeOptions, '英文')
    expect(byChinese.map((option) => option.code)).toEqual(
      expect.arrayContaining(['en', 'en-US', 'en-GB', 'en-AU']),
    )

    const byEnglish = filterLocaleOptions(localeOptions, 'english')
    expect(byEnglish.some((option) => option.code === 'en')).toBe(true)

    const byCode = filterLocaleOptions(localeOptions, 'ja')
    expect(byCode.map((option) => option.code)).toEqual(['ja'])

    const byAlias = filterLocaleOptions(localeOptions, '简体')
    expect(byAlias.some((option) => option.code === 'zh-CN')).toBe(true)
  })

  it('排除已经启用的语言', () => {
    const available = localeOptionsExcluding(['en', 'zh-CN'])
    expect(available.some((option) => option.code === 'en')).toBe(false)
    expect(available.some((option) => option.code === 'zh-CN')).toBe(false)
    expect(available.some((option) => option.code === 'fr')).toBe(true)
  })

  it('解析已启用语言的展示名称', () => {
    expect(resolveLocaleOption('fr')).toMatchObject({
      code: 'fr',
      zhName: '法语',
      enName: 'French',
      dir: 'ltr',
    })
    expect(resolveLocaleOption('ar').dir).toBe('rtl')
    expect(resolveLocaleOption('hi')).toMatchObject({
      code: 'hi',
      zhName: '印地语',
      enName: 'Hindi',
      dir: 'ltr',
    })
  })

  it('提供管理界面语言自称展示名', () => {
    expect(localeDisplayName('zh-CN')).toBe('简体中文')
    expect(localeDisplayName('en')).toBe('English')
    expect(localeDisplayName('hi')).toBe('हिन्दी')
    expect(localeDisplayName('ja')).toBe('日本語')
  })

  it('支持用印度语常见叫法搜索', () => {
    expect(filterLocaleOptions(localeOptions, '印度语').map((option) => option.code)).toEqual(['hi'])
    expect(filterLocaleOptions(localeOptions, '印地').map((option) => option.code)).toEqual(['hi'])
  })
})
