import type { GenerationNode } from './cms-generation'

export type JobProgressCounts = {
  completed: number
  failed: number
  skipped: number
  areas: number
  nodeTotal: number
  currentNodeId: string | null
  lastFailureSummary: string
  /** 本次任务中生成失败的节点，用于结构表迫切程度标红 */
  failedNodeIds: string[]
  /** 失败节点对应的错误文案（评分失败为真实渲染原因） */
  failedNodeErrors: Record<string, string>
}

export type GenerationScoreOverlay = {
  urgency?: string | null
  status?: string
  score?: number | null
  error?: string | null
  generationFailed?: boolean
}

export type JobProgressStored = JobProgressCounts & {
  after: number
}

export type JobProgressEvent = {
  type: string
  payload: Record<string, unknown>
}

const DEFAULT_MIN_PERCENT = 5
const FAILURE_SUMMARY_MAX = 240

export function flattenGenerationNodes(nodes: GenerationNode[]): GenerationNode[] {
  return nodes.flatMap((node) => [node, ...flattenGenerationNodes(node.children ?? [])])
}

export function countGenerationNodes(nodes: GenerationNode[]): number {
  return flattenGenerationNodes(nodes).length
}

export function findNodeTitle(nodes: GenerationNode[], nodeId: string): string {
  for (const node of flattenGenerationNodes(nodes)) {
    if (node.nodeId === nodeId) {
      const title = node.title.trim()
      return title || nodeId
    }
  }
  return nodeId
}

export function emptyJobProgress(nodeTotal = 0): JobProgressCounts {
  return {
    completed: 0,
    failed: 0,
    skipped: 0,
    areas: 0,
    nodeTotal,
    currentNodeId: null,
    lastFailureSummary: '',
    failedNodeIds: [],
    failedNodeErrors: {},
  }
}

/** 把生成/评分失败节点叠到评分色点上：失败 → critical（红），并带上 error */
export function mergeGenerationFailuresIntoScores<T extends GenerationScoreOverlay>(
  scores: Record<string, T>,
  failedNodeIds: string[],
  failedNodeErrors: Record<string, string> = {},
): Record<string, T | (T & { urgency: 'critical'; status: 'failed'; generationFailed: true })> {
  if (!failedNodeIds.length) return scores
  const next: Record<string, T | (T & { urgency: 'critical'; status: 'failed'; generationFailed: true })> = {
    ...scores,
  }
  for (const nodeId of failedNodeIds) {
    const previous = scores[nodeId]
    const failureError = failedNodeErrors[nodeId]
    next[nodeId] = {
      ...(previous ?? ({} as T)),
      urgency: 'critical',
      status: 'failed',
      score: previous?.score ?? null,
      error: failureError ?? previous?.error ?? null,
      generationFailed: true,
    }
  }
  return next
}

export function endedNodeCount(counts: Pick<JobProgressCounts, 'completed' | 'failed' | 'skipped'>): number {
  return counts.completed + counts.failed + counts.skipped
}

export function jobProgressPercent(
  counts: Pick<JobProgressCounts, 'completed' | 'failed' | 'skipped' | 'nodeTotal'>,
  options?: { status?: string; minPercent?: number },
): number {
  const status = options?.status
  if (status === 'completed' || status === 'failed') return 100
  const total = counts.nodeTotal
  if (total <= 0) return options?.minPercent ?? DEFAULT_MIN_PERCENT
  return Math.round((100 * endedNodeCount(counts)) / total)
}

export function jobTerminalStatusText(input: {
  status: string
  completed: number
  failed: number
  skipped: number
}): string {
  if (input.status === 'completed') return '处理完成'
  if (input.status !== 'failed') return '正在生成内容…'
  if (input.completed > 0 || input.skipped > 0) {
    return `部分完成（成功 ${input.completed} / 失败 ${input.failed} / 跳过 ${input.skipped}）`
  }
  return '处理没有完成'
}

export function truncateFailureText(text: string, maxLength = FAILURE_SUMMARY_MAX): string {
  const trimmed = text.trim()
  if (!trimmed) return ''
  if (trimmed.length <= maxLength) return trimmed
  return `${trimmed.slice(0, maxLength)}…`
}

export function failureTextFromPayload(
  payload: Record<string, unknown>,
  fallback: (value: unknown) => string,
): string {
  if (typeof payload.error === 'string' && payload.error.trim()) {
    return truncateFailureText(payload.error)
  }
  if (payload.error !== undefined) {
    return truncateFailureText(fallback(payload.error))
  }
  if (payload.details !== undefined) {
    return truncateFailureText(fallback(payload.details))
  }
  return truncateFailureText(fallback(payload))
}

function payloadNodeId(payload: Record<string, unknown>): string | null {
  if (typeof payload.nodeId !== 'string' || !payload.nodeId) return null
  return payload.nodeId
}

export function applyJobProgressEvent(
  state: JobProgressCounts,
  event: JobProgressEvent,
  options?: { failureText?: (payload: Record<string, unknown>) => string },
): JobProgressCounts {
  const payload = event.payload
  const next: JobProgressCounts = {
    ...state,
    failedNodeIds: [...state.failedNodeIds],
    failedNodeErrors: { ...state.failedNodeErrors },
  }
  switch (event.type) {
    case 'job_started': {
      if (typeof payload.nodeTotal === 'number' && Number.isFinite(payload.nodeTotal) && payload.nodeTotal >= 0) {
        next.nodeTotal = Math.floor(payload.nodeTotal)
      }
      return next
    }
    case 'node_started': {
      const nodeId = payloadNodeId(payload)
      if (nodeId) next.currentNodeId = nodeId
      return next
    }
    case 'node_completed': {
      const nodeId = payloadNodeId(payload)
      if (nodeId) {
        next.currentNodeId = nodeId
        next.failedNodeIds = next.failedNodeIds.filter((id) => id !== nodeId)
        if (nodeId in next.failedNodeErrors) {
          const { [nodeId]: _removed, ...rest } = next.failedNodeErrors
          next.failedNodeErrors = rest
        }
      }
      next.completed += 1
      return next
    }
    case 'node_failed': {
      const nodeId = payloadNodeId(payload)
      const text = options?.failureText
        ? options.failureText(payload)
        : failureTextFromPayload(payload, (value) => String(value))
      if (nodeId) {
        next.currentNodeId = nodeId
        if (!next.failedNodeIds.includes(nodeId)) next.failedNodeIds = [...next.failedNodeIds, nodeId]
        if (text) next.failedNodeErrors = { ...next.failedNodeErrors, [nodeId]: text }
      }
      next.failed += 1
      if (text) next.lastFailureSummary = text
      return next
    }
    case 'node_skipped': {
      const nodeId = payloadNodeId(payload)
      if (nodeId) next.currentNodeId = nodeId
      next.skipped += 1
      return next
    }
    case 'outline_completed': {
      const nodeId = payloadNodeId(payload)
      if (nodeId) next.currentNodeId = nodeId
      return next
    }
    case 'block_completed': {
      next.areas += 1
      return next
    }
    default:
      return next
  }
}

export function parseJobProgressStored(raw: string | null): JobProgressStored {
  const empty: JobProgressStored = { ...emptyJobProgress(), after: 0 }
  if (!raw) return empty
  const parsed = JSON.parse(raw) as Partial<JobProgressStored>
  const failedNodeErrors: Record<string, string> = {}
  if (parsed.failedNodeErrors && typeof parsed.failedNodeErrors === 'object' && !Array.isArray(parsed.failedNodeErrors)) {
    for (const [key, value] of Object.entries(parsed.failedNodeErrors as Record<string, unknown>)) {
      if (typeof value === 'string' && value.trim()) failedNodeErrors[key] = value
    }
  }
  return {
    after: typeof parsed.after === 'number' ? parsed.after : 0,
    completed: typeof parsed.completed === 'number' ? parsed.completed : 0,
    failed: typeof parsed.failed === 'number' ? parsed.failed : 0,
    skipped: typeof parsed.skipped === 'number' ? parsed.skipped : 0,
    areas: typeof parsed.areas === 'number' ? parsed.areas : 0,
    nodeTotal: typeof parsed.nodeTotal === 'number' ? parsed.nodeTotal : 0,
    currentNodeId: typeof parsed.currentNodeId === 'string' ? parsed.currentNodeId : null,
    lastFailureSummary: typeof parsed.lastFailureSummary === 'string' ? parsed.lastFailureSummary : '',
    failedNodeIds: Array.isArray(parsed.failedNodeIds)
      ? parsed.failedNodeIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : [],
    failedNodeErrors,
  }
}

export function serializeJobProgressStored(state: JobProgressStored): string {
  return JSON.stringify({
    after: state.after,
    completed: state.completed,
    failed: state.failed,
    skipped: state.skipped,
    areas: state.areas,
    nodeTotal: state.nodeTotal,
    currentNodeId: state.currentNodeId,
    lastFailureSummary: state.lastFailureSummary,
    failedNodeIds: state.failedNodeIds,
    failedNodeErrors: state.failedNodeErrors,
  })
}
