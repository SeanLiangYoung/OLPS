import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import type pg from 'pg'
import { readAssetMeta, assetMetaDir } from './asset-meta.js'
import type { AssetMetaRecord } from './asset-meta.js'
import type { ImportStatusRecord } from './import-service.js'
import { manualWikiPath } from './manual-document.js'
import { readExtractedText } from './source-processing.js'
import { readFingerprintStore } from './project-fingerprints.js'
import { assertLegalSiteId } from './site-id.js'
import { withKnowledgeProjectionClient } from './projection-db.js'

export class KnowledgeProjectionError extends Error {
  readonly code: 'projection_not_configured' | 'kb_not_found' | 'import_not_found'

  constructor(code: KnowledgeProjectionError['code'], message: string) {
    super(message)
    this.code = code
  }
}

type RebuildSummary = {
  siteId: string
  importId: string | null
  documents: number
  manualDocuments: number
  assets: number
  imports: number
}

export function stableDocumentId(kbId: string, sourcePath: string, productKey?: string): string {
  const material = productKey ? `doc\0${kbId}\0${sourcePath}\0${productKey}` : `doc\0${kbId}\0${sourcePath}`
  const digest = createHash('sha256').update(material).digest('hex')
  return [
    digest.slice(0, 8),
    digest.slice(8, 12),
    `4${digest.slice(13, 16)}`,
    `8${digest.slice(17, 20)}`,
    digest.slice(20, 32),
  ].join('-')
}

function titleFromSourcePath(sourcePath: string): string {
  const base = path.posix.basename(sourcePath)
  const dot = base.lastIndexOf('.')
  if (dot <= 0) {
    return base
  }
  return base.slice(0, dot)
}

function resolveProjectDir(knowledgeRoot: string, siteId: string): string {
  assertLegalSiteId(siteId)
  const root = path.resolve(knowledgeRoot)
  const projectDir = path.resolve(root, siteId)
  const relative = path.relative(root, projectDir)
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`siteId escapes knowledge root: ${siteId}`)
  }
  return projectDir
}

async function readImportStatusRecord(projectDir: string, importId: string): Promise<ImportStatusRecord> {
  const filePath = path.join(projectDir, '.olps-knowledge', 'imports', importId, 'status.json')
  const raw = await fs.readFile(filePath, 'utf8')
  return JSON.parse(raw) as ImportStatusRecord
}

async function listImportIds(projectDir: string): Promise<string[]> {
  const importsDir = path.join(projectDir, '.olps-knowledge', 'imports')
  let names: string[]
  try {
    names = await fs.readdir(importsDir)
  } catch (err) {
    const nodeErr = err as NodeJS.ErrnoException
    if (nodeErr.code === 'ENOENT') {
      return []
    }
    throw err
  }
  return names.filter((name) => !name.startsWith('.')).sort()
}

async function listAssetMetaIds(projectDir: string): Promise<string[]> {
  const dir = assetMetaDir(projectDir)
  let names: string[]
  try {
    names = await fs.readdir(dir)
  } catch (err) {
    const nodeErr = err as NodeJS.ErrnoException
    if (nodeErr.code === 'ENOENT') {
      return []
    }
    throw err
  }
  return names.filter((name) => name.endsWith('.json')).map((name) => name.replace(/\.json$/, '')).sort()
}

async function resolveKnowledgeBase(
  client: pg.PoolClient,
  siteId: string,
): Promise<{ kbId: string; ownerUserId: string }> {
  const result = await client.query(
    'SELECT kb_id, owner_user_id FROM knowledge_bases WHERE site_id = $1',
    [siteId],
  )
  if (!result.rowCount) {
    throw new KnowledgeProjectionError('kb_not_found', `knowledge base missing for site: ${siteId}`)
  }
  const row = result.rows[0] as { kb_id: string; owner_user_id: string }
  return { kbId: row.kb_id, ownerUserId: row.owner_user_id }
}

async function upsertImportRow(
  client: pg.PoolClient,
  siteId: string,
  ownerUserId: string,
  record: ImportStatusRecord,
): Promise<void> {
  await client.query(
    `INSERT INTO knowledge_imports(
      import_id, site_id, user_id, draft_id, source_name, status, stats, error, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9::timestamptz,$10::timestamptz)
    ON CONFLICT (import_id) DO UPDATE SET
      site_id = EXCLUDED.site_id,
      user_id = EXCLUDED.user_id,
      draft_id = EXCLUDED.draft_id,
      source_name = EXCLUDED.source_name,
      status = EXCLUDED.status,
      stats = EXCLUDED.stats,
      error = EXCLUDED.error,
      updated_at = EXCLUDED.updated_at`,
    [
      record.importId,
      siteId,
      ownerUserId,
      record.draftId,
      record.sourceName,
      record.status,
      JSON.stringify(record.stats),
      record.error,
      record.createdAt,
      record.updatedAt,
    ],
  )
}

async function upsertDocumentFromText(
  client: pg.PoolClient,
  kbId: string,
  importId: string,
  sourcePath: string,
  title: string,
  content: string,
  fingerprint: string,
  kind: 'imported_text' | 'wiki_page',
  wikiPath: string | null,
  productKey?: string,
): Promise<void> {
  const docId = stableDocumentId(kbId, sourcePath, productKey)
  await client.query(
    `INSERT INTO knowledge_documents(
      doc_id, kb_id, title, content, created_at, updated_at,
      source_path, source_fingerprint, import_id, kind, wiki_path, asset_refs
    ) VALUES ($1,$2,$3,$4,NOW(),NOW(),$5,$6,$7,$8,$9,'[]'::jsonb)
    ON CONFLICT (doc_id) DO UPDATE SET
      title = EXCLUDED.title,
      content = EXCLUDED.content,
      updated_at = NOW(),
      source_path = EXCLUDED.source_path,
      source_fingerprint = EXCLUDED.source_fingerprint,
      import_id = EXCLUDED.import_id,
      kind = EXCLUDED.kind,
      wiki_path = EXCLUDED.wiki_path`,
    [docId, kbId, title, content, sourcePath, fingerprint, importId, kind, wikiPath],
  )
}

function parseWikiFrontmatter(raw: string): { title: string; content: string } {
  const normalized = raw.replace(/\r\n/g, '\n')
  const match = /^---\n([\s\S]*?)\n---\n\n?/.exec(normalized)
  if (!match) {
    const titleMatch = /^# (.+)\n/m.exec(normalized)
    const title = titleMatch?.[1]?.trim() ?? 'untitled'
    return { title, content: normalized }
  }
  const front = match[1]
  const body = normalized.slice(match[0].length)
  const titleLine = front.split('\n').find((line) => line.startsWith('title:'))
  let title = 'untitled'
  if (titleLine) {
    const rawTitle = titleLine.slice('title:'.length).trim()
    if (rawTitle.startsWith('"')) {
      title = JSON.parse(rawTitle) as string
    } else {
      title = rawTitle
    }
  }
  return { title: title.trim(), content: body.trim() }
}

async function readWikiProjectionBody(projectDir: string, wikiPath: string): Promise<{ title: string; content: string }> {
  const abs = path.join(projectDir, ...wikiPath.split('/'))
  const raw = await fs.readFile(abs, 'utf8')
  return parseWikiFrontmatter(raw)
}

async function upsertAssetRow(client: pg.PoolClient, kbId: string, meta: AssetMetaRecord): Promise<void> {
  await client.query(
    `INSERT INTO knowledge_assets(
      asset_id, kb_id, import_id, source_path, fingerprint, mime_type, byte_size,
      width, height, role, role_confidence, role_reason, caption, storage_key,
      promoted_media, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'{}'::jsonb,NOW(),NOW())
    ON CONFLICT (asset_id) DO UPDATE SET
      import_id = EXCLUDED.import_id,
      source_path = EXCLUDED.source_path,
      fingerprint = EXCLUDED.fingerprint,
      mime_type = EXCLUDED.mime_type,
      byte_size = EXCLUDED.byte_size,
      width = EXCLUDED.width,
      height = EXCLUDED.height,
      role = EXCLUDED.role,
      role_confidence = EXCLUDED.role_confidence,
      role_reason = EXCLUDED.role_reason,
      caption = EXCLUDED.caption,
      storage_key = EXCLUDED.storage_key,
      updated_at = NOW()`,
    [
      meta.assetId,
      kbId,
      meta.importId,
      meta.sourcePath,
      meta.fingerprint,
      meta.mime,
      meta.sizeBytes,
      meta.width ?? null,
      meta.height ?? null,
      meta.role ?? null,
      meta.roleConfidence ?? null,
      meta.roleReason ?? null,
      meta.caption ?? null,
      meta.sourcePath,
    ],
  )
}

/** 单条素材 meta 写完后立即同步到投影，供导入过程中刷新媒体资料列表 */
export async function projectKnowledgeAsset(input: {
  knowledgeRoot: string
  databaseUrl: string
  siteId: string
  assetId: string
  env?: NodeJS.ProcessEnv
}): Promise<void> {
  if (!input.databaseUrl.trim()) {
    throw new KnowledgeProjectionError('projection_not_configured', 'DATABASE_URL 未配置')
  }
  const env = input.env ?? process.env
  const projectDir = resolveProjectDir(input.knowledgeRoot, input.siteId)
  const meta = await readAssetMeta(projectDir, input.assetId)
  await withKnowledgeProjectionClient(input.databaseUrl, env, async (client) => {
    const { kbId } = await resolveKnowledgeBase(client, input.siteId)
    await upsertAssetRow(client, kbId, meta)
  })
}

const MANUAL_SOURCE_PREFIX = 'raw/sources/manual/'

function documentIdFromManualSourcePath(sourcePath: string): string | null {
  if (!sourcePath.startsWith(MANUAL_SOURCE_PREFIX) || !sourcePath.endsWith('.md')) {
    return null
  }
  const id = sourcePath.slice(MANUAL_SOURCE_PREFIX.length, -'.md'.length)
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return null
  }
  return id
}

async function listManualSourcePaths(projectDir: string): Promise<string[]> {
  const manualDir = path.join(projectDir, 'raw', 'sources', 'manual')
  let names: string[]
  try {
    names = await fs.readdir(manualDir)
  } catch (err) {
    const nodeErr = err as NodeJS.ErrnoException
    if (nodeErr.code === 'ENOENT') {
      return []
    }
    throw err
  }
  return names
    .filter((name) => name.endsWith('.md') && /^[0-9a-f-]{36}\.md$/i.test(name))
    .map((name) => `${MANUAL_SOURCE_PREFIX}${name}`)
    .sort()
}

async function upsertManualProjectionRow(
  client: pg.PoolClient,
  kbId: string,
  docId: string,
  title: string,
  content: string,
  sourcePath: string,
  wikiPath: string,
  fingerprint: string,
  sourceDocumentId?: string | null,
): Promise<void> {
  await client.query(
    `INSERT INTO knowledge_documents(
      doc_id, kb_id, title, content, source_document_id, created_at, updated_at,
      source_path, source_fingerprint, import_id, kind, wiki_path, asset_refs
    ) VALUES ($1,$2,$3,$4,$5,NOW(),NOW(),$6,$7,NULL,'manual',$8,'[]'::jsonb)
    ON CONFLICT (doc_id) DO UPDATE SET
      title = EXCLUDED.title,
      content = EXCLUDED.content,
      updated_at = NOW(),
      source_path = EXCLUDED.source_path,
      source_fingerprint = EXCLUDED.source_fingerprint,
      kind = EXCLUDED.kind,
      wiki_path = EXCLUDED.wiki_path`,
    [docId, kbId, title, content, sourceDocumentId ?? null, sourcePath, fingerprint, wikiPath],
  )
}

export async function deleteManualDocumentProjection(input: {
  databaseUrl: string
  siteId: string
  documentId: string
  env?: NodeJS.ProcessEnv
}): Promise<void> {
  if (!input.databaseUrl.trim()) {
    throw new KnowledgeProjectionError('projection_not_configured', 'DATABASE_URL 未配置')
  }
  const env = input.env ?? process.env
  await withKnowledgeProjectionClient(input.databaseUrl, env, async (client) => {
    const { kbId } = await resolveKnowledgeBase(client, input.siteId)
    await client.query('DELETE FROM knowledge_documents WHERE kb_id = $1 AND doc_id = $2 AND kind = $3', [
      kbId,
      input.documentId,
      'manual',
    ])
  })
}

export async function projectManualDocument(input: {
  knowledgeRoot: string
  databaseUrl: string
  siteId: string
  documentId: string
  title: string
  content: string
  sourcePath: string
  wikiPath: string
  fingerprint: string
  sourceDocumentId?: string | null
  env?: NodeJS.ProcessEnv
}): Promise<void> {
  if (!input.databaseUrl.trim()) {
    throw new KnowledgeProjectionError('projection_not_configured', 'DATABASE_URL 未配置')
  }
  const env = input.env ?? process.env
  await withKnowledgeProjectionClient(input.databaseUrl, env, async (client) => {
    const { kbId } = await resolveKnowledgeBase(client, input.siteId)
    await upsertManualProjectionRow(
      client,
      kbId,
      input.documentId,
      input.title,
      input.content,
      input.sourcePath,
      input.wikiPath,
      input.fingerprint,
      input.sourceDocumentId ?? null,
    )
  })
}

async function rebuildManualDocumentsProjection(
  client: pg.PoolClient,
  kbId: string,
  projectDir: string,
): Promise<number> {
  const paths = await listManualSourcePaths(projectDir)
  const seen = new Set<string>()
  let count = 0
  for (const sourcePath of paths) {
    const docId = documentIdFromManualSourcePath(sourcePath)
    if (!docId) {
      continue
    }
    seen.add(docId)
    const extracted = await readExtractedText(projectDir, sourcePath)
    const rawText = extracted.text
    const titleMatch = /^# (.+)\n/m.exec(rawText)
    const title = titleMatch?.[1]?.trim() ?? docId
    const content = rawText.replace(/^# .+\n\n?/, '')
    const wikiPath = manualWikiPath(docId)
    await upsertManualProjectionRow(
      client,
      kbId,
      docId,
      title,
      content,
      sourcePath,
      wikiPath,
      extracted.fingerprint,
    )
    count += 1
  }
  if (seen.size === 0) {
    await client.query("DELETE FROM knowledge_documents WHERE kb_id = $1 AND kind = 'manual'", [kbId])
    return 0
  }
  await client.query(
    "DELETE FROM knowledge_documents WHERE kb_id = $1 AND kind = 'manual' AND NOT (doc_id = ANY($2::text[]))",
    [kbId, [...seen]],
  )
  return count
}

export type ImportedSourceProjectionDoc = {
  title: string
  content: string
  fingerprint: string
  kind: 'imported_text' | 'wiki_page'
  wikiPath: string | null
  productKey?: string
}

/** 根据 fingerprint / wiki 文件收集单条来源应对齐到投影的文档行 */
function aliasProjectionContent(sourcePath: string, canonicalBody: string): string {
  const notice = `本页对应原始路径 \`${sourcePath}\`，内容指纹与已有摘要相同，未再次调用 AI 解析。`
  const body = canonicalBody.trim()
  return body ? `${notice}\n\n${body}` : notice
}

export async function collectImportedSourceProjectionDocs(
  projectDir: string,
  sourcePath: string,
  entry: { kind: string; wikiPath?: string; productWikiPaths?: string[]; aliasOfWikiPath?: string },
): Promise<ImportedSourceProjectionDoc[]> {
  if (entry.kind !== 'text') {
    return []
  }
  const extracted = await readExtractedText(projectDir, sourcePath)
  const docs: ImportedSourceProjectionDoc[] = []
  const productPaths = entry.productWikiPaths ?? []
  if (productPaths.length > 0) {
    for (const productWikiPath of productPaths) {
      const wikiBody = await readWikiProjectionBody(projectDir, productWikiPath)
      docs.push({
        title: wikiBody.title,
        content: wikiBody.content,
        fingerprint: extracted.fingerprint,
        kind: 'wiki_page',
        wikiPath: productWikiPath,
        productKey: path.posix.basename(productWikiPath, '.md'),
      })
    }
    if (entry.wikiPath) {
      const indexBody = await readWikiProjectionBody(projectDir, entry.wikiPath)
      docs.push({
        title: indexBody.title,
        content: indexBody.content,
        fingerprint: extracted.fingerprint,
        kind: 'wiki_page',
        wikiPath: entry.wikiPath,
        productKey: '__index__',
      })
    }
    return docs
  }
  if (entry.wikiPath) {
    const wikiBody = await readWikiProjectionBody(projectDir, entry.wikiPath)
    // 别名页：投影时始终取 canonical 正文，兼容历史上只写了跳转链接的 stub
    if (entry.aliasOfWikiPath) {
      const canonical = await readWikiProjectionBody(projectDir, entry.aliasOfWikiPath)
      docs.push({
        title: wikiBody.title === 'untitled' ? canonical.title : wikiBody.title,
        content: aliasProjectionContent(sourcePath, canonical.content),
        fingerprint: extracted.fingerprint,
        kind: 'wiki_page',
        wikiPath: entry.wikiPath,
      })
      return docs
    }
    docs.push({
      title: wikiBody.title,
      content: wikiBody.content,
      fingerprint: extracted.fingerprint,
      kind: 'wiki_page',
      wikiPath: entry.wikiPath,
    })
    return docs
  }
  docs.push({
    title: titleFromSourcePath(sourcePath),
    content: extracted.text,
    fingerprint: extracted.fingerprint,
    kind: 'imported_text',
    wikiPath: null,
  })
  return docs
}

async function upsertImportedSourceDocs(
  client: pg.PoolClient,
  kbId: string,
  importId: string,
  sourcePath: string,
  docs: ImportedSourceProjectionDoc[],
): Promise<number> {
  for (const doc of docs) {
    await upsertDocumentFromText(
      client,
      kbId,
      importId,
      sourcePath,
      doc.title,
      doc.content,
      doc.fingerprint,
      doc.kind,
      doc.wikiPath,
      doc.productKey,
    )
  }
  return docs.length
}

/** 单条来源 wiki 写完后立即同步到投影，供导入过程中刷新文字资料列表 */
export async function projectImportedSourceDocuments(input: {
  knowledgeRoot: string
  databaseUrl: string
  siteId: string
  importId: string
  sourcePath: string
  env?: NodeJS.ProcessEnv
}): Promise<number> {
  if (!input.databaseUrl.trim()) {
    throw new KnowledgeProjectionError('projection_not_configured', 'DATABASE_URL 未配置')
  }
  const env = input.env ?? process.env
  const projectDir = resolveProjectDir(input.knowledgeRoot, input.siteId)
  const store = await readFingerprintStore(projectDir)
  const entry = store[input.sourcePath]
  if (!entry || entry.kind !== 'text') {
    return 0
  }
  const docs = await collectImportedSourceProjectionDocs(projectDir, input.sourcePath, entry)
  if (docs.length === 0) {
    return 0
  }
  const record = await readImportStatusRecord(projectDir, input.importId)
  return withKnowledgeProjectionClient(input.databaseUrl, env, async (client) => {
    const { kbId, ownerUserId } = await resolveKnowledgeBase(client, input.siteId)
    await upsertImportRow(client, input.siteId, ownerUserId, record)
    return upsertImportedSourceDocs(client, kbId, input.importId, input.sourcePath, docs)
  })
}

async function rebuildImportProjection(
  client: pg.PoolClient,
  knowledgeRoot: string,
  siteId: string,
  kbId: string,
  ownerUserId: string,
  importId: string,
  importRecord?: ImportStatusRecord,
): Promise<{ documents: number; assets: number }> {
  const projectDir = resolveProjectDir(knowledgeRoot, siteId)
  const record = importRecord ?? (await readImportStatusRecord(projectDir, importId))
  await upsertImportRow(client, siteId, ownerUserId, record)

  await client.query(
    "DELETE FROM knowledge_documents WHERE kb_id = $1 AND import_id = $2 AND kind = 'imported_text'",
    [kbId, importId],
  )
  await client.query('DELETE FROM knowledge_assets WHERE kb_id = $1 AND import_id = $2', [kbId, importId])

  const store = await readFingerprintStore(projectDir)
  const writtenSet = new Set(record.stats.writtenPaths ?? [])
  let documents = 0
  for (const sourcePath of [...writtenSet].sort()) {
    const entry = store[sourcePath]
    if (!entry || entry.kind !== 'text') {
      continue
    }
    const docs = await collectImportedSourceProjectionDocs(projectDir, sourcePath, entry)
    documents += await upsertImportedSourceDocs(client, kbId, importId, sourcePath, docs)
  }

  let assets = 0
  for (const assetId of await listAssetMetaIds(projectDir)) {
    const meta = await readAssetMeta(projectDir, assetId)
    if (meta.importId !== importId) {
      continue
    }
    await upsertAssetRow(client, kbId, meta)
    assets += 1
  }

  return { documents, assets }
}

export async function rebuildKnowledgeProjection(input: {
  knowledgeRoot: string
  databaseUrl: string
  siteId: string
  importId?: string | null
  importRecord?: ImportStatusRecord
  env?: NodeJS.ProcessEnv
}): Promise<RebuildSummary> {
  if (!input.databaseUrl.trim()) {
    throw new KnowledgeProjectionError('projection_not_configured', 'DATABASE_URL 未配置')
  }
  const env = input.env ?? process.env
  return withKnowledgeProjectionClient(input.databaseUrl, env, async (client) => {
    const { kbId, ownerUserId } = await resolveKnowledgeBase(client, input.siteId)
    const projectDir = resolveProjectDir(input.knowledgeRoot, input.siteId)
    const importIds = input.importId
    ? [input.importId]
    : await listImportIds(projectDir)

    if (input.importId) {
      const statusPath = path.join(projectDir, '.olps-knowledge', 'imports', input.importId, 'status.json')
      try {
        await fs.access(statusPath)
      } catch {
        throw new KnowledgeProjectionError('import_not_found', `import not found: ${input.importId}`)
      }
    }

    let documents = 0
    let assets = 0
    for (const importId of importIds) {
      const partial = await rebuildImportProjection(
        client,
        input.knowledgeRoot,
        input.siteId,
        kbId,
        ownerUserId,
        importId,
        input.importRecord && input.importRecord.importId === importId ? input.importRecord : undefined,
      )
      documents += partial.documents
      assets += partial.assets
    }
    const manualDocuments = await rebuildManualDocumentsProjection(client, kbId, projectDir)
    await refreshDocumentAssetRefs(client, kbId)

    return {
      siteId: input.siteId,
      importId: input.importId ?? null,
      documents,
      manualDocuments,
      assets,
      imports: importIds.length,
    }
  })
}

/** 与 API Job 相同的产品目录邻近规则，重建投影后写回 asset_refs */
function productFolderRoot(sourcePath: string): string | null {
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

async function refreshDocumentAssetRefs(client: pg.PoolClient, kbId: string): Promise<void> {
  const documents = await client.query(
    'SELECT doc_id, source_path, asset_refs FROM knowledge_documents WHERE kb_id = $1',
    [kbId],
  )
  const assets = await client.query('SELECT asset_id, source_path FROM knowledge_assets WHERE kb_id = $1', [kbId])
  const assetsByRoot = new Map<string, string[]>()
  for (const asset of assets.rows) {
    const root = productFolderRoot(String(asset.source_path))
    if (!root) continue
    const list = assetsByRoot.get(root) ?? []
    list.push(String(asset.asset_id))
    assetsByRoot.set(root, list)
  }
  for (const document of documents.rows) {
    const ids = new Set<string>()
    const previous = Array.isArray(document.asset_refs)
      ? document.asset_refs.map((ref: unknown) => String(ref))
      : []
    for (const ref of previous) {
      if (ref) ids.add(ref)
    }
    if (typeof document.source_path === 'string' && document.source_path) {
      const root = productFolderRoot(document.source_path)
      if (root) {
        for (const assetId of assetsByRoot.get(root) ?? []) ids.add(assetId)
      }
    }
    const nextRefs = [...ids]
    if (nextRefs.length === previous.length && nextRefs.every((id, index) => id === previous[index])) {
      continue
    }
    await client.query('UPDATE knowledge_documents SET asset_refs = $2::jsonb, updated_at = NOW() WHERE doc_id = $1', [
      document.doc_id,
      JSON.stringify(nextRefs),
    ])
  }
}