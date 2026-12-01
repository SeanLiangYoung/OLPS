import { describe, expect, it } from 'vitest'
import { normalizeGeneratedProps } from './normalize-generated-props.js'

describe('normalizeGeneratedProps', () => {
  it('将单段 richtext 字符串转为 tip tap doc', () => {
    const result = normalizeGeneratedProps(
      { content: 'Hello world' },
      [{ key: 'content', type: 'richtext' }],
    )
    expect(result.content).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello world' }] }],
    })
  })

  it('按 \\n\\n 将 richtext 字符串切成多段 paragraph', () => {
    const result = normalizeGeneratedProps(
      { content: 'First\n\nSecond' },
      [{ key: 'content', type: 'richtext' }],
    )
    expect(result.content).toEqual({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'First' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Second' }] },
      ],
    })
  })

  it('空 richtext 字符串转为合法空 doc', () => {
    const result = normalizeGeneratedProps(
      { content: '' },
      [{ key: 'content', type: 'richtext' }],
    )
    expect(result.content).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph' }],
    })
  })

  it('已是 tip tap doc 的 richtext 原样保留', () => {
    const doc = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Keep' }] }],
    }
    const result = normalizeGeneratedProps(
      { content: doc },
      [{ key: 'content', type: 'richtext' }],
    )
    expect(result.content).toBe(doc)
  })

  it('将 http link 字符串转为 external', () => {
    const result = normalizeGeneratedProps(
      { href: 'https://example.com/path' },
      [{ key: 'href', type: 'link' }],
    )
    expect(result.href).toEqual({
      kind: 'external',
      url: 'https://example.com/path',
      newWindow: false,
    })
  })

  it('将 mailto link 字符串转为 external', () => {
    const result = normalizeGeneratedProps(
      { href: 'mailto:hello@example.com' },
      [{ key: 'href', type: 'link' }],
    )
    expect(result.href).toEqual({
      kind: 'external',
      url: 'mailto:hello@example.com',
      newWindow: false,
    })
  })

  it('将以斜杠开头的路径转为 external', () => {
    const result = normalizeGeneratedProps(
      { href: '/about' },
      [{ key: 'href', type: 'link' }],
    )
    expect(result.href).toEqual({
      kind: 'external',
      url: '/about',
      newWindow: false,
    })
  })

  it('合法 link object 保持不变', () => {
    const link = {
      kind: 'external',
      url: 'https://example.com',
      newWindow: true,
    }
    const result = normalizeGeneratedProps(
      { href: link },
      [{ key: 'href', type: 'link' }],
    )
    expect(result.href).toBe(link)
  })

  it('media 纯字符串不转换', () => {
    const result = normalizeGeneratedProps(
      { image: 'photo.png' },
      [{ key: 'image', type: 'media' }],
    )
    expect(result.image).toBe('photo.png')
  })

  it('media 对象保留 mediaId 与 assetId', () => {
    const byMedia = { mediaId: '11111111-1111-4111-8111-111111111101' }
    const byAsset = { assetId: '22222222-2222-4222-8222-222222222201' }
    const result = normalizeGeneratedProps(
      { image: byMedia, logo: byAsset },
      [
        { key: 'image', type: 'media' },
        { key: 'logo', type: 'media' },
      ],
    )
    expect(result.image).toBe(byMedia)
    expect(result.logo).toBe(byAsset)
  })

  it('只改动 fields 声明的 key，其它 props 键保留', () => {
    const result = normalizeGeneratedProps(
      {
        content: 'Body',
        title: 'Stay',
        extra: 42,
      },
      [{ key: 'content', type: 'richtext' }],
    )
    expect(result.title).toBe('Stay')
    expect(result.extra).toBe(42)
    expect(result.content).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Body' }] }],
    })
  })
})
