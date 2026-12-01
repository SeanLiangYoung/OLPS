import { describe, expect, it } from 'vitest'
import {
  EXAMPLE_ASSET_ID_PLACEHOLDER,
  EXAMPLE_MEDIA_ID_PLACEHOLDER,
  assertGenerationMediaRefs,
  filterOutlineBlocksForAvailableMedia,
  mediaGuidanceForPrompt,
} from './generation-media-policy.js'

describe('mediaGuidanceForPrompt', () => {
  it('有素材时要求只引用清单中的 assetId', () => {
    const guidance = mediaGuidanceForPrompt(2)
    expect(guidance).toMatch(/knowledgeAssets/)
    expect(guidance).toMatch(/assetId/)
    expect(guidance).toMatch(/禁止/)
  })

  it('无素材时要求省略必填媒体区块并禁止编造 id', () => {
    const guidance = mediaGuidanceForPrompt(0)
    expect(guidance).toMatch(/knowledgeAssets 为空|没有可用素材/)
    expect(guidance).toMatch(/禁止/)
    expect(guidance).toMatch(/media-example|编造|虚构/)
  })
})

describe('filterOutlineBlocksForAvailableMedia', () => {
  const catalogue = [
    {
      type: 'core/text',
      fields: [{ key: 'text', type: 'text', required: true }],
    },
    {
      type: 'core/image',
      fields: [{ key: 'image', type: 'media', required: true }],
    },
    {
      type: 'theme/hero',
      fields: [
        { key: 'heading', type: 'text', required: true },
        { key: 'cover', type: 'media', required: false },
      ],
    },
  ]

  it('无素材时去掉含必填 media 的区块类型', () => {
    const filtered = filterOutlineBlocksForAvailableMedia(
      [
        { id: 'a', type: 'core/text', requirements: 'Intro' },
        { id: 'b', type: 'core/image', requirements: 'Photo' },
        { id: 'c', type: 'theme/hero', requirements: 'Hero' },
      ],
      catalogue,
      0,
    )
    expect(filtered.map((block) => block.type)).toEqual(['core/text', 'theme/hero'])
  })

  it('有素材时保留原大纲', () => {
    const outline = [
      { id: 'b', type: 'core/image', requirements: 'Photo' },
    ]
    expect(filterOutlineBlocksForAvailableMedia(outline, catalogue, 3)).toEqual(outline)
  })
})

describe('assertGenerationMediaRefs', () => {
  const fields = [
    { key: 'image', type: 'media', required: true },
    { key: 'gallery', type: 'mediaList', required: false },
  ]

  it('允许清单内的 assetId', () => {
    expect(() =>
      assertGenerationMediaRefs(
        { image: { assetId: 'asset-1' }, gallery: [{ assetId: 'asset-1' }] },
        fields,
        new Set(['asset-1']),
      ),
    ).not.toThrow()
  })

  it('拒绝示例占位 mediaId / assetId', () => {
    expect(() =>
      assertGenerationMediaRefs(
        { image: { mediaId: EXAMPLE_MEDIA_ID_PLACEHOLDER } },
        fields,
        new Set(['asset-1']),
      ),
    ).toThrowError(/VALIDATION_FAILED/)
    try {
      assertGenerationMediaRefs(
        { image: { mediaId: EXAMPLE_MEDIA_ID_PLACEHOLDER } },
        fields,
        new Set(['asset-1']),
      )
    } catch (error) {
      expect(error).toMatchObject({ details: { reason: expect.stringMatching(/mediaId/) } })
    }
    try {
      assertGenerationMediaRefs(
        { image: { assetId: EXAMPLE_ASSET_ID_PLACEHOLDER } },
        fields,
        new Set(['asset-1']),
      )
      throw new Error('expected throw')
    } catch (error) {
      expect(error).toMatchObject({ details: { reason: expect.stringMatching(/assetId/) } })
    }
  })

  it('拒绝空 mediaId 与清单外 assetId', () => {
    expect(() =>
      assertGenerationMediaRefs({ image: { mediaId: '' } }, fields, new Set(['asset-1'])),
    ).toThrow()
    expect(() =>
      assertGenerationMediaRefs({ image: { assetId: 'unknown' } }, fields, new Set(['asset-1'])),
    ).toThrow()
  })

  it('无素材且必填媒体为空时失败', () => {
    expect(() => assertGenerationMediaRefs({ image: null }, fields, new Set())).toThrow()
  })
})
