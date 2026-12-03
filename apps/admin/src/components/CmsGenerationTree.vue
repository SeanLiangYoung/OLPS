<script setup lang="ts">
import type { GenerationNode } from '../cms-generation'
import { urgencyDotColor, type PageScoreUrgency } from '../page-score-display'

export type GenerationTreeScoreSummary = {
  urgency?: string | null
  status?: string
  score?: number | null
  /** 评分失败或本轮任务失败原因 */
  error?: string | null
  /** 本轮任务失败，迫切程度强制红点 */
  generationFailed?: boolean
}

const props = defineProps<{
  nodes: GenerationNode[]
  loading?: boolean
  disabled?: boolean
  /** 只读：展示文本，不展示操作列（评分报告勾选场景） */
  readonly?: boolean
  collections?: Array<{ id: string; title: string }>
  scores?: Record<string, GenerationTreeScoreSummary>
  emptyText?: string
}>()

const emit = defineEmits<{
  selectionChange: [nodeIds: string[]]
}>()

const refLabels: Record<GenerationNode['ref'], string> = {
  page: '页面',
  collection: '内容列表',
  group: '内容分组',
  item: '内容条目',
}

function collectionTitle(collectionId: string | undefined): string {
  if (!collectionId) return '—'
  return props.collections?.find((item) => item.id === collectionId)?.title || collectionId
}

function addChild(node: GenerationNode): void {
  node.children ??= []
  node.children.push({
    nodeId: crypto.randomUUID(),
    ref: node.ref === 'collection' ? 'item' : 'page',
    collectionId: node.ref === 'collection' ? node.nodeId : undefined,
    title: '新内容',
    requirements: '',
    children: [],
  })
}

function removeNode(target: GenerationNode, list: GenerationNode[] = props.nodes): boolean {
  const index = list.findIndex((node) => node.nodeId === target.nodeId)
  if (index >= 0) {
    list.splice(index, 1)
    return true
  }
  for (const node of list) {
    if (node.children?.length && removeNode(target, node.children)) return true
  }
  return false
}

function onSelectionChange(rows: GenerationNode[]): void {
  emit(
    'selectionChange',
    rows.map((row) => row.nodeId),
  )
}

function scoreFor(nodeId: string): GenerationTreeScoreSummary | undefined {
  return props.scores?.[nodeId]
}

function isScorePending(summary: GenerationTreeScoreSummary | undefined): boolean {
  return summary?.status === 'queued' || summary?.status === 'running'
}

function scoreFailed(summary: GenerationTreeScoreSummary | undefined): boolean {
  return summary?.generationFailed === true || summary?.status === 'failed'
}

function urgencyColorFor(summary: GenerationTreeScoreSummary | undefined): string {
  if (scoreFailed(summary)) return urgencyDotColor('critical')
  if (isScorePending(summary)) return urgencyDotColor(null)
  const urgency = summary?.urgency
  if (
    urgency === 'critical' ||
    urgency === 'high' ||
    urgency === 'medium' ||
    urgency === 'low'
  ) {
    return urgencyDotColor(urgency as PageScoreUrgency)
  }
  return urgencyDotColor(null)
}

function failureLabel(summary: GenerationTreeScoreSummary | undefined): string {
  const detail = typeof summary?.error === 'string' ? summary.error.trim() : ''
  if (detail) return detail
  if (summary?.generationFailed) return '生成失败'
  if (summary?.status === 'failed') return '评分失败'
  return ''
}

function urgencyTitle(summary: GenerationTreeScoreSummary | undefined): string {
  const failure = failureLabel(summary)
  if (failure) return failure
  if (isScorePending(summary)) return summary?.status ?? '评分进行中'
  if (summary?.urgency) return `迫切程度 ${summary.urgency}`
  return summary?.status ?? '无评分报告'
}

function urgencyAriaLabel(summary: GenerationTreeScoreSummary | undefined): string {
  const failure = failureLabel(summary)
  if (failure) return failure
  if (isScorePending(summary)) return '评分进行中'
  if (summary?.urgency) return `迫切程度 ${summary.urgency}`
  return '无评分报告'
}
</script>
<template>
  <div class="generation-tree">
    <el-table
      v-loading="loading"
      :data="nodes"
      row-key="nodeId"
      default-expand-all
      height="100%"
      :tree-props="{ children: 'children' }"
      style="width: 100%"
      class="generation-tree-table"
      :empty-text="emptyText ?? '还没有结构节点，可以先规划网站结构或手动添加内容。'"
      @selection-change="onSelectionChange"
    >
      <el-table-column
        type="selection"
        width="48"
        :selectable="() => !disabled"
        :reserve-selection="false"
      />
      <el-table-column label="内容名称" width="180">
        <template #default="{ row }">
          <span v-if="readonly" class="title-text">{{ row.title || '—' }}</span>
          <el-input v-else v-model="row.title" class="title-input" :disabled="disabled" />
        </template>
      </el-table-column>
      <el-table-column label="迫切程度" width="96" align="center">
        <template #default="{ row }">
          <span
            class="urgency-dot"
            :class="{
              'urgency-dot-pending':
                isScorePending(scoreFor(row.nodeId)) && !scoreFor(row.nodeId)?.generationFailed,
            }"
            :style="{ backgroundColor: urgencyColorFor(scoreFor(row.nodeId)) }"
            :title="urgencyTitle(scoreFor(row.nodeId))"
            role="img"
            :aria-label="urgencyAriaLabel(scoreFor(row.nodeId))"
          />
        </template>
      </el-table-column>
      <el-table-column label="内容类型" width="150">
        <template #default="{ row }">
          <span v-if="readonly">{{ refLabels[row.ref as GenerationNode['ref']] ?? row.ref }}</span>
          <el-select v-else v-model="row.ref" :disabled="disabled" style="width: 100%">
            <el-option value="page" label="页面" />
            <el-option value="collection" label="内容列表" />
            <el-option value="group" label="内容分组" />
            <el-option value="item" label="内容条目" />
          </el-select>
        </template>
      </el-table-column>
      <el-table-column label="所属内容列表" width="180">
        <template #default="{ row }">
          <template v-if="readonly">
            <span v-if="row.ref === 'group' || row.ref === 'item'">{{
              collectionTitle(row.collectionId)
            }}</span>
            <span v-else class="cell-empty">—</span>
          </template>
          <template v-else>
            <el-select
              v-if="row.ref === 'group' || row.ref === 'item'"
              v-model="row.collectionId"
              :disabled="disabled"
              style="width: 100%"
            >
              <el-option value="" label="请选择" />
              <el-option
                v-for="collection in collections"
                :key="collection.id"
                :value="collection.id"
                :label="collection.title"
              />
            </el-select>
            <span v-else class="cell-empty">—</span>
          </template>
        </template>
      </el-table-column>
      <el-table-column label="内容要求" min-width="280">
        <template #default="{ row }">
          <p v-if="readonly" class="requirements-text">{{ row.requirements || '—' }}</p>
          <el-input v-else v-model="row.requirements" type="textarea" :rows="3" :disabled="disabled" />
        </template>
      </el-table-column>
      <el-table-column v-if="!readonly" label="操作" width="200" fixed="right">
        <template #default="{ row }">
          <div class="row-actions">
            <el-button link type="primary" :disabled="disabled" @click="addChild(row)">添加下级</el-button>
            <el-button link type="danger" :disabled="disabled" @click="removeNode(row)">移除</el-button>
          </div>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>
<style scoped>
.generation-tree {
  height: 100%;
  min-height: 0;
}
.generation-tree-table {
  height: 100%;
}
.generation-tree-table :deep(.el-table__cell) {
  vertical-align: top;
}
/* 展开箭头与名称输入框同一行：选择列之后，名称列是第二列 */
.generation-tree-table :deep(.el-table__body .el-table__cell:nth-child(2) .cell) {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 4px;
}
.generation-tree-table :deep(.el-table__body .el-table__cell:nth-child(2) .el-table__expand-icon) {
  flex: 0 0 auto;
}
.title-input {
  flex: 1 1 auto;
  min-width: 0;
  max-width: 140px;
}
.title-text {
  flex: 1 1 auto;
  min-width: 0;
  line-height: 1.4;
  word-break: break-word;
}
.requirements-text {
  margin: 0;
  white-space: pre-wrap;
  line-height: 1.5;
  word-break: break-word;
}
.row-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
}
.cell-empty {
  color: var(--el-text-color-placeholder);
}
.urgency-dot {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  vertical-align: middle;
}
.urgency-dot-pending {
  animation: urgency-pulse 1.2s ease-in-out infinite;
}
@keyframes urgency-pulse {
  0%,
  100% {
    opacity: 0.35;
  }
  50% {
    opacity: 1;
  }
}
</style>
