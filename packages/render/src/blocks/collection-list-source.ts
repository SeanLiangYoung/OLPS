import type { BlockNode } from '@olps/domain'

export const COLLECTION_LIST_CURRENT_SOURCE_ERROR = 'source=current 仅用于总列表页或分组页'
export const COLLECTION_LIST_MISSING_COLLECTION_ID_ERROR = 'collection-list 缺少 collectionId'

/** 校验 core/collection-list 的 source 是否与内容 ref 匹配；非法时返回错误文案，合法返回 null */
export function collectionListSourceError(
  contentRef: string,
  blocks: BlockNode[],
): string | null {
  const walk = (nodes: BlockNode[]): string | null => {
    for (const block of nodes) {
      if (block.type === 'core/collection-list') {
        const source = block.props.source
        if (source === 'current' && (contentRef === 'page' || contentRef === 'item')) {
          return COLLECTION_LIST_CURRENT_SOURCE_ERROR
        }
        if (source === 'collection') {
          const collectionId = block.props.collectionId
          if (typeof collectionId !== 'string' || collectionId.length === 0) {
            return COLLECTION_LIST_MISSING_COLLECTION_ID_ERROR
          }
        }
      }
      const nested = walk(block.children ?? [])
      if (nested) return nested
    }
    return null
  }
  return walk(blocks)
}

export function assertCollectionListSourceForContent(
  contentRef: string,
  blocks: BlockNode[],
): void {
  const message = collectionListSourceError(contentRef, blocks)
  if (message) throw new Error(message)
}
