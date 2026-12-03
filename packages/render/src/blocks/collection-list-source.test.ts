import { describe, expect, it } from 'vitest'
import type { BlockNode } from '@olps/domain'
import {
  COLLECTION_LIST_CURRENT_SOURCE_ERROR,
  COLLECTION_LIST_MISSING_COLLECTION_ID_ERROR,
  assertCollectionListSourceForContent,
  collectionListSourceError,
  repairCollectionListSource,
} from './collection-list-source.js'

const COLLECTION_ID = '22222222-2222-4222-8222-222222222202'

function listBlock(props: Record<string, unknown>, children: BlockNode[] = []): BlockNode {
  return {
    id: 'list-1',
    type: 'core/collection-list',
    props,
    children,
  }
}

describe('collectionListSourceError', () => {
  it('page / item 上 source=current 返回错误', () => {
    const blocks = [listBlock({ source: 'current', pageSize: 10, sort: 'manual' })]
    expect(collectionListSourceError('page', blocks)).toBe(COLLECTION_LIST_CURRENT_SOURCE_ERROR)
    expect(collectionListSourceError('item', blocks)).toBe(COLLECTION_LIST_CURRENT_SOURCE_ERROR)
  })

  it('collection / group 上 source=current 合法', () => {
    const blocks = [listBlock({ source: 'current', pageSize: 10, sort: 'manual' })]
    expect(collectionListSourceError('collection', blocks)).toBeNull()
    expect(collectionListSourceError('group', blocks)).toBeNull()
  })

  it('source=collection 缺少 collectionId 返回错误', () => {
    const blocks = [listBlock({ source: 'collection', pageSize: 10, sort: 'manual' })]
    expect(collectionListSourceError('page', blocks)).toBe(COLLECTION_LIST_MISSING_COLLECTION_ID_ERROR)
  })

  it('source=collection 带 collectionId 合法', () => {
    const blocks = [
      listBlock({
        source: 'collection',
        collectionId: COLLECTION_ID,
        pageSize: 10,
        sort: 'manual',
      }),
    ]
    expect(collectionListSourceError('page', blocks)).toBeNull()
  })

  it('嵌套 children 中的非法 source 也能检出', () => {
    const blocks: BlockNode[] = [
      {
        id: 'wrap',
        type: 'core/columns',
        props: {},
        children: [listBlock({ source: 'current', pageSize: 2, sort: 'manual' })],
      },
    ]
    expect(() => assertCollectionListSourceForContent('page', blocks)).toThrow(
      COLLECTION_LIST_CURRENT_SOURCE_ERROR,
    )
  })
})

describe('repairCollectionListSource', () => {
  it('item 上 source=current 用所属 collectionId 改为 source=collection', () => {
    const blocks = [listBlock({ source: 'current', pageSize: 10, sort: 'manual' })]
    repairCollectionListSource('item', blocks, COLLECTION_ID)
    expect(blocks[0].props).toEqual({
      source: 'collection',
      collectionId: COLLECTION_ID,
      pageSize: 10,
      sort: 'manual',
    })
    expect(collectionListSourceError('item', blocks)).toBeNull()
  })

  it('page 上已有 collectionId 时只改 source', () => {
    const blocks = [
      listBlock({
        source: 'current',
        collectionId: COLLECTION_ID,
        pageSize: 8,
        sort: 'title',
      }),
    ]
    repairCollectionListSource('page', blocks)
    expect(blocks[0].props.source).toBe('collection')
    expect(blocks[0].props.collectionId).toBe(COLLECTION_ID)
    expect(collectionListSourceError('page', blocks)).toBeNull()
  })

  it('page 上无 collectionId 时保持原样以便后续校验失败', () => {
    const blocks = [listBlock({ source: 'current', pageSize: 10, sort: 'manual' })]
    repairCollectionListSource('page', blocks)
    expect(blocks[0].props.source).toBe('current')
    expect(collectionListSourceError('page', blocks)).toBe(COLLECTION_LIST_CURRENT_SOURCE_ERROR)
  })

  it('collection / group 上不改动 source=current', () => {
    const blocks = [listBlock({ source: 'current', pageSize: 10, sort: 'manual' })]
    repairCollectionListSource('collection', blocks, COLLECTION_ID)
    expect(blocks[0].props.source).toBe('current')
    expect(blocks[0].props.collectionId).toBeUndefined()
  })

  it('嵌套 children 中的 source=current 也会修复', () => {
    const blocks: BlockNode[] = [
      {
        id: 'wrap',
        type: 'core/columns',
        props: {},
        children: [listBlock({ source: 'current', pageSize: 2, sort: 'manual' })],
      },
    ]
    repairCollectionListSource('item', blocks, COLLECTION_ID)
    expect(blocks[0].children[0].props.source).toBe('collection')
    expect(blocks[0].children[0].props.collectionId).toBe(COLLECTION_ID)
  })
})
