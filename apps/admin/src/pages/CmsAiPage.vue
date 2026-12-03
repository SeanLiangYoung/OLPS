<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { EventSourceParserStream } from 'eventsource-parser/stream'
import { api, getAccessToken } from '../api'
import { selectedSiteIdState, selectedDraftIdState } from '../workspaceSession'
import { contentLocale } from '../cms-state'
import { localeDisplayName } from '../locale-options'
import {
  contentSelectionOperations,
  filterSelectedGenerationNodes,
  generationJobLabel,
  generationLabels,
  generationNodesFromContents,
  slugFromPageTitle,
  structureOperations,
  type GenerationNode,
  type GenerationType,
} from '../cms-generation'
import CmsGenerationTree, {
  type GenerationTreeScoreSummary,
} from '../components/CmsGenerationTree.vue'
import CmsBasicInfoCompare, {
  type BasicInfoSnapshot,
} from '../components/CmsBasicInfoCompare.vue'
import {
  applyJobProgressEvent,
  countGenerationNodes,
  emptyJobProgress,
  failureTextFromPayload,
  findNodeTitle,
  jobProgressPercent,
  jobTerminalStatusText,
  mergeGenerationFailuresIntoScores,
  parseJobProgressStored,
  serializeJobProgressStored,
  type JobProgressCounts,
} from '../cms-job-progress'
import { blockSelectLabel } from '../cms-block-labels'

type Content = {
  ref: 'page' | 'collection' | 'group' | 'item'
  meta: Record<string, unknown>
  locale: {
    title: string
    blocks?: Array<{ id: string; type: string; props: Record<string, unknown>; children: unknown[] }>
  }
  collectionId?: string
}
type Job = {
  jobId: string
  type: string
  status: string
  result?: { nodes?: GenerationNode[]; nodeIds?: string[] }
  error?: unknown
}
type JobEvent = { eventId: number; type: string; payload: Record<string, unknown> }
type BasicInfoRevisions = { settings: string; plugins: string }
type ContentScoreItem = GenerationTreeScoreSummary & {
  contentId: string
  reportId?: string
}

type OperationFormSnapshot = {
  instruction: string
  selectedTarget: string
  selectedBlock: string
  title: string
  targetLocale: string
  scope: 'all' | 'outdated'
}

const operation = ref<GenerationType>('extract_basic_info')
const instruction = ref('')
const title = ref('')
const createPageNodeId = ref(crypto.randomUUID())
const targetLocale = ref('zh-CN')
const scope = ref<'all' | 'outdated'>('all')
const siteLocales = ref<Array<{ code: string }>>([])
const localesLoading = ref(false)
const contents = ref<Content[]>([])
const nodes = ref<GenerationNode[]>([])
const contentScores = ref<Record<string, GenerationTreeScoreSummary>>({})
const selectedTarget = ref('')
const selectedBlock = ref('')
/** 各「处理内容」独立表单，切换时互不影响 */
const formSnapshots = new Map<GenerationType, OperationFormSnapshot>()
const translateLocaleOptions = computed(() =>
  siteLocales.value.map((locale) => ({
    code: locale.code,
    label: localeDisplayName(locale.code),
  })),
)
/** 同一草稿的语言列表请求去重，切换到翻译操作时可复用进行中的请求 */
let localesLoadedForDraft = ''
let localesInFlight: Promise<void> | null = null
let localesInFlightDraft = ''
let localesInFlightGeneration = 0
const job = ref<Job | null>(null)
const error = ref('')
const message = ref('')
const connection = ref('')
const sending = ref(false)
const selectedNodeIds = ref<string[]>([])
const jobProgressState = ref<JobProgressCounts>(emptyJobProgress())
/** 关闭进度卡片后仍保留，供结构表红点；下次开始生成时清空 */
const stickyFailedNodeIds = ref<string[]>([])
const stickyFailedNodeErrors = ref<Record<string, string>>({})
const treeScores = computed(() => {
  const activeIds = jobProgressState.value.failedNodeIds
  const ids = activeIds.length ? activeIds : stickyFailedNodeIds.value
  const errors = activeIds.length
    ? jobProgressState.value.failedNodeErrors
    : stickyFailedNodeErrors.value
  return mergeGenerationFailuresIntoScores(contentScores.value, ids, errors)
})
const createPageSlug = computed(() => {
  const name = title.value.trim()
  if (!name) return ''
  return slugFromPageTitle(name, createPageNodeId.value)
})
const createPageLink = computed(() =>
  createPageSlug.value ? `/${createPageSlug.value}/` : '',
)
const createPageReady = computed(
  () => title.value.trim().length > 0 && instruction.value.trim().length > 0,
)
const basicBefore = ref<BasicInfoSnapshot | null>(null)
const basicAfter = ref<BasicInfoSnapshot | null>(null)
const basicRevisions = ref<BasicInfoRevisions | null>(null)
const applyingBasic = ref(false)
const savingStructure = ref(false)
const structureLoading = ref(false)
const jobDismissed = ref(false)
let controller: AbortController | undefined
let generation = 0
let scorePollTimer: ReturnType<typeof setTimeout> | undefined
const SCORE_POLL_MS = 2500

function structureStorageKey(draftId: string): string {
  return `olps_structure_${draftId}`
}

function persistStructure(draftId: string, value: GenerationNode[]): void {
  localStorage.setItem(structureStorageKey(draftId), JSON.stringify(value))
}

function restoreStructure(draftId: string): GenerationNode[] | null {
  const raw = localStorage.getItem(structureStorageKey(draftId))
  if (!raw) return null
  const parsed = JSON.parse(raw) as unknown
  if (!Array.isArray(parsed)) return null
  return parsed as GenerationNode[]
}

const extractingBasic = computed(() => operation.value === 'extract_basic_info')
const proposingStructure = computed(() => operation.value === 'propose_site_structure')
const generatingNodes = computed(() => operation.value === 'generate_nodes')
const scoringNodes = computed(() => operation.value === 'score_nodes')
const generatingSeo = computed(() => operation.value === 'generate_seo')
const creatingPage = computed(() => operation.value === 'generate_node')
const hideGenerationForm = computed(() => generatingNodes.value || scoringNodes.value)
const showInstruction = computed(
  () =>
    !extractingBasic.value &&
    !proposingStructure.value &&
    !generatingNodes.value &&
    !scoringNodes.value &&
    !creatingPage.value,
)
/** 只展示与当前处理内容一致的任务进度，避免切换操作后仍显示评分报告等旧进度 */
const showJobProgress = computed(
  () => !!job.value && !jobDismissed.value && job.value.type === operation.value,
)
const jobClosable = computed(
  () => !!job.value && ['completed', 'failed'].includes(job.value.status),
)
const showStructure = computed(() => structureOperations.has(operation.value))
/** 搜索引擎信息：勾选已有内容，交互与评分报告一致 */
const showContentSelection = computed(() => contentSelectionOperations.has(operation.value))
const seoNodes = computed(() => generationNodesFromContents(contents.value))
const progressTreeNodes = computed(() =>
  generatingSeo.value || job.value?.type === 'generate_seo' ? seoNodes.value : nodes.value,
)
/** 当前处理内容对应的任务仍在进行中（不含已完成/失败） */
const jobRunning = computed(
  () =>
    sending.value ||
    (!!job.value &&
      job.value.type === operation.value &&
      !jobDismissed.value &&
      !['completed', 'failed'].includes(job.value.status)),
)
/** 批量生成、评分报告或搜索引擎信息进行中：整页只保留进度条 */
const batchGenerationFocus = computed(
  () =>
    (generatingNodes.value || scoringNodes.value || generatingSeo.value) && jobRunning.value,
)
/** 创建新页面：开始后表单换成进度条，直到关闭进度 */
const createPageFocus = computed(
  () =>
    creatingPage.value &&
    (sending.value ||
      (!!job.value && job.value.type === 'generate_node' && !jobDismissed.value)),
)
const nodesGenerationFocus = computed(
  () => batchGenerationFocus.value || createPageFocus.value,
)
/** 表单在任务进行中隐藏；批量生成 / 创建新页面另有整页进度布局 */
const showOperationForm = computed(
  () => !hideGenerationForm.value && !jobRunning.value && !createPageFocus.value,
)
const active = computed(
  () =>
    sending.value ||
    applyingBasic.value ||
    savingStructure.value ||
    (!!job.value && !['completed', 'failed'].includes(job.value.status)),
)
const targetRequired = computed(() =>
  ['revise_node', 'rewrite_block', 'translate_node'].includes(operation.value),
)
const translating = computed(() => operation.value.startsWith('translate_'))
const requiredFieldsReady = computed(() => {
  if (creatingPage.value) return createPageReady.value
  if (targetRequired.value && !selectedTarget.value) return false
  if (operation.value === 'rewrite_block' && !selectedBlock.value) return false
  if (operation.value === 'generate_nodes' && !nodes.value.length) return false
  if (
    operation.value === 'score_nodes' &&
    (!nodes.value.length || selectedNodeIds.value.length === 0)
  ) {
    return false
  }
  if (generatingSeo.value && (!seoNodes.value.length || selectedNodeIds.value.length === 0)) {
    return false
  }
  return true
})
const startDisabled = computed(
  () =>
    !selectedDraftIdState.value ||
    (active.value && !sending.value) ||
    !requiredFieldsReady.value,
)

function id(content: Content): string {
  return String(content.meta[`${content.ref}Id`])
}
const target = computed(() =>
  contents.value.find((content) => `${content.ref}:${id(content)}` === selectedTarget.value),
)
const collections = computed(() =>
  contents.value
    .filter((item) => item.ref === 'collection')
    .map((item) => ({ id: id(item), title: item.locale.title })),
)
const blockOptions = computed(() =>
  (target.value?.locale.blocks ?? []).map((block, index) => ({
    id: block.id,
    label: blockSelectLabel(block, index),
  })),
)

function captureOperationForm(): OperationFormSnapshot {
  return {
    instruction: instruction.value,
    selectedTarget: selectedTarget.value,
    selectedBlock: selectedBlock.value,
    title: title.value,
    targetLocale: targetLocale.value,
    scope: scope.value,
  }
}

function syncTargetSelection(): void {
  if (!contents.value.some((item) => `${item.ref}:${id(item)}` === selectedTarget.value)) {
    selectedTarget.value = contents.value[0]
      ? `${contents.value[0].ref}:${id(contents.value[0])}`
      : ''
  }
  const blocks = target.value?.locale.blocks ?? []
  if (!blocks.some((block) => block.id === selectedBlock.value)) {
    selectedBlock.value = blocks[0]?.id ?? ''
  }
}

function pickTargetLocale(preferred?: string): string {
  const codes = siteLocales.value.map((locale) => locale.code)
  if (preferred && codes.includes(preferred)) return preferred
  if (codes.includes(targetLocale.value)) return targetLocale.value
  if (codes.includes('zh-CN')) return 'zh-CN'
  return codes[0] ?? 'zh-CN'
}

function syncTargetLocale(preferred?: string): void {
  targetLocale.value = pickTargetLocale(preferred)
}

function clearSiteLocales(): void {
  siteLocales.value = []
  localesLoadedForDraft = ''
  localesLoading.value = false
  localesInFlight = null
  localesInFlightDraft = ''
  localesInFlightGeneration = 0
}

async function ensureSiteLocales(current = generation): Promise<void> {
  const draftId = selectedDraftIdState.value
  if (!draftId) {
    clearSiteLocales()
    return
  }
  if (localesLoadedForDraft === draftId && siteLocales.value.length > 0) {
    syncTargetLocale()
    return
  }
  if (
    localesInFlight &&
    localesInFlightDraft === draftId &&
    localesInFlightGeneration === current
  ) {
    await localesInFlight
    return
  }
  localesLoading.value = true
  const request = (async () => {
    try {
      const result = await api<{ settings: { locales: Array<{ code: string }> } }>(
        'GET',
        `/api/drafts/${encodeURIComponent(draftId)}/settings`,
      )
      if (current !== generation) return
      siteLocales.value = result.settings.locales
      localesLoadedForDraft = draftId
      syncTargetLocale()
    } finally {
      if (localesInFlight === request) localesInFlight = null
      if (current === generation) localesLoading.value = false
    }
  })()
  localesInFlight = request
  localesInFlightDraft = draftId
  localesInFlightGeneration = current
  await request
}

function restoreOperationForm(snapshot: OperationFormSnapshot | undefined): void {
  instruction.value = snapshot?.instruction ?? ''
  selectedTarget.value = snapshot?.selectedTarget ?? ''
  selectedBlock.value = snapshot?.selectedBlock ?? ''
  title.value = snapshot?.title ?? ''
  syncTargetLocale(snapshot?.targetLocale)
  scope.value = snapshot?.scope ?? 'all'
  syncTargetSelection()
}

function businessError(value: unknown): string {
  if (typeof value === 'object' && value) {
    const record = value as Record<string, unknown>
    if (typeof record.error === 'string' && record.error.trim() && record.error !== 'VALIDATION_FAILED') {
      return record.error
    }
    if (record.details && typeof record.details === 'object' && record.details) {
      const details = record.details as Record<string, unknown>
      if (typeof details.error === 'string' && details.error.trim()) return details.error
    }
    if (typeof record.error === 'string' && record.error.trim()) return record.error
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as { error?: unknown; details?: { error?: unknown } }
      if (typeof parsed.details?.error === 'string' && parsed.details.error.trim()) {
        return parsed.details.error
      }
      if (parsed.error) return String(parsed.error)
    } catch (cause) {
      if (!(cause instanceof SyntaxError)) throw cause
    }
    return value
  }
  return '生成没有完成，请查看网站与模型设置。'
}

function clearBasicResult(): void {
  basicBefore.value = null
  basicAfter.value = null
  basicRevisions.value = null
}

function stopScorePolling(): void {
  if (scorePollTimer !== undefined) {
    clearTimeout(scorePollTimer)
    scorePollTimer = undefined
  }
}

function scheduleScorePolling(draftId: string, locale: string, current: number): void {
  stopScorePolling()
  const hasPending = Object.values(contentScores.value).some(
    (item) => item.status === 'queued' || item.status === 'running',
  )
  if (!hasPending) return
  scorePollTimer = setTimeout(() => {
    void loadContentScores(draftId, locale, current)
  }, SCORE_POLL_MS)
}

async function loadContentScores(
  draftId: string,
  locale: string,
  current: number = generation,
): Promise<void> {
  if (current !== generation) return
  const result = await api<{ items: ContentScoreItem[] }>(
    'GET',
    `/api/drafts/${encodeURIComponent(draftId)}/content-scores?locale=${encodeURIComponent(locale)}`,
  )
  if (current !== generation) return
  const next: Record<string, GenerationTreeScoreSummary> = {}
  for (const item of result.items) {
    next[item.contentId] = {
      urgency: item.urgency,
      status: item.status,
      score: item.score,
      error: item.error ?? null,
    }
  }
  contentScores.value = next
  scheduleScorePolling(draftId, locale, current)
}

async function load() {
  const current = ++generation
  controller?.abort()
  stopScorePolling()
  error.value = ''
  message.value = ''
  job.value = null
  jobProgressState.value = emptyJobProgress()
  connection.value = ''
  if (!selectedSiteIdState.value || !selectedDraftIdState.value) {
    contents.value = []
    contentScores.value = {}
    clearSiteLocales()
    clearBasicResult()
    structureLoading.value = false
    return
  }
  if (localesLoadedForDraft !== selectedDraftIdState.value) {
    siteLocales.value = []
    localesLoadedForDraft = ''
  }
  structureLoading.value = true
  try {
    const draftId = selectedDraftIdState.value
    const base = `/api/drafts/${encodeURIComponent(draftId)}`
    const locale = encodeURIComponent(contentLocale.value)
    // 语言列表与内容并行请求；settings 返回后立即写入下拉选项，不等待内容树
    await Promise.all([
      ensureSiteLocales(current),
      (async () => {
        const [pages, lists] = await Promise.all([
          api<{ pages: Content[] }>('GET', `${base}/pages?locale=${locale}&limit=100`),
          api<{ collections: Content[] }>('GET', `${base}/collections?locale=${locale}&limit=100`),
        ])
        const extra = await Promise.all(
          lists.collections.flatMap((collection) =>
            ['groups', 'items'].map(async (plural) => {
              const collectionId = id(collection)
              const result = await api<Record<string, Content[]>>(
                'GET',
                `${base}/collections/${collectionId}/${plural}?locale=${locale}&limit=100`,
              )
              return (result[plural] ?? []).map((entry) => ({
                ...entry,
                collectionId: entry.collectionId ?? collectionId,
              }))
            }),
          ),
        )
        if (current !== generation) return
        contents.value = [...pages.pages, ...lists.collections, ...extra.flat()]
        syncTargetSelection()
        const pending = localStorage.getItem(`olps_generation_${draftId}`)
        if (pending) {
          const pendingJob = (await api<{ job: Job }>('GET', `/api/jobs/${pending}`)).job
          if (['completed', 'failed'].includes(pendingJob.status)) {
            // 终态任务只在当前页会话内展示，再次进入页面时不再带回失败/完成态
            localStorage.removeItem(`olps_generation_${draftId}`)
            localStorage.removeItem(`olps_generation_progress_${pending}`)
            if (pendingJob.status === 'completed' && pendingJob.result?.nodes && !nodes.value.length) {
              nodes.value = pendingJob.result.nodes
              selectedNodeIds.value = []
              persistStructure(draftId, nodes.value)
            }
          } else {
            jobDismissed.value = false
            job.value = pendingJob
            if (pendingJob.type in generationLabels) {
              operation.value = pendingJob.type as GenerationType
            }
            void monitor(pending, current)
          }
        }
        if (!nodes.value.length) {
          const saved = restoreStructure(draftId)
          if (saved?.length) nodes.value = saved
        }
        await loadContentScores(draftId, contentLocale.value, current)
      })(),
    ])
  } catch (cause) {
    if (current === generation) error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (current === generation) structureLoading.value = false
  }
}

watch(
  [selectedSiteIdState, selectedDraftIdState, contentLocale],
  () => {
    nodes.value = []
    selectedNodeIds.value = []
    contentScores.value = {}
    formSnapshots.clear()
    clearBasicResult()
    void load()
  },
  { immediate: true },
)
watch(selectedTarget, () => {
  const blocks = target.value?.locale.blocks ?? []
  if (!blocks.some((block) => block.id === selectedBlock.value)) {
    selectedBlock.value = blocks[0]?.id ?? ''
  }
})
watch(operation, (next, prev) => {
  formSnapshots.set(prev, captureOperationForm())
  restoreOperationForm(formSnapshots.get(next))
  selectedNodeIds.value = []
  error.value = ''
  message.value = ''
  if (extractingBasic.value) {
    job.value = null
    connection.value = ''
  } else {
    clearBasicResult()
  }
  if (creatingPage.value) {
    createPageNodeId.value = crypto.randomUUID()
  }
  if (String(next).startsWith('translate_')) {
    void ensureSiteLocales().catch((cause) => {
      error.value = cause instanceof Error ? cause.message : String(cause)
    })
  }
})
onUnmounted(() => {
  generation++
  controller?.abort()
  stopScorePolling()
})

function persistJobProgress(jobId: string, after: number, counts: JobProgressCounts): void {
  localStorage.setItem(
    `olps_generation_progress_${jobId}`,
    serializeJobProgressStored({ ...counts, after }),
  )
}

async function monitor(jobId: string, current: number) {
  controller?.abort()
  const abort = new AbortController()
  controller = abort
  const saved = parseJobProgressStored(localStorage.getItem(`olps_generation_progress_${jobId}`))
  if (saved.nodeTotal <= 0) {
    if (
      (job.value?.type === 'generate_nodes' || job.value?.type === 'score_nodes') &&
      nodes.value.length
    ) {
      saved.nodeTotal = countGenerationNodes(nodes.value)
    } else if (job.value?.type === 'generate_seo' && seoNodes.value.length) {
      saved.nodeTotal = countGenerationNodes(seoNodes.value)
    }
  }
  let after = saved.after
  jobProgressState.value = {
    completed: saved.completed,
    failed: saved.failed,
    skipped: saved.skipped,
    areas: saved.areas,
    nodeTotal: saved.nodeTotal,
    currentNodeId: saved.currentNodeId,
    lastFailureSummary: saved.lastFailureSummary,
    failedNodeIds: saved.failedNodeIds,
    failedNodeErrors: { ...saved.failedNodeErrors },
  }
  if (saved.failedNodeIds.length) {
    stickyFailedNodeIds.value = [...saved.failedNodeIds]
    stickyFailedNodeErrors.value = { ...saved.failedNodeErrors }
  }
  while (!abort.signal.aborted && current === generation) {
    try {
      const response = await fetch(`/api/jobs/${jobId}/events`, {
        headers: {
          Authorization: `Bearer ${getAccessToken()}`,
          'Last-Event-ID': String(after),
        },
        signal: abort.signal,
      })
      if (!response.ok) {
        const text = await response.text()
        let message = `HTTP ${response.status}`
        if (text) {
          try {
            const data = JSON.parse(text) as { error?: string }
            message = data.error || text.slice(0, 200)
          } catch (cause) {
            if (!(cause instanceof SyntaxError)) throw cause
            message = text.slice(0, 200)
          }
        }
        throw new Error(message)
      }
      if (!response.body) throw new Error('生成进度连接没有返回内容')
      connection.value = '正在接收生成进度'
      const reader = response.body
        .pipeThrough(new TextDecoderStream())
        .pipeThrough(new EventSourceParserStream())
        .getReader()
      try {
        while (true) {
          const item = await reader.read()
          if (item.done) break
          const event = JSON.parse(item.value.data) as JobEvent
          if (event.eventId <= after) continue
          after = event.eventId
          jobProgressState.value = applyJobProgressEvent(jobProgressState.value, event, {
            failureText: (payload) => failureTextFromPayload(payload, businessError),
          })
          stickyFailedNodeIds.value = [...jobProgressState.value.failedNodeIds]
          stickyFailedNodeErrors.value = { ...jobProgressState.value.failedNodeErrors }
          if (event.type === 'job_failed') {
            error.value = businessError(event.payload)
          }
          if (
            job.value?.type === 'score_nodes' &&
            selectedDraftIdState.value &&
            (event.type === 'node_completed' || event.type === 'node_failed' || event.type === 'node_started')
          ) {
            void loadContentScores(selectedDraftIdState.value, contentLocale.value, current)
          }
          persistJobProgress(jobId, after, jobProgressState.value)
        }
      } finally {
        reader.releaseLock()
      }
    } catch (cause) {
      if (abort.signal.aborted || current !== generation) return
      connection.value =
        cause instanceof Error ? `进度连接中断：${cause.message}` : '进度连接中断'
    }
    if (current !== generation || abort.signal.aborted) return
    try {
      job.value = (await api<{ job: Job }>('GET', `/api/jobs/${jobId}`)).job
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
      return
    }
    if (['completed', 'failed'].includes(job.value.status)) {
      connection.value = ''
      if (job.value.result?.nodes) {
        nodes.value = job.value.result.nodes
        selectedNodeIds.value = []
        if (selectedDraftIdState.value) persistStructure(selectedDraftIdState.value, nodes.value)
      }
      if (job.value.status === 'failed') {
        const partial =
          jobProgressState.value.completed > 0 || jobProgressState.value.skipped > 0
        if (!partial) {
          error.value = businessError(job.value.result ?? job.value.error)
        } else if (!jobProgressState.value.lastFailureSummary) {
          jobProgressState.value = {
            ...jobProgressState.value,
            lastFailureSummary: failureTextFromPayload(
              job.value.result && typeof job.value.result === 'object'
                ? (job.value.result as Record<string, unknown>)
                : job.value.error && typeof job.value.error === 'object'
                  ? (job.value.error as Record<string, unknown>)
                  : { error: job.value.error },
              businessError,
            ),
          }
          persistJobProgress(jobId, after, jobProgressState.value)
        }
      }
      if (job.value.status === 'completed') {
        const progress = { ...jobProgressState.value }
        const finished = job.value
        await load()
        job.value = finished
        jobDismissed.value = false
        jobProgressState.value = progress
      } else if (job.value.type === 'score_nodes' && selectedDraftIdState.value) {
        await loadContentScores(selectedDraftIdState.value, contentLocale.value, current)
      }
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
}

function newNode(nodeId = crypto.randomUUID()): GenerationNode {
  return {
    nodeId,
    ref: 'page',
    title: title.value.trim() || '新页面',
    requirements: instruction.value.trim(),
    children: [],
  }
}

function resetCreatePageForm(): void {
  title.value = ''
  instruction.value = ''
  createPageNodeId.value = crypto.randomUUID()
}

async function startExtractBasicInfo(): Promise<void> {
  if (active.value || !selectedDraftIdState.value) return
  sending.value = true
  error.value = ''
  message.value = ''
  clearBasicResult()
  try {
    const result = await api<{
      before: BasicInfoSnapshot
      after: BasicInfoSnapshot
      revisions: BasicInfoRevisions
    }>('POST', `/api/drafts/${encodeURIComponent(selectedDraftIdState.value)}/extract-basic-info`, {
      locale: contentLocale.value,
    })
    basicBefore.value = result.before
    basicAfter.value = result.after
    basicRevisions.value = result.revisions
    message.value = '已根据知识库生成建议，请核对后应用改动。'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    sending.value = false
  }
}

async function applyExtractBasicInfo(): Promise<void> {
  if (
    active.value ||
    !selectedDraftIdState.value ||
    !basicAfter.value ||
    !basicRevisions.value
  ) {
    return
  }
  applyingBasic.value = true
  error.value = ''
  message.value = ''
  try {
    const result = await api<{ revisions: BasicInfoRevisions }>(
      'POST',
      `/api/drafts/${encodeURIComponent(selectedDraftIdState.value)}/apply-basic-info`,
      {
        locale: contentLocale.value,
        after: basicAfter.value,
        revisions: basicRevisions.value,
      },
    )
    basicBefore.value = JSON.parse(JSON.stringify(basicAfter.value)) as BasicInfoSnapshot
    basicRevisions.value = result.revisions
    message.value = '基本信息已保存到当前草稿。'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    applyingBasic.value = false
  }
}

async function start() {
  if (extractingBasic.value) {
    await startExtractBasicInfo()
    return
  }
  if (active.value || !selectedDraftIdState.value || !requiredFieldsReady.value) return
  if (scoringNodes.value && selectedNodeIds.value.length === 0) return
  if (generatingSeo.value && selectedNodeIds.value.length === 0) return
  const selectionSource =
    generatingSeo.value
      ? seoNodes.value
      : operation.value === 'generate_nodes' || operation.value === 'score_nodes'
        ? nodes.value
        : []
  const selectedNodes =
    selectionSource.length > 0
      ? filterSelectedGenerationNodes(selectionSource, new Set(selectedNodeIds.value))
      : []
  if ((scoringNodes.value || generatingSeo.value) && selectedNodes.length === 0) return
  sending.value = true
  error.value = ''
  message.value = ''

  const requestNodeTotal =
    operation.value === 'generate_nodes' ||
    operation.value === 'score_nodes' ||
    operation.value === 'generate_seo'
      ? countGenerationNodes(selectedNodes)
      : 0
  jobProgressState.value = emptyJobProgress(requestNodeTotal)
  if (generatingNodes.value || scoringNodes.value || generatingSeo.value) {
    stickyFailedNodeIds.value = []
    stickyFailedNodeErrors.value = {}
  }
  try {
    const request: Record<string, unknown> = {
      draftId: selectedDraftIdState.value,
      locale: contentLocale.value,
      instruction:
        proposingStructure.value || generatingNodes.value || scoringNodes.value
          ? ''
          : instruction.value.trim(),
    }
    jobDismissed.value = false
    if (targetRequired.value && target.value) {
      request.target = { ref: target.value.ref, id: id(target.value) }
    }
    if (operation.value === 'rewrite_block') request.blockId = selectedBlock.value
    if (translating.value) {
      request.targetLocale = targetLocale.value
      request.scope = scope.value
    }
    if (creatingPage.value) request.node = newNode(createPageNodeId.value)
    if (
      operation.value === 'generate_nodes' ||
      operation.value === 'score_nodes' ||
      operation.value === 'generate_seo'
    ) {
      request.nodes = selectedNodes
    }
    const result = await api<{ job: Job }>(
      'POST',
      `/api/jobs/${operation.value}`,
      request,
      { headers: { 'Idempotency-Key': crypto.randomUUID() } },
    )
    job.value = result.job
    localStorage.setItem(`olps_generation_${selectedDraftIdState.value}`, result.job.jobId)
    persistJobProgress(result.job.jobId, 0, jobProgressState.value)
    void monitor(result.job.jobId, generation)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    sending.value = false
  }
}

const jobStatusText = computed(() => {
  if (!job.value) return ''
  return jobTerminalStatusText({
    status: job.value.status,
    completed: jobProgressState.value.completed,
    failed: jobProgressState.value.failed,
    skipped: jobProgressState.value.skipped,
  })
})
const jobProgress = computed(() => {
  if (!job.value) return 0
  if (jobProgressState.value.nodeTotal > 0) {
    return jobProgressPercent(jobProgressState.value, { status: job.value.status })
  }
  if (job.value.status === 'completed' || job.value.status === 'failed') return 100
  if (jobProgressState.value.areas > 0) return Math.min(90, jobProgressState.value.areas * 10)
  return 30
})
const currentNodeLabel = computed(() => {
  const nodeId = jobProgressState.value.currentNodeId
  if (!nodeId) return ''
  return findNodeTitle(progressTreeNodes.value, nodeId)
})
const showNodeProgressDetails = computed(
  () =>
    jobProgressState.value.nodeTotal > 0 ||
    jobProgressState.value.completed > 0 ||
    jobProgressState.value.failed > 0 ||
    jobProgressState.value.skipped > 0 ||
    !!jobProgressState.value.currentNodeId,
)

function dismissJob(): void {
  if (!job.value || !jobClosable.value) return
  const finishedCreatePage =
    job.value.type === 'generate_node' && job.value.status === 'completed'
  if (selectedDraftIdState.value) {
    localStorage.removeItem(`olps_generation_${selectedDraftIdState.value}`)
    localStorage.removeItem(`olps_generation_progress_${job.value.jobId}`)
  }
  job.value = null
  jobDismissed.value = true
  connection.value = ''
  jobProgressState.value = emptyJobProgress()
  if (finishedCreatePage) resetCreatePageForm()
}

function onStructureSelectionChange(nodeIds: string[]): void {
  selectedNodeIds.value = nodeIds
}

async function startGenerateSelected(): Promise<void> {
  if (
    active.value ||
    !selectedDraftIdState.value ||
    !nodes.value.length ||
    !selectedNodeIds.value.length
  ) {
    return
  }
  operation.value = 'generate_nodes'
  await start()
}

async function saveStructure(): Promise<void> {
  if (active.value || !selectedDraftIdState.value || !nodes.value.length) return
  savingStructure.value = true
  error.value = ''
  message.value = ''
  try {
    const result = await api<{ created: string[]; skipped: string[] }>(
      'POST',
      `/api/drafts/${encodeURIComponent(selectedDraftIdState.value)}/save-structure`,
      { locale: contentLocale.value, nodes: nodes.value },
    )
    persistStructure(selectedDraftIdState.value, nodes.value)
    const created = result.created.length
    const skipped = result.skipped.length
    const summary =
      created > 0
        ? `已保存 ${created} 项待生成内容${skipped ? `，另有 ${skipped} 项已存在并跳过` : ''}。`
        : `结构已确认，${skipped} 项内容均已存在。`
    await load()
    message.value = summary
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    savingStructure.value = false
  }
}

const pageLayoutClass = computed(() =>
  extractingBasic.value ||
  showStructure.value ||
  showContentSelection.value ||
  nodesGenerationFocus.value
    ? 'page-layout'
    : undefined,
)
const structureActionDisabled = computed(
  () =>
    structureLoading.value ||
    !selectedDraftIdState.value ||
    !nodes.value.length ||
    (active.value && !(sending.value && operation.value === 'generate_nodes') && !savingStructure.value),
)
const generateSelectedDisabled = computed(
  () => structureActionDisabled.value || selectedNodeIds.value.length === 0,
)
const saveStructureDisabled = computed(
  () =>
    structureLoading.value ||
    !selectedDraftIdState.value ||
    !nodes.value.length ||
    (active.value && !savingStructure.value),
)
</script>
<template>
  <div :class="pageLayoutClass">
  <el-alert
    v-if="!selectedDraftIdState"
    title="请先选择网站的编辑版本。"
    type="warning"
    show-icon
    :closable="false"
    class="page-alert"
  />
  <el-alert v-if="error" :title="error" type="error" show-icon :closable="false" class="page-alert" />
  <el-alert v-if="message" :title="message" type="success" show-icon :closable="false" class="page-alert" />

  <el-card class="panel-card operation-card" shadow="never">
    <div class="operation-row">
      <el-form class="operation-form" label-position="top" @submit.prevent>
        <fieldset :disabled="active" class="ai-fieldset">
          <el-form-item label="处理内容">
            <el-select v-model="operation" style="width: 100%">
              <el-option v-for="(label, key) in generationLabels" :key="key" :label="label" :value="key" />
            </el-select>
          </el-form-item>
        </fieldset>
      </el-form>
      <el-button
        class="operation-start"
        type="primary"
        :loading="sending || nodesGenerationFocus || jobRunning"
        :disabled="startDisabled || nodesGenerationFocus || jobRunning"
        @click="start"
      >{{
        extractingBasic
          ? sending
            ? '正在提取…'
            : '开始提取'
          : sending || nodesGenerationFocus || jobRunning
            ? '正在处理…'
            : '开始处理'
      }}</el-button>
    </div>
  </el-card>

  <el-card v-if="extractingBasic" class="panel-card extract-panel" shadow="never">
    <div class="extract-body">
      <div v-if="basicBefore && basicAfter" class="extract-scroll">
        <CmsBasicInfoCompare
          :draft-id="selectedDraftIdState"
          :before="basicBefore"
          v-model:after="basicAfter"
          :disabled="active"
        />
      </div>
      <p v-else class="muted extract-empty">完成后将显示改动前与改动后的对比，右侧可手工修改或上传图片。</p>
      <div v-if="basicBefore && basicAfter" class="basic-actions">
        <el-button type="primary" :loading="applyingBasic" :disabled="active && !applyingBasic" @click="applyExtractBasicInfo">
          应用改动
        </el-button>
        <el-button :disabled="active" @click="clearBasicResult">放弃</el-button>
      </div>
    </div>
  </el-card>

  <el-card v-else-if="nodesGenerationFocus" class="panel-card" shadow="never">
    <section aria-label="内容生成进度" class="job-progress job-progress-solo">
      <div class="job-progress-header">
        <h2>{{ generationJobLabel(operation) }}</h2>
        <el-button
          v-if="jobClosable"
          class="job-close"
          text
          aria-label="关闭进度"
          @click="dismissJob"
        >×</el-button>
      </div>
      <p role="status">{{
        job
          ? jobStatusText
          : scoringNodes
            ? '正在生成评分报告…'
            : generatingSeo
              ? '正在生成搜索引擎信息…'
              : creatingPage
                ? '正在创建新页面…'
                : '正在生成内容…'
      }}</p>
      <el-progress
        :percentage="job ? jobProgress : 5"
        :status="job?.status === 'failed' ? 'exception' : job?.status === 'completed' ? 'success' : undefined"
      />
      <p v-if="connection">{{ connection }}</p>
      <p v-if="currentNodeLabel">当前节点：{{ currentNodeLabel }}</p>
      <p v-if="showNodeProgressDetails">
        成功 {{ jobProgressState.completed }} / 失败 {{ jobProgressState.failed }} / 跳过 {{ jobProgressState.skipped }}
        <template v-if="jobProgressState.nodeTotal">（共 {{ jobProgressState.nodeTotal }} 个节点）</template>
      </p>
      <p v-if="jobProgressState.areas">已完成 {{ jobProgressState.areas }} 个内容区域。</p>
      <p v-if="jobProgressState.lastFailureSummary">最近失败：{{ jobProgressState.lastFailureSummary }}</p>
      <p v-if="job?.status === 'completed' && job.result?.nodeIds?.length">
        已处理 {{ job.result.nodeIds.length }} 项内容。
      </p>
    </section>
  </el-card>

  <template v-else>
    <el-card
      v-if="showOperationForm || showJobProgress"
      class="panel-card form-card"
      shadow="never"
    >
      <el-form v-if="showOperationForm" label-position="top" @submit.prevent="start">
        <fieldset :disabled="active" class="ai-fieldset">
          <el-form-item v-if="targetRequired" label="选择已有内容" required>
            <el-select v-model="selectedTarget" style="width: 100%">
              <el-option
                v-for="content in contents"
                :key="`${content.ref}:${id(content)}`"
                :label="content.locale.title"
                :value="`${content.ref}:${id(content)}`"
              />
            </el-select>
          </el-form-item>
          <el-form-item v-if="operation === 'rewrite_block'" label="选择内容区域" required>
            <el-select v-model="selectedBlock" style="width: 100%">
              <el-option
                v-for="block in blockOptions"
                :key="block.id"
                :label="block.label"
                :value="block.id"
              />
            </el-select>
          </el-form-item>
          <template v-if="creatingPage">
            <el-form-item label="新页面名称" required>
              <el-input v-model="title" placeholder="例如：产品介绍" />
            </el-form-item>
            <el-form-item label="页面链接">
              <el-input
                :model-value="createPageLink"
                readonly
                placeholder="填写名称后自动生成"
              />
            </el-form-item>
            <el-form-item label="需要展示的内容" required>
              <el-input
                v-model="instruction"
                type="textarea"
                :rows="5"
                placeholder="说明这个页面需要展示什么内容、面向哪些读者"
              />
            </el-form-item>
          </template>
          <el-form-item v-else-if="showInstruction" label="你的要求">
            <el-input
              v-model="instruction"
              type="textarea"
              :rows="5"
              placeholder="说明网站内容、读者和需要调整的地方"
            />
          </el-form-item>
          <template v-if="translating">
            <el-form-item label="翻译为">
              <el-select
                v-model="targetLocale"
                :loading="localesLoading"
                :disabled="localesLoading && translateLocaleOptions.length === 0"
                style="width: 100%"
              >
                <el-option
                  v-for="locale in translateLocaleOptions"
                  :key="locale.code"
                  :label="locale.label"
                  :value="locale.code"
                />
              </el-select>
            </el-form-item>
            <el-form-item v-if="operation === 'translate_site'" label="翻译范围">
              <el-select v-model="scope" style="width: 100%">
                <el-option label="全部内容" value="all" />
                <el-option label="只翻译需要更新的内容" value="outdated" />
              </el-select>
            </el-form-item>
          </template>
        </fieldset>
      </el-form>
      <section
        v-if="showJobProgress && job"
        aria-label="内容生成进度"
        class="job-progress"
        :class="{ 'job-progress-solo': !showOperationForm }"
      >
        <div class="job-progress-header">
          <h2>{{ generationJobLabel(job.type) }}</h2>
          <el-button
            v-if="jobClosable"
            class="job-close"
            text
            aria-label="关闭进度"
            @click="dismissJob"
          >×</el-button>
        </div>
        <p role="status">{{ jobStatusText }}</p>
        <el-progress
          :percentage="jobProgress"
          :status="job.status === 'failed' ? 'exception' : job.status === 'completed' ? 'success' : undefined"
        />
        <p v-if="connection">{{ connection }}</p>
        <p v-if="currentNodeLabel">当前节点：{{ currentNodeLabel }}</p>
        <p v-if="showNodeProgressDetails">
          成功 {{ jobProgressState.completed }} / 失败 {{ jobProgressState.failed }} / 跳过 {{ jobProgressState.skipped }}
          <template v-if="jobProgressState.nodeTotal">（共 {{ jobProgressState.nodeTotal }} 个节点）</template>
        </p>
        <p v-if="jobProgressState.areas">已完成 {{ jobProgressState.areas }} 个内容区域。</p>
        <p v-if="jobProgressState.lastFailureSummary">最近失败：{{ jobProgressState.lastFailureSummary }}</p>
        <p v-if="job.status === 'completed' && job.result?.nodeIds?.length">
          已处理 {{ job.result.nodeIds.length }} 项内容。
        </p>
      </section>
    </el-card>

    <el-card v-if="showStructure" class="panel-card structure-panel" shadow="never">
      <div class="structure-header">
        <h2>网站内容结构</h2>
        <div v-if="!scoringNodes" class="structure-actions">
          <el-button :disabled="active || structureLoading" @click="nodes.push(newNode())">添加内容</el-button>
          <el-button
            :loading="savingStructure"
            :disabled="saveStructureDisabled"
            @click="saveStructure"
          >保存</el-button>
          <el-button
            type="primary"
            :loading="sending && operation === 'generate_nodes'"
            :disabled="generateSelectedDisabled"
            @click="startGenerateSelected"
          >生成所选内容</el-button>
        </div>
      </div>
      <div class="structure-table-wrap">
        <CmsGenerationTree
          :nodes="nodes"
          :loading="structureLoading"
          :disabled="active || structureLoading"
          :readonly="scoringNodes"
          :scores="treeScores"
          :collections="[
            ...collections,
            ...nodes
              .filter((node) => node.ref === 'collection')
              .map((node) => ({ id: node.nodeId, title: node.title })),
          ]"
          @selection-change="onStructureSelectionChange"
        />
      </div>
    </el-card>

    <el-card v-else-if="showContentSelection" class="panel-card structure-panel" shadow="never">
      <div class="structure-header">
        <h2>选择要更新的内容</h2>
      </div>
      <div class="structure-table-wrap">
        <CmsGenerationTree
          :nodes="seoNodes"
          :loading="structureLoading"
          :disabled="active || structureLoading"
          readonly
          empty-text="当前草稿还没有可更新搜索引擎信息的内容。"
          :collections="collections"
          @selection-change="onStructureSelectionChange"
        />
      </div>
    </el-card>
  </template>
  </div>
</template>
<style scoped>
.page-layout {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 158px);
  min-height: 0;
  overflow: hidden;
}
.panel-card { margin-bottom: 22px; }
.page-layout .operation-card,
.page-layout .form-card {
  flex: 0 0 auto;
  margin-bottom: 12px;
}
.page-layout .form-card {
  max-height: 36vh;
  overflow: auto;
}
.page-alert { margin-bottom: 12px; }
.page-layout .page-alert {
  flex: 0 0 auto;
}
.ai-fieldset { border: 0; margin: 0; padding: 0; }
.operation-row {
  display: flex;
  align-items: flex-end;
  gap: 12px;
}
.operation-form {
  flex: 1 1 auto;
  min-width: 0;
}
.operation-form :deep(.el-form-item) {
  margin-bottom: 0;
}
.operation-start {
  flex: 0 0 auto;
  margin-bottom: 2px;
}
.extract-panel,
.structure-panel {
  flex: 1 1 auto;
  min-height: 0;
  margin-bottom: 0;
  display: flex;
  flex-direction: column;
}
.extract-panel :deep(.el-card__body),
.structure-panel :deep(.el-card__body) {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding-bottom: 16px;
  overflow: hidden;
}
.structure-table-wrap {
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}
.structure-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.extract-body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.extract-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding-right: 4px;
}
.extract-empty {
  margin: 0;
  flex: 1 1 auto;
  min-height: 80px;
}
.job-progress { margin-top: 24px; }
.job-progress-solo { margin-top: 0; }
.job-progress-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.job-progress-header h2 {
  margin: 0;
}
.job-close {
  flex: 0 0 auto;
  font-size: 20px;
  line-height: 1;
  padding: 0 4px;
}
.structure-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}
.structure-header h2 {
  margin: 0;
}
.basic-actions {
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: flex-end;
}
.muted { color: var(--el-text-color-secondary); }
</style>
