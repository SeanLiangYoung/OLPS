import { describe, expect, it } from 'vitest'
import type { BlockNode } from '@olps/domain'
import {
  COLLECTION_LIST_CURRENT_SOURCE_ERROR,
  COLLECTION_LIST_MISSING_COLLECTION_ID_ERROR,
  assertCollectionListSourceForContent,
  collectionListSourceError,
} from './collection-list-source.js'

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
        collectionId: '22222222-2222-4222-8222-222222222202',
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
