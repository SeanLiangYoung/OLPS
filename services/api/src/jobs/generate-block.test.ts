import { describe, expect, it } from 'vitest'
import {
  finalizeGeneratedBlockProps,
  shouldRetryBlockValidation,
} from './generate-block.js'
import type { GeneratedLinkIndex } from './resolve-generated-links.js'

describe('shouldRetryBlockValidation', () => {
  it('仅在 attempt 为 0 时允许重试', () => {
    expect(shouldRetryBlockValidation(0)).toBe(true)
    expect(shouldRetryBlockValidation(1)).toBe(false)
    expect(shouldRetryBlockValidation(2)).toBe(false)
  })
})

describe('finalizeGeneratedBlockProps', () => {
  it('规范化 richtext 字符串并解析可匹配的站内路径 link', () => {
    const linkIndex: GeneratedLinkIndex = new Map([
      ['/about/', { ref: 'page', id: 'page-about' }],
    ])
    const result = finalizeGeneratedBlockProps(
      {
        content: 'Hello',
        buttonLink: '/about/',
      },
      [
        { key: 'content', type: 'richtext' },
        { key: 'buttonLink', type: 'link' },
      ],
      linkIndex,
    )
    expect(result.content).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }],
    })
    expect(result.buttonLink).toEqual({
      kind: 'internal',
      target: { ref: 'page', id: 'page-about' },
    })
  })

  it('无法匹配的路径保持 external', () => {
    const result = finalizeGeneratedBlockProps(
      { buttonLink: '/missing/' },
      [{ key: 'buttonLink', type: 'link' }],
      new Map(),
    )
    expect(result.buttonLink).toEqual({
      kind: 'external',
      url: '/missing/',
      newWindow: false,
    })
  })
})
