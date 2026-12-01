export type KnowledgeDocument = {
  documentId: string
  title: string
  content: string
}

const DEFAULT_TOP_N = 8

/** 标题含这些标记时视为总览文档，在命中集中优先保留 */
const OVERVIEW_MARKERS = ['公司', 'overview', 'about']

function isOverviewTitle(title: string): boolean {
  const lower = title.toLowerCase()
  return OVERVIEW_MARKERS.some((marker) => lower.includes(marker.toLowerCase()))
}

/** 按空白与标点切词；拉丁词小写；连续汉字取字符 bigram */
export function tokenizeForOverlap(text: string): Set<string> {
  const tokens = new Set<string>()
  const lower = text.toLowerCase()
  for (const match of lower.matchAll(/[a-z0-9]+/g)) tokens.add(match[0]!)
  for (const match of lower.matchAll(/[\u4e00-\u9fff]+/g)) {
    const run = match[0]!
    if (run.length === 1) {
      tokens.add(run)
      continue
    }
    for (let index = 0; index < run.length - 1; index += 1) {
      tokens.add(run.slice(index, index + 2))
    }
  }
  return tokens
}

function overlapScore(query: Set<string>, document: Set<string>): number {
  let score = 0
  for (const token of query) {
    if (document.has(token)) score += 1
  }
  return score
}

/**
 * 用节点 title + requirements 与知识库文档做词项重叠，取 topN。
 * 0 命中时返回全部 documents 的浅拷贝。
 */
export function selectKnowledgeForNode(input: {
  documents: KnowledgeDocument[]
  title: string
  requirements: string
  topN?: number
}): KnowledgeDocument[] {
  const topN = input.topN ?? DEFAULT_TOP_N
  const queryTokens = tokenizeForOverlap(`${input.title}\n${input.requirements}`)
  const scored = input.documents.map((document, index) => ({
    document,
    index,
    score: overlapScore(queryTokens, tokenizeForOverlap(`${document.title}\n${document.content}`)),
  }))
  const hits = scored.filter((entry) => entry.score > 0)
  if (hits.length === 0) return input.documents.slice()

  // 同分时总览文档（公司 / overview / about）排前，便于在 topN 截断时优先保留
  hits.sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score
    const overviewDelta =
      Number(isOverviewTitle(right.document.title)) - Number(isOverviewTitle(left.document.title))
    if (overviewDelta !== 0) return overviewDelta
    return left.index - right.index
  })

  return hits.slice(0, topN).map((entry) => entry.document)
}
