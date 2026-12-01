import { describe, expect, it } from 'vitest'
import { fieldShapeExamples, shapeExamplesForFields } from './field-shape-examples.js'

describe('fieldShapeExamples', () => {
  it('richtext 为 tip tap doc + paragraph 形状', () => {
    const richtext = fieldShapeExamples.richtext as {
      type: string
      content: Array<{ type: string; content?: Array<{ type: string; text?: string }> }>
    }
    expect(richtext.type).toBe('doc')
    expect(richtext.content[0]?.type).toBe('paragraph')
    expect(richtext.content[0]?.content?.[0]?.type).toBe('text')
  })

  it('link 含 external 与 internal 各一例', () => {
    const link = fieldShapeExamples.link as {
      external: { kind: string; url: string; newWindow: boolean }
      internal: { kind: string; target: { ref: string; id: string } }
    }
    expect(link.external).toEqual({
      kind: 'external',
      url: 'https://example.com',
      newWindow: true,
    })
    expect(link.internal).toEqual({
      kind: 'internal',
      target: { ref: 'page', id: 'home' },
    })
  })

  it('media 含 mediaId 与 assetId 形态', () => {
    const media = fieldShapeExamples.media as {
      mediaId: { mediaId: string }
      assetId: { assetId: string }
    }
    expect(media.mediaId).toEqual({ mediaId: '<mediaId from draft media library>' })
    expect(media.assetId).toEqual({ assetId: '<assetId from knowledgeAssets>' })
    expect(String(media.mediaId.mediaId)).toContain('<')
    expect(String(media.assetId.assetId)).toContain('<')
  })

  it('包含 text 与 boolean 等常用类型', () => {
    expect(typeof fieldShapeExamples.text).toBe('string')
    expect(fieldShapeExamples.boolean).toBe(true)
  })
})

describe('shapeExamplesForFields', () => {
  it('按字段 key 映射对应 type 的示例', () => {
    const shaped = shapeExamplesForFields([
      { key: 'heading', type: 'text' },
      { key: 'body', type: 'richtext' },
      { key: 'cta', type: 'link' },
      { key: 'cover', type: 'media' },
      { key: 'enabled', type: 'boolean' },
    ])
    expect(Object.keys(shaped)).toEqual(['heading', 'body', 'cta', 'cover', 'enabled'])
    expect(shaped.heading).toBe(fieldShapeExamples.text)
    expect(shaped.body).toBe(fieldShapeExamples.richtext)
    expect(shaped.cta).toBe(fieldShapeExamples.link)
    expect(shaped.cover).toBe(fieldShapeExamples.media)
    expect(shaped.enabled).toBe(fieldShapeExamples.boolean)
  })

  it('未知 type 不写入结果', () => {
    const shaped = shapeExamplesForFields([
      { key: 'known', type: 'text' },
      { key: 'unknown', type: 'not-a-real-type' },
    ])
    expect(shaped).toEqual({ known: fieldShapeExamples.text })
  })
})
