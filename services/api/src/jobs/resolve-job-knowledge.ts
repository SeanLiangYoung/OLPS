import type { PoolClient } from 'pg'
import { rankWikiPathsFromSearchHits } from '../extract-basic-info.js'
import {
  KnowledgeImportProxyError,
  readKnowledgeTextFileFromService,
  searchKnowledgeOnService,
  type KnowledgeSearchHit,
} from '../knowledge-service-client.js'
import { ContentError, type ContentContext } from '../content-sandbox.js'
import {
  associateAssetsToDocuments,
  productFolderRoot,
  selectAssetsForDocuments,
  type KnowledgeAssetSnapshot,
} from './associate-knowledge-assets.js'
import {
  planKnowledgeQueries,
  type PlanKnowledgeQueriesInput,
  type PlannedKnowledgeQuery,
} from './plan-knowledge-queries.js'

const MAX_DOCUMENTS = 8
const MAX_DOCUMENT_CHARS = 8000

export type JobKnowledgeDocument = {
  documentId: string
  title: string
  content: string
  sourcePath?: string | null
  assetRefs?: string[]
}

export type JobKnowledgeBundle = {
  knowledge: Array<{ documentId: string; title: string; content: string }>
  knowledgeAssets: KnowledgeAssetSnapshot[]
  assetOwnership: Record<string, string[]>
}

export const emptyJobKnowledgeBundle = (): JobKnowledgeBundle => ({
  knowledge: [],
  knowledgeAssets: [],
  assetOwnership: {},
})

function truncateContent(content: string): string {
  if (content.length <= MAX_DOCUMENT_CHARS) return content
  return `${content.slice(0, MAX_DOCUMENT_CHARS)}\n…`
}

export function buildJobKnowledgeQuery(parts: {
  title?: string
  requirements?: string
  instruction?: string
}): string {
  return [parts.title, parts.requirements, parts.instruction]
    .map((value) => (value ?? '').trim())
    .filter(Boolean)
    .join('\n')
}

function assetRowToSnapshot(asset: {
  asset_id: string
  role: string | null
  source_path: string
  mime_type: string
  caption: string | null
  width: number | null
  height: number | null
}): KnowledgeAssetSnapshot {
  return {
    assetId: asset.asset_id,
    role: asset.role ?? null,
    sourcePath: asset.source_path,
    mimeType: asset.mime_type,
    caption: asset.caption ?? null,
    width: asset.width ?? null,
    height: asset.height ?? null,
  }
}

/** 按文档 ID 从投影表装入资料与关联素材；写回路径邻近的 asset_refs */
export async function loadJobKnowledgeByDocumentIds(
  client: PoolClient,
  siteId: string,
  documentIds: string[],
  options: { requireAll?: boolean } = {},
): Promise<JobKnowledgeBundle> {
  const selected = [...new Set(documentIds)]
  if (!selected.length) return emptyJobKnowledgeBundle()

  const documents = await client.query(
    'SELECT d.* FROM knowledge_documents d JOIN knowledge_bases k USING(kb_id) WHERE k.site_id=$1 AND d.doc_id=ANY($2::text[])',
    [siteId, selected],
  )
  if (options.requireAll && documents.rowCount !== selected.length) {
    throw new ContentError('FORBIDDEN', { field: 'knowledgeDocumentIds' })
  }
  if (!documents.rowCount) return emptyJobKnowledgeBundle()

  const documentRows = documents.rows.map((document) => ({
    documentId: String(document.doc_id),
    sourcePath: typeof document.source_path === 'string' ? document.source_path : null,
    assetRefs: Array.isArray(document.asset_refs)
      ? document.asset_refs.map((ref: unknown) => String(ref))
      : [],
  }))

  const refIds = [...new Set(documentRows.flatMap((document) => document.assetRefs).filter(Boolean))]
  const pathPrefixes = [
    ...new Set(
      documentRows
        .map((document) => (document.sourcePath ? productFolderRoot(document.sourcePath) : null))
        .filter((root): root is string => Boolean(root)),
    ),
  ]

  const assetSnapshots: KnowledgeAssetSnapshot[] = []
  const seenAssetIds = new Set<string>()
  const pushRows = (rows: Array<Record<string, unknown>>) => {
    for (const row of rows) {
      const snapshot = assetRowToSnapshot(row as Parameters<typeof assetRowToSnapshot>[0])
      if (seenAssetIds.has(snapshot.assetId)) continue
      seenAssetIds.add(snapshot.assetId)
      assetSnapshots.push(snapshot)
    }
  }

  if (refIds.length) {
    const byIds = await client.query(
      `SELECT a.asset_id,a.role,a.source_path,a.mime_type,a.caption,a.width,a.height
       FROM knowledge_assets a JOIN knowledge_bases k USING(kb_id)
       WHERE k.site_id=$1 AND a.asset_id = ANY($2::text[])`,
      [siteId, refIds],
    )
    pushRows(byIds.rows)
  }

  if (pathPrefixes.length) {
    const likePatterns = pathPrefixes.map((prefix) => `${prefix}%`)
    const byPath = await client.query(
      `SELECT a.asset_id,a.role,a.source_path,a.mime_type,a.caption,a.width,a.height
       FROM knowledge_assets a JOIN knowledge_bases k USING(kb_id)
       WHERE k.site_id=$1 AND a.source_path LIKE ANY($2::text[])`,
      [siteId, likePatterns],
    )
    pushRows(byPath.rows)
  }

  const ownership = associateAssetsToDocuments(
    documentRows,
    assetSnapshots.map((asset) => ({ assetId: asset.assetId, sourcePath: asset.sourcePath })),
  )

  for (const document of documents.rows) {
    const nextRefs = ownership.get(String(document.doc_id)) ?? []
    const previous = Array.isArray(document.asset_refs)
      ? document.asset_refs.map((ref: unknown) => String(ref))
      : []
    if (nextRefs.length === previous.length && nextRefs.every((id, index) => id === previous[index])) {
      continue
    }
    await client.query(
      'UPDATE knowledge_documents SET asset_refs=$2::jsonb,updated_at=NOW() WHERE doc_id=$1',
      [document.doc_id, JSON.stringify(nextRefs)],
    )
  }

  const loadedIds = documents.rows.map((document) => String(document.doc_id))
  return {
    knowledge: documents.rows.map((document) => ({
      documentId: document.doc_id,
      title: document.title,
      content: truncateContent(String(document.content ?? '')),
    })),
    knowledgeAssets: selectAssetsForDocuments(loadedIds, ownership, assetSnapshots),
    assetOwnership: Object.fromEntries(ownership.entries()),
  }
}

async function loadDocumentsByWikiPaths(
  context: ContentContext,
  siteId: string,
  wikiPaths: string[],
): Promise<JobKnowledgeDocument[]> {
  if (!wikiPaths.length) return []
  const kb = await context.database.query('SELECT kb_id FROM knowledge_bases WHERE site_id=$1', [siteId])
  if (!kb.rowCount) return []
  const kbId = kb.rows[0].kb_id as string
  const rows = await context.database.query(
    `SELECT DISTINCT ON (wiki_path) doc_id, title, content, wiki_path, source_path, asset_refs
     FROM knowledge_documents
     WHERE kb_id=$1 AND wiki_path = ANY($2::text[])
     ORDER BY wiki_path, updated_at DESC NULLS LAST, created_at DESC`,
    [kbId, wikiPaths],
  )
  const byPath = new Map(
    rows.rows.map((row) => [
      String(row.wiki_path),
      {
        documentId: String(row.doc_id),
        title: String(row.title ?? ''),
        content: truncateContent(String(row.content ?? '')),
        sourcePath: typeof row.source_path === 'string' ? row.source_path : null,
        assetRefs: Array.isArray(row.asset_refs)
          ? row.asset_refs.map((ref: unknown) => String(ref))
          : [],
      } satisfies JobKnowledgeDocument,
    ]),
  )

  const ordered: JobKnowledgeDocument[] = []
  for (const wikiPath of wikiPaths) {
    const existing = byPath.get(wikiPath)
    if (existing) {
      ordered.push(existing)
      continue
    }
    try {
      const content = await readKnowledgeTextFileFromService(siteId, wikiPath)
      if (!content?.trim()) continue
      ordered.push({
        documentId: wikiPath,
        title: wikiPath.split('/').pop() || wikiPath,
        content: truncateContent(content),
        sourcePath: null,
        assetRefs: [],
      })
    } catch (error) {
      if (error instanceof KnowledgeImportProxyError && error.status === 404) continue
      throw error
    }
  }
  return ordered
}

async function loadAssetsByIds(
  context: ContentContext,
  siteId: string,
  assetIds: string[],
): Promise<KnowledgeAssetSnapshot[]> {
  const selected = [...new Set(assetIds.filter(Boolean))]
  if (!selected.length) return []
  const rows = await context.database.query(
    `SELECT a.asset_id,a.role,a.source_path,a.mime_type,a.caption,a.width,a.height
     FROM knowledge_assets a
     JOIN knowledge_bases k USING(kb_id)
     WHERE k.site_id=$1 AND a.asset_id = ANY($2::text[])`,
    [siteId, selected],
  )
  return rows.rows.map(assetRowToSnapshot)
}

type SearchFn = (
  siteId: string,
  input: { query: string; role?: string; pathPrefix?: string },
) => Promise<KnowledgeSearchHit[]>

type PlanQueriesFn = (input: PlanKnowledgeQueriesInput) => Promise<PlannedKnowledgeQuery[]>

/** 按规划检索词检索知识库，只装入命中资料与关联素材 */
export async function resolveJobKnowledgeBySearch(input: {
  context: ContentContext
  siteId: string
  title?: string
  requirements?: string
  instruction?: string
  siteStatus?: string
  gaps?: string[]
  topDocuments?: number
  search?: SearchFn
  planQueries?: PlanQueriesFn
}): Promise<JobKnowledgeBundle> {
  const plan = input.planQueries ?? ((payload) => planKnowledgeQueries(payload))
  const planned = await plan({
    title: input.title,
    requirements: input.requirements,
    instruction: input.instruction,
    siteStatus: input.siteStatus,
    gaps: input.gaps,
  })
  if (!planned.length) return emptyJobKnowledgeBundle()

  const search = input.search ?? searchKnowledgeOnService
  const hits: KnowledgeSearchHit[] = []
  for (const item of planned) {
    const batch = await search(input.siteId, {
      query: item.query,
      ...(item.role ? { role: item.role } : {}),
      ...(item.pathPrefix ? { pathPrefix: item.pathPrefix } : {}),
    })
    hits.push(...batch)
  }

  const topN = input.topDocuments ?? MAX_DOCUMENTS
  const rankedPaths = rankWikiPathsFromSearchHits(hits).slice(0, topN)
  const documents = await loadDocumentsByWikiPaths(input.context, input.siteId, rankedPaths)
  const hitAssetIds = hits
    .map((hit) => hit.assetId)
    .filter((assetId): assetId is string => typeof assetId === 'string' && assetId.length > 0)

  const dbDocumentIds = documents
    .map((document) => document.documentId)
    .filter((documentId) => !documentId.includes('/'))
  let bundle = emptyJobKnowledgeBundle()
  if (dbDocumentIds.length) {
    const client = await input.context.database.connect()
    try {
      bundle = await loadJobKnowledgeByDocumentIds(client, input.siteId, dbDocumentIds)
    } finally {
      client.release()
    }
  }

  const fileOnly = documents.filter((document) => document.documentId.includes('/'))
  const knowledge = [
    ...bundle.knowledge,
    ...fileOnly.map((document) => ({
      documentId: document.documentId,
      title: document.title,
      content: document.content,
    })),
  ]
  const extraAssets = await loadAssetsByIds(input.context, input.siteId, hitAssetIds)
  const assetById = new Map<string, KnowledgeAssetSnapshot>()
  for (const asset of [...bundle.knowledgeAssets, ...extraAssets]) {
    assetById.set(asset.assetId, asset)
  }

  return {
    knowledge: knowledge.slice(0, topN),
    knowledgeAssets: [...assetById.values()],
    assetOwnership: bundle.assetOwnership,
  }
}

/** 显式资料原样使用；否则按规划检索知识库 */
export async function resolveJobKnowledgeForGeneration(input: {
  context: ContentContext
  siteId: string
  title: string
  requirements: string
  instruction?: string
  siteStatus?: string
  explicitBundle: JobKnowledgeBundle | null
  search?: SearchFn
  planQueries?: PlanQueriesFn
}): Promise<JobKnowledgeBundle> {
  if (input.explicitBundle) {
    return {
      knowledge: input.explicitBundle.knowledge.slice(),
      knowledgeAssets: input.explicitBundle.knowledgeAssets.slice(),
      assetOwnership: { ...input.explicitBundle.assetOwnership },
    }
  }

  return resolveJobKnowledgeBySearch({
    context: input.context,
    siteId: input.siteId,
    title: input.title,
    requirements: input.requirements,
    instruction: input.instruction,
    siteStatus: input.siteStatus,
    search: input.search,
    planQueries: input.planQueries,
  })
}
