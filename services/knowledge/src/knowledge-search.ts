import fs from 'node:fs/promises'
import path from 'node:path'
import { listAllAssetMetaRecords, type AssetListItem, assetMetaToListItem } from './assets-catalog.js'
import { parseKnowledgeAssetRole, type KnowledgeAssetRole } from './asset-role.js'
import {
  InvalidProjectPathError,
  listProjectFiles,
} from './project-files.js'
import { assertLegalSiteId } from './site-id.js'

const TEXT_EXTENSIONS = new Set([
  '.md',
  '.txt',
  '.csv',
  '.json',
  '.xml',
  '.html',
  '.htm',
  '.css',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.yaml',
  '.yml',
  '.svg',
  '.mdx',
])

const SNIPPET_RADIUS = 80
const FILENAME_EXACT_BONUS = 200
const PHRASE_IN_TITLE_BONUS = 50
const PHRASE_IN_CONTENT_PER_OCC = 20
const MAX_PHRASE_OCC_COUNTED = 10
const TITLE_TOKEN_WEIGHT = 5
const CONTENT_TOKEN_WEIGHT = 1

const STOP_WORDS = new Set([
  '的',
  '是',
  '了',
  '什么',
  '在',
  '有',
  '和',
  '与',
  '对',
  '从',
  'the',
  'is',
  'a',
  'an',
  'what',
  'how',
  'are',
  'was',
  'were',
  'do',
  'does',
  'did',
  'be',
  'been',
  'being',
  'have',
  'has',
  'had',
  'it',
  'its',
  'in',
  'on',
  'at',
  'to',
  'for',
  'of',
  'with',
  'by',
  'this',
  'that',
  'these',
  'those',
])

export class KnowledgeSearchError extends Error {
  readonly code:
    | 'search_query_required'
    | 'search_bad_request'
    | 'invalid_role'
    | 'invalid_path'

  constructor(code: KnowledgeSearchError['code'], message: string) {
    super(message)
    this.code = code
  }
}

export type KnowledgeSearchHit = {
  path: string
  snippet: string
  score: number
  assetId?: string
  role?: KnowledgeAssetRole
}

export type KnowledgeSearchResult = {
  hits: KnowledgeSearchHit[]
  /** 预留给后续向量检索扩展；本期恒为 null */
  embed: null
}

export type KnowledgeSearchBody = {
  query?: unknown
  role?: unknown
  pathPrefix?: unknown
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

function isTextPath(relativePath: string): boolean {
  return TEXT_EXTENSIONS.has(path.extname(relativePath).toLowerCase())
}

/** 中英混合分词：停用词过滤；汉字长度>2 时补充 bigram 与单字 */
export function tokenizeSearchQuery(query: string): string[] {
  const rawTokens = query
    .toLowerCase()
    .split(/[\s,，。！？、；：""''（）()\-_/\\·~～…]+/)
    .filter((token) => token.length > 1)
    .filter((token) => !STOP_WORDS.has(token))

  const tokens: string[] = []
  for (const token of rawTokens) {
    const hasCjk = /[\u4e00-\u9fff\u3400-\u4dbf]/.test(token)
    if (hasCjk && token.length > 2) {
      const chars = [...token]
      for (let index = 0; index < chars.length - 1; index += 1) {
        tokens.push(`${chars[index]}${chars[index + 1]}`)
      }
      for (const character of chars) {
        if (!STOP_WORDS.has(character)) tokens.push(character)
      }
      tokens.push(token)
    } else {
      tokens.push(token)
    }
  }
  return [...new Set(tokens)]
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0
  let count = 0
  let from = 0
  while (from <= haystack.length) {
    const index = haystack.indexOf(needle, from)
    if (index < 0) break
    count += 1
    from = index + Math.max(needle.length, 1)
  }
  return count
}

function buildSnippetFromIndex(text: string, index: number, needleLength: number): string {
  const start = Math.max(0, index - SNIPPET_RADIUS)
  const end = Math.min(text.length, index + needleLength + SNIPPET_RADIUS)
  let snippet = text.slice(start, end).replace(/\s+/g, ' ').trim()
  if (start > 0) snippet = `…${snippet}`
  if (end < text.length) snippet = `${snippet}…`
  return snippet
}

function pickSnippet(text: string, query: string, tokens: string[]): string {
  const lowerText = text.toLowerCase()
  const lowerQuery = query.toLowerCase().trim()
  if (lowerQuery) {
    const phraseIndex = lowerText.indexOf(lowerQuery)
    if (phraseIndex >= 0) return buildSnippetFromIndex(text, phraseIndex, lowerQuery.length)
  }
  for (const token of tokens) {
    const index = lowerText.indexOf(token)
    if (index >= 0) return buildSnippetFromIndex(text, index, token.length)
  }
  return text.slice(0, SNIPPET_RADIUS * 2).replace(/\s+/g, ' ').trim()
}

export function scoreSearchDocument(input: {
  path: string
  title: string
  content: string
  query: string
  tokens: string[]
}): { score: number; snippet: string } | null {
  const lowerPath = input.path.toLowerCase()
  const fileName = path.posix.basename(lowerPath)
  const lowerTitle = input.title.toLowerCase()
  const lowerContent = input.content.toLowerCase()
  const lowerQuery = input.query.toLowerCase().trim()
  let score = 0

  if (lowerQuery) {
    const baseName = fileName.replace(/\.[^.]+$/, '')
    if (baseName === lowerQuery || fileName === lowerQuery) score += FILENAME_EXACT_BONUS
    if (lowerTitle.includes(lowerQuery)) score += PHRASE_IN_TITLE_BONUS
    const phraseOcc = Math.min(countOccurrences(lowerContent, lowerQuery), MAX_PHRASE_OCC_COUNTED)
    score += phraseOcc * PHRASE_IN_CONTENT_PER_OCC
  }

  for (const token of input.tokens) {
    if (lowerTitle.includes(token)) score += TITLE_TOKEN_WEIGHT
    const contentOcc = Math.min(countOccurrences(lowerContent, token), MAX_PHRASE_OCC_COUNTED)
    score += contentOcc * CONTENT_TOKEN_WEIGHT
  }

  if (score <= 0) return null
  return {
    score,
    snippet: pickSnippet(input.content, input.query, input.tokens),
  }
}

function titleFromPathAndContent(relativePath: string, content: string): string {
  const heading = content.match(/^#\s+(.+)$/m)
  if (heading?.[1]?.trim()) return heading[1].trim()
  return path.posix.basename(relativePath)
}

function assetSearchText(item: AssetListItem & { roleReason?: string }): string {
  const parts = [item.sourcePath, item.caption ?? '', item.roleReason ?? '', item.assetId]
  return parts.join('\n')
}

async function searchTextFiles(
  knowledgeRoot: string,
  siteId: string,
  query: string,
  tokens: string[],
  pathPrefix: string | undefined,
): Promise<KnowledgeSearchHit[]> {
  const files = await listProjectFiles(knowledgeRoot, siteId, pathPrefix)
  const hits: KnowledgeSearchHit[] = []
  const projectDir = resolveProjectDir(knowledgeRoot, siteId)
  for (const file of files) {
    if (!isTextPath(file.path)) continue
    const abs = path.join(projectDir, ...file.path.split('/'))
    const content = await fs.readFile(abs, 'utf8')
    const title = titleFromPathAndContent(file.path, content)
    const scored = scoreSearchDocument({
      path: file.path,
      title,
      content,
      query,
      tokens,
    })
    if (!scored) continue
    hits.push({ path: file.path, snippet: scored.snippet, score: scored.score })
  }
  return hits
}

async function searchAssets(
  projectDir: string,
  query: string,
  tokens: string[],
  roleFilter: KnowledgeAssetRole | undefined,
  pathPrefix: string | undefined,
): Promise<KnowledgeSearchHit[]> {
  const records = await listAllAssetMetaRecords(projectDir)
  const hits: KnowledgeSearchHit[] = []
  for (const meta of records) {
    const item = assetMetaToListItem(meta)
    if (roleFilter && item.role !== roleFilter) continue
    if (pathPrefix) {
      const normalizedPrefix = pathPrefix.replace(/\/+$/, '')
      const underPrefix =
        item.sourcePath === normalizedPrefix || item.sourcePath.startsWith(`${normalizedPrefix}/`)
      if (!underPrefix) continue
    }
    const searchable = assetSearchText({ ...item, roleReason: meta.roleReason })
    const title = item.caption?.trim() || path.posix.basename(item.sourcePath)
    const scored = scoreSearchDocument({
      path: item.sourcePath,
      title,
      content: searchable,
      query,
      tokens,
    })
    if (!scored) continue
    hits.push({
      path: item.sourcePath,
      snippet: scored.snippet,
      score: scored.score,
      assetId: item.assetId,
      role: item.role,
    })
  }
  return hits
}

function parseQuery(body: KnowledgeSearchBody): string {
  if (body.query === undefined || body.query === null) {
    throw new KnowledgeSearchError('search_query_required', 'query is required')
  }
  if (typeof body.query !== 'string') {
    throw new KnowledgeSearchError('search_query_required', 'query must be a string')
  }
  const query = body.query.trim()
  if (query === '') {
    throw new KnowledgeSearchError('search_query_required', 'query must not be empty')
  }
  return query
}

function parseRoleFilter(body: KnowledgeSearchBody): KnowledgeAssetRole | undefined {
  if (body.role === undefined || body.role === null) return undefined
  if (typeof body.role !== 'string' || body.role.trim() === '') {
    throw new KnowledgeSearchError('invalid_role', 'role must be a non-empty string')
  }
  const role = parseKnowledgeAssetRole(body.role)
  if (!role) {
    throw new KnowledgeSearchError('invalid_role', `invalid role: ${body.role}`)
  }
  return role
}

function parsePathPrefix(body: KnowledgeSearchBody): string | undefined {
  if (body.pathPrefix === undefined || body.pathPrefix === null) return undefined
  if (typeof body.pathPrefix !== 'string') {
    throw new KnowledgeSearchError('invalid_path', 'pathPrefix must be a string')
  }
  const trimmed = body.pathPrefix.trim()
  if (trimmed === '') return undefined
  return trimmed
}

function sortHitsByScore(hits: KnowledgeSearchHit[]): KnowledgeSearchHit[] {
  return [...hits].sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score
    return left.path.localeCompare(right.path)
  })
}

export async function searchKnowledgeProject(
  knowledgeRoot: string,
  siteId: string,
  body: KnowledgeSearchBody,
): Promise<KnowledgeSearchResult> {
  const query = parseQuery(body)
  const tokens = tokenizeSearchQuery(query)
  const roleFilter = parseRoleFilter(body)
  const pathPrefix = parsePathPrefix(body)
  const projectDir = resolveProjectDir(knowledgeRoot, siteId)

  try {
    // 带 role 时只返回该类资产命中，避免混入无角色的 wiki/来源正文
    if (roleFilter) {
      const assetHits = await searchAssets(projectDir, query, tokens, roleFilter, pathPrefix)
      return { hits: sortHitsByScore(assetHits), embed: null }
    }

    const textHits = await searchTextFiles(knowledgeRoot, siteId, query, tokens, pathPrefix)
    const assetHits = await searchAssets(projectDir, query, tokens, undefined, pathPrefix)
    const seen = new Set<string>()
    const hits: KnowledgeSearchHit[] = []
    for (const hit of [...textHits, ...assetHits]) {
      const key = hit.assetId ? `asset:${hit.assetId}` : `path:${hit.path}`
      if (seen.has(key)) continue
      seen.add(key)
      hits.push(hit)
    }
    return { hits: sortHitsByScore(hits), embed: null }
  } catch (err) {
    if (err instanceof InvalidProjectPathError) {
      throw new KnowledgeSearchError('invalid_path', err.message)
    }
    throw err
  }
}
