export type AssociableDocument = {
  documentId: string
  sourcePath: string | null
  assetRefs?: string[]
}

export type AssociableAsset = {
  assetId: string
  sourcePath: string
}

export type KnowledgeAssetSnapshot = {
  assetId: string
  role: string | null
  sourcePath: string
  mimeType: string
  caption: string | null
  width: number | null
  height: number | null
}

/** 去掉文件名与「下载文档 / 产品主图…」一类叶子目录，收束到产品根（优先止于 产品N） */
export function productFolderRoot(sourcePath: string): string | null {
  const normalized = sourcePath.replace(/\\/g, '/').replace(/\/+$/, '')
  const parts = normalized.split('/').filter(Boolean)
  if (parts.length < 2) return null
  if (parts[parts.length - 1]!.includes('.')) parts.pop()
  while (parts.length > 0) {
    const leaf = parts[parts.length - 1]!
    if (
      /^(下载文档|产品主图.*|产品详情.*|images?|img|assets?|media)$/i.test(leaf) ||
      leaf.includes('产品主图') ||
      leaf.includes('产品详情') ||
      leaf.includes('下载文档')
    ) {
      parts.pop()
      continue
    }
    break
  }
  const productIndex = parts.findIndex(
    (part) => /^产品\d+/u.test(part) || /^product[-_]?\d+/i.test(part),
  )
  if (productIndex >= 0) {
    return `${parts.slice(0, productIndex + 1).join('/')}/`
  }
  if (parts.length < 3) return null
  return `${parts.join('/')}/`
}

/** 文档 → 关联 assetId 列表（显式 refs ∪ 同产品目录邻近素材） */
export function associateAssetsToDocuments(
  documents: AssociableDocument[],
  assets: AssociableAsset[],
): Map<string, string[]> {
  const assetsByRoot = new Map<string, string[]>()
  for (const asset of assets) {
    const root = productFolderRoot(asset.sourcePath)
    if (!root) continue
    const list = assetsByRoot.get(root) ?? []
    list.push(asset.assetId)
    assetsByRoot.set(root, list)
  }

  const ownership = new Map<string, string[]>()
  for (const document of documents) {
    const ids = new Set<string>()
    for (const ref of document.assetRefs ?? []) {
      if (ref) ids.add(String(ref))
    }
    if (document.sourcePath) {
      const root = productFolderRoot(document.sourcePath)
      if (root) {
        for (const assetId of assetsByRoot.get(root) ?? []) ids.add(assetId)
      }
    }
    ownership.set(document.documentId, [...ids])
  }
  return ownership
}

/** 按所选文档从 ownership 取出素材快照（去重，保持 assets 原序） */
export function selectAssetsForDocuments(
  documentIds: string[],
  ownership: Map<string, string[]>,
  assets: KnowledgeAssetSnapshot[],
): KnowledgeAssetSnapshot[] {
  const wanted = new Set<string>()
  for (const documentId of documentIds) {
    for (const assetId of ownership.get(documentId) ?? []) wanted.add(assetId)
  }
  return assets.filter((asset) => wanted.has(asset.assetId))
}
