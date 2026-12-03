<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Loading } from '@element-plus/icons-vue'
import type { FieldDefinition } from '@olps/domain'
import { api, ApiError, getSelectedDraftId } from '../api'
import { listCmsContent } from '../cms-config-api'
import { filterSitePages, sitePageTypeLabels, sortSitePages } from '../cmsAllPages'
import { contentLocale } from '../cms-state'
import { selectedDraftIdState } from '../workspaceSession'
import {
  formatPageScore,
  indexPageScoresByContent,
  pageScoreInFlight,
  pageScoreLookupKey,
  scoreBadgeType,
  urgencyDotColor,
  type PageScoreListItem,
} from '../page-score-display'
import CmsFieldEditor from '../editor/CmsFieldEditor.vue'
import CmsCollectionGroupsDrawer from '../components/CmsCollectionGroupsDrawer.vue'
import CmsGroupTree, { type GroupTreeNode } from '../components/CmsGroupTree.vue'
import CmsPageScoreReportDrawer from '../components/CmsPageScoreReportDrawer.vue'

type Content = { ref: 'page' | 'collection' | 'group' | 'item'; meta: Record<string, unknown>; locale: { locale: string; title: string; slug?: string; fields?: Record<string, unknown> }; collectionId?: string }
const route = useRoute(); const router = useRouter()
const tab = ref<'items' | 'groups' | 'index'>('items')
const collectionId = computed(() => String(route.params.collectionId ?? ''))
const kind = computed<Content['ref']>(() => route.path === '/pages' ? 'page' : !collectionId.value || tab.value === 'index' ? 'collection' : tab.value === 'groups' ? 'group' : 'item')
const listingAllPages = computed(() => route.path === '/pages')
/** 全部内容类型目录：不展示评分/报告，主操作打开该类型分组抽屉 */
const listingAllCollections = computed(() => route.path === '/collections' && !collectionId.value)
const labels = { page: '页面', collection: '内容类型', group: '分组', item: '条目' }
const records = ref<Content[]>([]); const groups = ref<Content[]>([])
const definition = ref<Content | null>(null); const definitionRevision = ref('')
const query = ref(''); const status = ref(''); const cursor = ref<string | null>(null)
const error = ref(''); const message = ref(''); const busy = ref(false); const loading = ref(false)
const creating = ref(false); const deleting = ref<Content | null>(null)
const title = ref(''); const slug = ref(''); const parentId = ref(''); const chosenGroups = ref<string[]>([])
const fields = ref<Record<string, unknown>>({})
const scoreItems = ref<PageScoreListItem[]>([])
const scoreMap = computed(() => indexPageScoresByContent(scoreItems.value))
const scoreDrawerOpen = ref(false)
const scoreTarget = ref<{ contentRef: string; contentId: string } | null>(null)
const groupsDrawerOpen = ref(false)
const groupsDrawerTarget = ref<Content | null>(null)
let generation=0
let scoreGeneration=0
let scorePollTimer: ReturnType<typeof setTimeout> | null = null
const SCORE_POLL_MS = 2500
onUnmounted(()=>{
  generation++
  scoreGeneration++
  clearScorePoll()
})
const customFields = computed(() => kind.value === 'item' ? (definition.value?.meta.fields as FieldDefinition[] | undefined) ?? [] : [])
const levels = computed(() => (definition.value?.meta.levels as Array<{ levelId: string; name: string }> | undefined) ?? [])
const draftId = computed(() => selectedDraftIdState.value)
const id = (entry: Content) => String(entry.meta[`${entry.ref}Id`])
const base = computed(() => `/api/drafts/${getSelectedDraftId()}/${kind.value === 'page' ? 'pages' : kind.value === 'collection' ? 'collections' : `collections/${collectionId.value}/${kind.value === 'group' ? 'groups' : 'items'}`}`)
const deleteVisible = computed({
  get: () => !!deleting.value,
  set: (value: boolean) => { if (!value) deleting.value = null },
})

function clearScorePoll(): void {
  if (scorePollTimer != null) {
    clearTimeout(scorePollTimer)
    scorePollTimer = null
  }
}

function scoreFor(entry: Content): PageScoreListItem | undefined {
  return scoreMap.value.get(pageScoreLookupKey(entry.ref, id(entry)))
}

function openScoreReport(entry: Content): void {
  scoreTarget.value = { contentRef: entry.ref, contentId: id(entry) }
  scoreDrawerOpen.value = true
}

async function loadContentScores(options: { quiet?: boolean } = {}): Promise<void> {
  const selectedDraft = selectedDraftIdState.value
  const selectedLocale = contentLocale.value
  if (!selectedDraft || !selectedLocale) {
    scoreItems.value = []
    clearScorePoll()
    return
  }
  const version = ++scoreGeneration
  try {
    const result = await api<{ items: PageScoreListItem[] }>(
      'GET',
      `/api/drafts/${selectedDraft}/content-scores?locale=${encodeURIComponent(selectedLocale)}`,
    )
    if (version !== scoreGeneration) return
    scoreItems.value = result.items ?? []
    clearScorePoll()
    if (pageScoreInFlight(scoreItems.value)) {
      scorePollTimer = setTimeout(() => {
        void loadContentScores({ quiet: true })
      }, SCORE_POLL_MS)
    }
  } catch (reason) {
    if (version !== scoreGeneration) return
    clearScorePoll()
    if (!options.quiet) error.value = (reason as Error).message
  }
}

async function loadAllSitePages(selectedDraft: string, selectedLocale: string, version: number): Promise<Content[] | null> {
  const root = `/api/drafts/${selectedDraft}`
  const pages = await listCmsContent<Content>(root, 'pages', selectedLocale)
  if (version !== generation) return null
  const collections = await listCmsContent<Content>(root, 'collections', selectedLocale)
  if (version !== generation) return null
  const nested = await Promise.all(
    collections.flatMap((collection) => {
      const collectionKey = id(collection)
      return (['groups', 'items'] as const).map(async (plural) => {
        const rows = await listCmsContent<Content>(`${root}/collections/${collectionKey}`, plural, selectedLocale)
        return rows.map((row) => ({ ...row, collectionId: row.collectionId ?? collectionKey }))
      })
    }),
  )
  if (version !== generation) return null
  return [...pages, ...collections, ...nested.flat()]
}

async function load(append = false): Promise<void> {
  const version=++generation
  const selectedCollection=collectionId.value,selectedKind=kind.value,selectedLocale=contentLocale.value,selectedDraft=getSelectedDraftId(),endpoint=base.value
  error.value = ''
  if (!append) loading.value = true
  try {
    if (selectedKind === 'page') {
      const all = await loadAllSitePages(selectedDraft, selectedLocale, version)
      if (all === null) return
      records.value = sortSitePages(filterSitePages(all, { q: query.value, status: status.value }))
      cursor.value = null
      return
    }
    const params = new URLSearchParams({ locale: selectedLocale, limit: '100' })
    if (query.value.trim()) params.set('q', query.value.trim())
    if (status.value) params.set('status', status.value)
    if (append && cursor.value) params.set('cursor', cursor.value)
    let current:{content:Content;revision:string}|null=null
    const allGroups:Content[]=[]
    if (selectedCollection) {
      current = await api<{ content: Content; revision: string }>('GET', `/api/drafts/${selectedDraft}/content/collection/${selectedCollection}?locale=${selectedLocale}`)
      let next:string|null=null
      do{
        const groupParams=new URLSearchParams({locale:selectedLocale,limit:'100'})
        if(next)groupParams.set('cursor',next)
        const result=await api<{groups:Content[];pageInfo:{nextCursor:string|null}}>('GET',`/api/drafts/${selectedDraft}/collections/${selectedCollection}/groups?${groupParams}`)
        if(version!==generation)return
        allGroups.push(...result.groups);next=result.pageInfo.nextCursor
      }while(next)
    }
    if(version!==generation)return
    definition.value=current?.content??null;definitionRevision.value=current?.revision??'';groups.value=allGroups
    if (selectedCollection && selectedKind === 'collection') { records.value = current ? [current.content] : []; cursor.value = null; return }
    const result = await api<Record<string, Content[]> & { pageInfo: { nextCursor: string | null } }>('GET', `${endpoint}?${params}`)
    if(version!==generation)return
    const key = selectedKind === 'collection' ? 'collections' : selectedKind === 'group' ? 'groups' : 'items'
    records.value = append ? [...records.value, ...result[key]] : result[key]
    cursor.value = result.pageInfo.nextCursor
  } catch (reason) { if(version===generation)error.value = (reason as Error).message }
  finally { if (version === generation && !append) loading.value = false }
}
watch([() => route.path, tab, contentLocale, selectedDraftIdState], () => { cursor.value = null; void load() }, { immediate: true })
watch([contentLocale, selectedDraftIdState], () => { void loadContentScores() }, { immediate: true })
function edit(entry: Content): void {
  const targetCollection = collectionId.value || entry.collectionId
  void router.push({
    path: `/content/${entry.ref}/${id(entry)}`,
    query: { locale: contentLocale.value, ...(targetCollection ? { collectionId: targetCollection } : {}) },
  })
}
function manageCollection(entry: Content): void {
  groupsDrawerTarget.value = entry
  groupsDrawerOpen.value = true
}
function editGroup(groupId: string): void { const entry = groups.value.find(group => id(group) === groupId); if (entry) edit(entry) }
function tree(parent: string | null = null): GroupTreeNode[] { return groups.value.filter(group => (group.meta.parentGroupId ?? null) === parent).sort((a,b) => Number(a.meta.order)-Number(b.meta.order)).map(group => ({ id: id(group), title: group.locale.title, children: tree(id(group)) })) }
function openCreate(): void { title.value = ''; slug.value = ''; parentId.value = ''; chosenGroups.value = []; fields.value = {}; creating.value = true }
async function create(): Promise<void> {
  if (busy.value) return
  const version = generation
  const selectedKind = kind.value, selectedLocale = contentLocale.value, selectedCollection = collectionId.value, selectedDraft = getSelectedDraftId(), endpoint = base.value
  const contextUnchanged = () => version === generation && kind.value === selectedKind && contentLocale.value === selectedLocale && collectionId.value === selectedCollection && getSelectedDraftId() === selectedDraft
  busy.value = true; error.value = ''
  try {
    const now = new Date().toISOString(); const contentId = crypto.randomUUID()
    const common = { schemaVersion: 1, status: 'draft', createdAt: now, updatedAt: now }
    let meta: Record<string, unknown>
    if (kind.value === 'page') meta = { ...common, pageId: contentId, role: null, template: 'page' }
    else if (kind.value === 'collection') meta = { ...common, collectionId: contentId, name: title.value, labels: { [contentLocale.value]: title.value }, prefix: slug.value, levels: [], fields: [], structuredData: null, feed: false }
    else if (kind.value === 'group') {
      const parent = groups.value.find(group => id(group) === parentId.value)
      const next = parent ? levels.value.findIndex(level => level.levelId === parent.meta.levelId) + 1 : 0
      if (!levels.value[next]) throw new Error('当前内容类型没有可用的分组层级')
      meta = { ...common, groupId: contentId, parentGroupId: parentId.value || null, levelId: levels.value[next].levelId, order: groups.value.length }
    } else meta = { ...common, itemId: contentId, primaryGroupId: chosenGroups.value[0] ?? null, groupIds: [...chosenGroups.value], order: records.value.length, publishedAt: null, fields: Object.fromEntries(customFields.value.filter(field => !field.translatable).map(field => [field.key, fields.value[field.key] ?? null])) }
    const locale = { schemaVersion: 1, locale: contentLocale.value, ...(kind.value === 'collection' ? {} : { slug: slug.value }), title: title.value, summary: '', cover: null, seo: { title: title.value, description: '', ogImage: null }, blocks: [{ id: crypto.randomUUID(), type: 'core/text', props: { content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: title.value }] }] } }, children: [] }], sourceHash: null, updatedAt: now, ...(kind.value === 'item' ? { fields: Object.fromEntries(customFields.value.filter(field => field.translatable).map(field => [field.key, fields.value[field.key] ?? null])) } : {}) }
    const response = await api<Record<string, Content>>('POST', endpoint, { ref: selectedKind, meta, locale, ...(selectedCollection ? { collectionId: selectedCollection } : {}) })
    if (!contextUnchanged()) return
    creating.value = false
    const entry = response[selectedKind]
    if (selectedKind === 'collection' && !selectedCollection) {
      await router.push(`/collections/${id(entry)}`)
      return
    }
    await router.push({ path: `/content/${entry.ref}/${id(entry)}`, query: { locale: selectedLocale, ...(selectedCollection ? { collectionId: selectedCollection } : {}) } })
  } catch (reason) { if (contextUnchanged()) error.value = (reason as Error).message } finally { busy.value = false }
}
async function remove(): Promise<void> {
  if (!deleting.value || busy.value) return
  busy.value = true; error.value = ''
  try {
    const entry = deleting.value
    const endpoint = `/api/drafts/${getSelectedDraftId()}/content/${entry.ref}/${id(entry)}?locale=${contentLocale.value}`
    const current = await api<{ revision: string }>('GET', endpoint)
    await api('DELETE', endpoint, undefined, { headers: { 'If-Match': `"${current.revision}"` } })
    deleting.value = null; await load(); message.value = '内容已删除'
  } catch (reason) { error.value = reason instanceof ApiError && reason.status === 409 ? '此内容仍被其他位置引用，请修改引用后删除。' : (reason as Error).message } finally { busy.value = false }
}
async function reorder(value: { parentId: string | null; ids: string[] }): Promise<void> {
  if (!collectionId.value || !definitionRevision.value || busy.value) return
  const currentIds = groups.value
    .filter((group) => (group.meta.parentGroupId ?? null) === value.parentId)
    .sort((a, b) => Number(a.meta.order) - Number(b.meta.order))
    .map(id)
  if (
    currentIds.length === value.ids.length
    && currentIds.every((groupId, index) => groupId === value.ids[index])
  ) return

  busy.value = true
  error.value = ''
  message.value = ''
  const previousGroups = groups.value
  const previousRecords = records.value
  const previousRevision = definitionRevision.value
  const orderById = new Map(value.ids.map((groupId, order) => [groupId, order]))
  const applyOrder = (entry: Content): Content => {
    const order = orderById.get(id(entry))
    if (order === undefined) return entry
    return { ...entry, meta: { ...entry.meta, order } }
  }
  groups.value = groups.value.map(applyOrder)
  records.value = records.value.map(applyOrder)
  try {
    const result = await api<{ revision: string }>(
      'POST',
      `/api/drafts/${getSelectedDraftId()}/collections/${collectionId.value}/reorder`,
      {
        ref: 'group',
        locale: contentLocale.value,
        revision: previousRevision,
        orders: value.ids.map((groupId, order) => ({ id: groupId, order })),
      },
    )
    definitionRevision.value = result.revision
    message.value = '分组顺序已保存'
  } catch (reason) {
    groups.value = previousGroups
    records.value = previousRecords
    definitionRevision.value = previousRevision
    error.value = (reason as Error).message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section>
    <h1>{{ collectionId ? definition?.locale.title : kind === 'page' ? '页面管理' : '全部内容类型' }}</h1>
    <el-alert v-if="error" :title="error" type="error" show-icon :closable="false" class="contents-alert" />
    <el-alert v-if="message" :title="message" type="success" show-icon :closable="false" class="contents-alert" />

    <el-radio-group v-if="collectionId" v-model="tab" class="cms-content-tabs">
      <el-radio-button value="items">条目</el-radio-button>
      <el-radio-button value="groups">分组</el-radio-button>
      <el-radio-button value="index">列表页面</el-radio-button>
    </el-radio-group>

    <el-card shadow="never">
      <div class="row cms-toolbar">
        <el-form class="row cms-search" inline @submit.prevent="load()">
          <el-form-item>
            <el-input v-model="query" aria-label="搜索内容" placeholder="按标题搜索" clearable style="width: 200px" />
          </el-form-item>
          <el-form-item>
            <el-select v-model="status" aria-label="内容状态" clearable placeholder="全部状态" style="width: 140px">
              <el-option label="全部状态" value="" />
              <el-option label="参与发布" value="published" />
              <el-option label="暂不发布" value="draft" />
            </el-select>
          </el-form-item>
          <el-form-item>
            <el-button native-type="submit">搜索</el-button>
          </el-form-item>
        </el-form>
        <el-button v-if="!(collectionId && tab === 'index')" type="primary" @click="openCreate">
          新建{{ labels[kind] }}
        </el-button>
      </div>

      <CmsGroupTree
        v-if="kind === 'group' && records.length"
        :nodes="tree()"
        :parent-id="null"
        @reorder="reorder"
        @edit="editGroup"
      />

      <el-table v-loading="loading" :data="records" :empty-text="listingAllPages ? '没有找到页面。' : `没有找到${labels[kind]}。`" style="width: 100%">
        <el-table-column label="标题" min-width="200">
          <template #default="{ row }">
            <RouterLink v-if="listingAllCollections" :to="`/collections/${id(row)}`">
              {{ row.locale.title }}
            </RouterLink>
            <el-button v-else link type="primary" @click="edit(row)">{{ row.locale.title }}</el-button>
          </template>
        </el-table-column>
        <el-table-column v-if="listingAllPages" label="类型" width="120">
          <template #default="{ row }">
            <el-tag size="small">{{ sitePageTypeLabels[row.ref as Content['ref']] }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column v-if="listingAllCollections" label="网址名称" width="160">
          <template #default="{ row }">
            {{ row.meta.prefix || '—' }}
          </template>
        </el-table-column>
        <el-table-column label="发布设置" width="120">
          <template #default="{ row }">
            <el-tag :type="row.meta.status === 'published' ? 'success' : 'info'" size="small">
              {{ row.meta.status === 'published' ? '参与发布' : '暂不发布' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column v-if="!listingAllCollections" label="评分" width="160">
          <template #default="{ row }">
            <button
              type="button"
              class="score-cell"
              data-testid="page-score-cell"
              @click="openScoreReport(row)"
            >
              <template v-if="!scoreFor(row)">
                <span class="urgency-dot" :style="{ backgroundColor: urgencyDotColor(null) }" />
                <span class="score-empty">—</span>
              </template>
              <template v-else-if="scoreFor(row)!.status === 'queued' || scoreFor(row)!.status === 'running'">
                <el-icon class="is-loading" :size="16"><Loading /></el-icon>
                <span class="score-status">评分中</span>
              </template>
              <template v-else-if="scoreFor(row)!.status === 'failed'">
                <el-tag
                  type="danger"
                  size="small"
                  :title="scoreFor(row)!.error || '评分失败'"
                >
                  失败
                </el-tag>
              </template>
              <template v-else>
                <span
                  class="urgency-dot"
                  :style="{ backgroundColor: urgencyDotColor(scoreFor(row)!.urgency) }"
                />
                <el-tag :type="scoreBadgeType(scoreFor(row)!.score)" size="small">
                  {{ formatPageScore(scoreFor(row)!.score) }}
                </el-tag>
              </template>
            </button>
          </template>
        </el-table-column>
        <el-table-column label="操作" :width="listingAllCollections ? 200 : 280">
          <template #default="{ row }">
            <div class="row">
              <template v-if="listingAllCollections">
                <el-button @click="manageCollection(row)">管理内容</el-button>
              </template>
              <template v-else>
                <el-button @click="edit(row)">编辑内容</el-button>
                <el-button link type="primary" @click="openScoreReport(row)">查看报告</el-button>
              </template>
              <el-button type="danger" plain @click="deleting = row">删除</el-button>
            </div>
          </template>
        </el-table-column>
      </el-table>

      <el-button v-if="cursor" class="load-more" @click="load(true)">加载更多</el-button>
    </el-card>

    <el-dialog
      v-model="creating"
      :title="`新建${labels[kind]}`"
      width="520px"
      destroy-on-close
    >
      <el-form label-position="top" @submit.prevent="create">
        <el-form-item label="标题" required>
          <el-input v-model="title" />
        </el-form-item>
        <el-form-item label="网址名称" required>
          <el-input v-model="slug" placeholder="例如：company-news" />
        </el-form-item>
        <el-form-item v-if="kind === 'group'" label="上级分组">
          <el-select v-model="parentId" placeholder="没有上级分组" clearable style="width: 100%">
            <el-option label="没有上级分组" value="" />
            <el-option
              v-for="group in groups.filter(entry => levels.findIndex(level => level.levelId === entry.meta.levelId) < levels.length - 1)"
              :key="id(group)"
              :label="group.locale.title"
              :value="id(group)"
            />
          </el-select>
        </el-form-item>
        <el-form-item v-if="kind === 'item' && groups.length" label="所属分组">
          <el-checkbox-group v-model="chosenGroups">
            <el-checkbox
              v-for="group in groups"
              :key="id(group)"
              :value="id(group)"
            >
              {{ group.locale.title }}
            </el-checkbox>
          </el-checkbox-group>
        </el-form-item>
        <CmsFieldEditor
          v-for="field in customFields"
          :key="field.key"
          :field="field"
          :draft-id="draftId"
          :locale="contentLocale"
          :model-value="fields[field.key]"
          @update:model-value="fields[field.key] = $event"
        />
        <div class="row dialog-actions">
          <el-button type="primary" native-type="submit" :loading="busy">
            {{ busy ? '正在创建…' : listingAllCollections ? '创建并打开' : '创建并编辑' }}
          </el-button>
          <el-button @click="creating = false">取消</el-button>
        </div>
      </el-form>
    </el-dialog>

    <el-dialog
      v-model="deleteVisible"
      title="删除内容"
      width="420px"
      destroy-on-close
    >
      <p>确认删除「{{ deleting?.locale.title }}」？</p>
      <template #footer>
        <el-button type="danger" :loading="busy" @click="remove">确认删除</el-button>
        <el-button @click="deleting = null">取消</el-button>
      </template>
    </el-dialog>

    <CmsPageScoreReportDrawer
      v-model="scoreDrawerOpen"
      :draft-id="draftId"
      :content-ref="scoreTarget?.contentRef || ''"
      :content-id="scoreTarget?.contentId || ''"
      :locale="contentLocale"
    />

    <CmsCollectionGroupsDrawer
      v-model="groupsDrawerOpen"
      :draft-id="draftId"
      :collection-id="groupsDrawerTarget ? id(groupsDrawerTarget) : ''"
      :collection-title="groupsDrawerTarget?.locale.title || ''"
      :locale="contentLocale"
    />
  </section>
</template>

<style scoped>
.contents-alert { margin-bottom: 16px; }
.cms-content-tabs { margin-bottom: 20px; }
.cms-toolbar { justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 16px; }
.cms-search { flex: 1; min-width: 0; flex-wrap: wrap; }
.row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.load-more { margin-top: 16px; }
.dialog-actions { margin-top: 8px; }
.score-cell {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
  color: inherit;
  font: inherit;
}
.urgency-dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; flex: 0 0 auto; }
.score-empty, .score-status { color: #909399; }
</style>
