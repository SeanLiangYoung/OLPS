import { completeJson } from '../ai-client.js'

export const MAX_PLANNED_QUERIES = 6

const ALLOWED_ASSET_ROLES = new Set([
  'logo',
  'partner_logo',
  'locale_icon',
  'product_image',
  'certificate',
  'background',
  'map_screenshot',
  'qr_code',
  'video_product',
  'document_scan',
  'other',
])

export type PlannedKnowledgeQuery = {
  query: string
  role?: string
  pathPrefix?: string
}

export type PlanKnowledgeQueriesInput = {
  title?: string
  requirements?: string
  instruction?: string
  siteStatus?: string
  gaps?: string[]
}

type CompleteJsonFn = (input: {
  system: string
  user: string
}) => Promise<Record<string, unknown>>

const SYSTEM = `你为网站生成任务规划知识库检索词。只返回 JSON：{"queries":[{"query":"短检索词","role":"可选素材角色","pathPrefix":"可选路径前缀"}]}。
规则：
1. queries 最多 ${MAX_PLANNED_QUERIES} 条，每条 query 为 2～40 字的具体检索词，面向产品名、规格、公司信息、联系方式等可在资料中命中的短语。
2. 结合用户要求与站点现状：已有页面/内容类型不要重复检索无关主题；缺口字段优先生成对应检索词。
3. role 仅在需要限定素材时填写（如 logo、product_image、qr_code）；不确定则省略。
4. pathPrefix 仅在明确应限制 wiki/ 或 raw/sources/ 子树时填写；不确定则省略。
5. 不要输出解释性长句；不要编造与要求无关的词。`

function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length ? trimmed : undefined
}

function normalizePlannedQueries(raw: unknown): PlannedKnowledgeQuery[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('知识库检索规划返回的 JSON 不是对象')
  }
  const queriesRaw = (raw as { queries?: unknown }).queries
  if (!Array.isArray(queriesRaw)) {
    throw new Error('知识库检索规划缺少 queries 数组')
  }
  const ordered: PlannedKnowledgeQuery[] = []
  const seen = new Set<string>()
  for (const entry of queriesRaw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const record = entry as Record<string, unknown>
    const query = asNonEmptyString(record.query)
    if (!query || query.length < 2 || query.length > 40) continue
    const key = query.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const roleRaw = asNonEmptyString(record.role)
    const role = roleRaw && ALLOWED_ASSET_ROLES.has(roleRaw) ? roleRaw : undefined
    const pathPrefix = asNonEmptyString(record.pathPrefix)
    ordered.push({
      query,
      ...(role ? { role } : {}),
      ...(pathPrefix ? { pathPrefix } : {}),
    })
    if (ordered.length >= MAX_PLANNED_QUERIES) break
  }
  return ordered
}

/** 根据用户要求与站点现状，规划知识库 /search 的 query 列表 */
export async function planKnowledgeQueries(
  input: PlanKnowledgeQueriesInput,
  complete: CompleteJsonFn = completeJson,
): Promise<PlannedKnowledgeQuery[]> {
  const title = (input.title ?? '').trim()
  const requirements = (input.requirements ?? '').trim()
  const instruction = (input.instruction ?? '').trim()
  const siteStatus = (input.siteStatus ?? '').trim()
  const gaps = (input.gaps ?? []).map((gap) => gap.trim()).filter(Boolean)
  if (!title && !requirements && !instruction && !siteStatus && !gaps.length) {
    return []
  }

  const parsed = await complete({
    system: SYSTEM,
    user: JSON.stringify({
      title: title || undefined,
      requirements: requirements || undefined,
      instruction: instruction || undefined,
      siteStatus: siteStatus || undefined,
      gaps: gaps.length ? gaps : undefined,
      maxQueries: MAX_PLANNED_QUERIES,
      output: '{queries:[{query,role?,pathPrefix?}]}',
    }),
  })
  return normalizePlannedQueries(parsed)
}
