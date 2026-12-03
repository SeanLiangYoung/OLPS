import { describe, expect, it } from 'vitest'
import { needsFixedStringsTranslation } from './fixed-strings-translation.js'

describe('needsFixedStringsTranslation', () => {
  it('源语言无固定文字时不需要翻译', () => {
    expect(
      needsFixedStringsTranslation({
        sourceEffective: {},
        targetEffective: {},
        packageNative: false,
      }),
    ).toBe(false)
  })

  it('目标缺少任一键时需要翻译', () => {
    expect(
      needsFixedStringsTranslation({
        sourceEffective: { a: 'Hello', b: 'World' },
        targetEffective: { a: '你好' },
        packageNative: true,
      }),
    ).toBe(true)
  })

  it('主题插件已提供原生译文且键齐全时跳过', () => {
    expect(
      needsFixedStringsTranslation({
        sourceEffective: { a: 'Hello', b: 'World' },
        targetEffective: { a: '你好', b: '世界' },
        packageNative: true,
      }),
    ).toBe(false)
  })

  it('非原生语言包且目标仍与源语言全文相同则需要翻译', () => {
    expect(
      needsFixedStringsTranslation({
        sourceEffective: { a: 'Hello', b: 'World' },
        targetEffective: { a: 'Hello', b: 'World' },
        packageNative: false,
      }),
    ).toBe(true)
  })

  it('非原生语言包但目标已有不同译文则跳过', () => {
    expect(
      needsFixedStringsTranslation({
        sourceEffective: { a: 'Hello', b: 'World' },
        targetEffective: { a: 'こんにちは', b: '世界' },
        packageNative: false,
      }),
    ).toBe(false)
  })
})
