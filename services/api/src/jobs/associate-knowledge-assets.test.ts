import { describe, expect, it } from 'vitest'
import {
  associateAssetsToDocuments,
  productFolderRoot,
  selectAssetsForDocuments,
} from './associate-knowledge-assets.js'

describe('productFolderRoot', () => {
  it('从产品目录下的下载文档路径收束到产品根目录', () => {
    const root = productFolderRoot(
      'raw/sources/展示/分类8：Weichai Generator Set/产品1/下载文档/潍柴/WEICHAI 50KW.pdf',
    )
    expect(root).toBe('raw/sources/展示/分类8：Weichai Generator Set/产品1/')
  })

  it('从产品主图目录收束到同一产品根目录', () => {
    const root = productFolderRoot(
      'raw/sources/展示/分类8：Weichai Generator Set/产品1/产品主图+副图/5.jpg',
    )
    expect(root).toBe('raw/sources/展示/分类8：Weichai Generator Set/产品1/')
  })
})

describe('associateAssetsToDocuments', () => {
  const docId = 'doc-weichai-50'
  const assetNear = {
    assetId: 'asset-near',
    sourcePath: 'raw/sources/展示/分类8：Weichai Generator Set/产品1/产品主图+副图/1.jpg',
  }
  const assetOther = {
    assetId: 'asset-other',
    sourcePath: 'raw/sources/展示/分类8：Weichai Generator Set/产品2/产品主图+副图/1.jpg',
  }

  it('asset_refs 为空时按产品目录把邻近素材关联到文档', () => {
    const map = associateAssetsToDocuments(
      [
        {
          documentId: docId,
          sourcePath: 'raw/sources/展示/分类8：Weichai Generator Set/产品1/下载文档/潍柴/a.pdf',
          assetRefs: [],
        },
      ],
      [assetNear, assetOther],
    )
    expect(map.get(docId)).toEqual(['asset-near'])
  })

  it('已有 asset_refs 时保留显式引用，不丢路径邻近素材', () => {
    const map = associateAssetsToDocuments(
      [
        {
          documentId: docId,
          sourcePath: 'raw/sources/展示/分类8：Weichai Generator Set/产品1/下载文档/潍柴/a.pdf',
          assetRefs: ['asset-explicit'],
        },
      ],
      [assetNear, { assetId: 'asset-explicit', sourcePath: 'raw/sources/elsewhere/x.png' }],
    )
    expect(map.get(docId)?.sort()).toEqual(['asset-explicit', 'asset-near'].sort())
  })
})

describe('selectAssetsForDocuments', () => {
  it('按文档集合取出去重后的素材快照', () => {
    const assets = [
      {
        assetId: 'a1',
        role: 'product_image',
        sourcePath: 'raw/sources/展示/分类8：Weichai/产品1/产品主图/1.jpg',
        mimeType: 'image/jpeg',
        caption: null,
        width: 100,
        height: 80,
      },
      {
        assetId: 'a2',
        role: 'product_image',
        sourcePath: 'raw/sources/展示/分类8：Weichai/产品2/产品主图/1.jpg',
        mimeType: 'image/jpeg',
        caption: null,
        width: 100,
        height: 80,
      },
    ]
    const ownership = new Map<string, string[]>([
      ['doc-1', ['a1']],
      ['doc-2', ['a1', 'a2']],
    ])
    const selected = selectAssetsForDocuments(['doc-1'], ownership, assets)
    expect(selected.map((item) => item.assetId)).toEqual(['a1'])
  })
})
