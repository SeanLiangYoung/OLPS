<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { Loading } from '@element-plus/icons-vue'
import { api, ApiError } from '../api'
import {
  breakdownDimensions,
  formatPageScore,
  scoreBadgeType,
  summaryHeadline,
  summaryTopIssues,
  urgencyDotColor,
  urgencyLabel,
  type PageScoreReport,
} from '../page-score-display'

const props = defineProps<{
  modelValue: boolean
  draftId: string
  /** 内容节点 ref，例如 page / collection / group / item */
  contentRef: string
  contentId: string
  locale: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const report = ref<PageScoreReport | null>(null)
const loading = ref(false)
const error = ref('')
const missing = ref(false)
let requestGeneration = 0
let pollTimer: ReturnType<typeof setTimeout> | null = null

const POLL_MS = 2500

function clearPoll(): void {
  if (pollTimer != null) {
    clearTimeout(pollTimer)
    pollTimer = null
  }
}

function schedulePoll(): void {
  clearPoll()
  pollTimer = setTimeout(() => {
    void loadReport({ quiet: true })
  }, POLL_MS)
}

async function loadReport(options: { quiet?: boolean } = {}): Promise<void> {
  if (!props.modelValue || !props.draftId || !props.contentRef || !props.contentId || !props.locale) return
  const version = ++requestGeneration
  if (!options.quiet) {
    loading.value = true
    error.value = ''
    missing.value = false
  }
  try {
    const result = await api<PageScoreReport>(
      'GET',
      `/api/drafts/${props.draftId}/content/${encodeURIComponent(props.contentRef)}/${encodeURIComponent(props.contentId)}/score-report?locale=${encodeURIComponent(props.locale)}`,
    )
    if (version !== requestGeneration) return
    report.value = result
    missing.value = false
    error.value = ''
    if (result.status === 'queued' || result.status === 'running') schedulePoll()
    else clearPoll()
  } catch (reason) {
    if (version !== requestGeneration) return
    clearPoll()
    if (reason instanceof ApiError && reason.status === 404) {
      report.value = null
      missing.value = true
      error.value = ''
      return
    }
    error.value = reason instanceof Error ? reason.message : String(reason)
  } finally {
    if (version === requestGeneration && !options.quiet) loading.value = false
  }
}

watch(
  () => [props.modelValue, props.draftId, props.contentRef, props.contentId, props.locale] as const,
  ([open]) => {
    clearPoll()
    requestGeneration++
    if (!open) {
      report.value = null
      error.value = ''
      missing.value = false
      loading.value = false
      return
    }
    void loadReport()
  },
  { immediate: true },
)

onUnmounted(() => {
  clearPoll()
  requestGeneration++
})

const dimensions = computed(() => breakdownDimensions(report.value?.breakdown))
const headline = computed(() => summaryHeadline(report.value?.summary))
const topIssues = computed(() => summaryTopIssues(report.value?.summary))
const advice = computed(() => {
  const list = report.value?.breakdown?.advice
  return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string' && item.trim().length > 0) : []
})
const improvements = computed(() => {
  const list = report.value?.breakdown?.improvements
  return Array.isArray(list) ? list : []
})
const inFlight = computed(() => report.value?.status === 'queued' || report.value?.status === 'running')
</script>

<template>
  <el-drawer
    v-model="visible"
    title="页面评分报告"
    size="480px"
    destroy-on-close
    data-testid="page-score-report-drawer"
  >
    <div v-loading="loading" class="score-drawer-body">
      <el-alert v-if="error" :title="error" type="error" show-icon :closable="false" class="drawer-alert" />
      <p v-else-if="missing" class="muted">当前内容尚评分报告。</p>
      <template v-else-if="report">
        <div v-if="inFlight" class="in-flight">
          <el-icon class="is-loading" :size="18"><Loading /></el-icon>
          <span>{{ report.status === 'queued' ? '评分已排队，等待执行…' : '评分进行中…' }}</span>
        </div>

        <template v-else-if="report.status === 'failed'">
          <el-alert
            :title="report.error || '评分失败，未返回错误详情。'"
            type="error"
            show-icon
            :closable="false"
          />
        </template>

        <template v-else-if="report.status === 'completed'">
          <div class="score-hero">
            <span
              class="urgency-dot"
              :style="{ backgroundColor: urgencyDotColor(report.urgency) }"
              :title="`紧急度：${urgencyLabel(report.urgency)}`"
            />
            <el-tag :type="scoreBadgeType(report.score)" size="large">
              {{ formatPageScore(report.score) }}
            </el-tag>
            <span class="grade">等级 {{ report.grade || '—' }}</span>
            <el-tag size="small" type="info">紧急度 {{ urgencyLabel(report.urgency) }}</el-tag>
          </div>

          <section v-if="headline" class="block">
            <h3>摘要</h3>
            <p>{{ headline }}</p>
          </section>

          <section v-if="topIssues.length" class="block">
            <h3>主要问题</h3>
            <ul>
              <li v-for="issue in topIssues" :key="issue">{{ issue }}</li>
            </ul>
          </section>

          <section v-if="dimensions.length" class="block">
            <h3>分项得分</h3>
            <el-table :data="dimensions" size="small" style="width: 100%">
              <el-table-column prop="label" label="维度" min-width="120" />
              <el-table-column label="得分" width="100">
                <template #default="{ row }">{{ formatPageScore(row.score) }} / {{ row.maxScore }}</template>
              </el-table-column>
            </el-table>
            <p v-for="row in dimensions.filter(item => item.summary)" :key="`${row.key}-summary`" class="dimension-summary">
              <strong>{{ row.label }}：</strong>{{ row.summary }}
            </p>
          </section>

          <section v-if="improvements.length" class="block">
            <h3>改进建议</h3>
            <ul>
              <li v-for="item in improvements" :key="item.id || item.label">
                <strong>{{ item.label || '改进项' }}</strong>
                <span v-if="item.detail"> — {{ item.detail }}</span>
                <span v-if="item.suggestion" class="suggestion">建议：{{ item.suggestion }}</span>
              </li>
            </ul>
          </section>

          <section v-if="advice.length" class="block">
            <h3>总体建议</h3>
            <ul>
              <li v-for="item in advice" :key="item">{{ item }}</li>
            </ul>
          </section>

          <p class="meta">规则版本：{{ report.ruleVersion || '—' }}</p>
        </template>
      </template>
    </div>
  </el-drawer>
</template>

<style scoped>
.score-drawer-body { min-height: 160px; }
.drawer-alert { margin-bottom: 12px; }
.muted { color: #909399; }
.in-flight { display: flex; align-items: center; gap: 8px; color: #606266; }
.score-hero { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 16px; }
.urgency-dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; flex: 0 0 auto; }
.grade { color: #606266; }
.block { margin-bottom: 18px; }
.block h3 { margin: 0 0 8px; font-size: 15px; }
.block p, .block ul { margin: 0; }
.block ul { padding-left: 1.2em; }
.dimension-summary { margin-top: 8px; color: #606266; font-size: 13px; }
.suggestion { display: block; color: #606266; margin-top: 2px; }
.meta { margin-top: 20px; color: #909399; font-size: 13px; }
</style>
