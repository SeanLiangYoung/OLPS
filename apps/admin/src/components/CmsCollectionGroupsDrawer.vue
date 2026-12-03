<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { api, ApiError } from '../api'
import {
  UNCATEGORIZED_GROUP_ID,
  UNCATEGORIZED_GROUP_TITLE,
  groupAssignmentForMove,
  isUncategorizedGroupId,
  itemBelongsToSelectedGroup,
  itemIsUncategorized,
  resolveSelectedGroupAfterLoad,
} from '../cms-collection-groups'
import { slugFromPageTitle } from '../cms-generation'
import CmsGroupTree, { type GroupTreeNode } from './CmsGroupTree.vue'

type Content = {
  ref: 'group' | 'collection' | 'item'
  meta: Record<string, unknown>
  locale: { locale: string; title: string; slug?: string; blocks?: unknown[]; seo?: { title?: string; description?: string; ogImage?: null }; summary?: string; cover?: null; fields?: Record<string, unknown>; sourceHash?: null; updatedAt?: string; schemaVersion?: number }
  collectionId?: string
}

type Level = { levelId: string; name: string }

const props = defineProps<{
  modelValue: boolean
  draftId: string
  collectionId: string
  collectionTitle: string
  locale: string
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: boolean): void
}>()

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const definition = ref<Content | null>(null)
const definitionRevision = ref('')
const groups = ref<Content[]>([])
const items = ref<Content[]>([])
const selectedGroupId = ref<string | null>(null)
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const message = ref('')
let loadGeneration = 0

const createOpen = ref(false)
const createTitle = ref('')
const createSlug = ref('')
const createSlugSeed = ref('')
const createSlugTouched = ref(false)
const createParentId = ref('')
const renameOpen = ref(false)
const renameTitle = ref('')
const renameTargetId = ref('')
const deleteTarget = ref<Content | null>(null)

const levels = computed(() => (definition.value?.meta.levels as Level[] | undefined) ?? [])
const lastLevelId = computed(() => levels.value.at(-1)?.levelId ?? null)
const groupIdOf = (entry: Content) => String(entry.meta.groupId)
const itemIdOf = (entry: Content) => String(entry.meta.itemId)

const leafGroups = computed(() =>
  groups.value.filter((group) => group.meta.levelId === lastLevelId.value),
)

const parentCandidates = computed(() =>
  groups.value.filter((group) => {
    const index = levels.value.findIndex((level) => level.levelId === group.meta.levelId)
    return index >= 0 && index < levels.value.length - 1
  }),
)

const selectedItems = computed(() => {
  if (!selectedGroupId.value) return []
  const selected = selectedGroupId.value
  return items.value
    .filter((item) => itemBelongsToSelectedGroup(item, selected))
    .sort((a, b) => Number(a.meta.order) - Number(b.meta.order))
})

const selectedGroupTitle = computed(() => {
  if (!selectedGroupId.value) return ''
  if (isUncategorizedGroupId(selectedGroupId.value)) return UNCATEGORIZED_GROUP_TITLE
  return groups.value.find((group) => groupIdOf(group) === selectedGroupId.value)?.locale.title || ''
})

const groupTreeNodes = computed((): GroupTreeNode[] => [
  {
    id: UNCATEGORIZED_GROUP_ID,
    title: UNCATEGORIZED_GROUP_TITLE,
    children: [],
    protected: true,
  },
  ...tree(),
])

const moveTargets = computed(() => [
  { id: UNCATEGORIZED_GROUP_ID, title: UNCATEGORIZED_GROUP_TITLE },
  ...leafGroups.value.map((group) => ({ id: groupIdOf(group), title: group.locale.title })),
])

const deleteVisible = computed({
  get: () => !!deleteTarget.value,
  set: (value: boolean) => { if (!value) deleteTarget.value = null },
})

function tree(parent: string | null = null): GroupTreeNode[] {
  return groups.value
    .filter((group) => (group.meta.parentGroupId ?? null) === parent)
    .sort((a, b) => Number(a.meta.order) - Number(b.meta.order))
    .map((group) => ({
      id: groupIdOf(group),
      title: group.locale.title,
      children: tree(groupIdOf(group)),
    }))
}

function canAddChild(id: string): boolean {
  if (isUncategorizedGroupId(id)) return false
  const group = groups.value.find((entry) => groupIdOf(entry) === id)
  if (!group) return false
  const index = levels.value.findIndex((level) => level.levelId === group.meta.levelId)
  return index >= 0 && index < levels.value.length - 1
}

function itemGroupIds(item: Content): string[] {
  return Array.isArray(item.meta.groupIds) ? item.meta.groupIds.map(String) : []
}

function itemsInGroup(id: string): Content[] {
  return items.value.filter((item) =>
    itemGroupIds(item).includes(id) || item.meta.primaryGroupId === id,
  )
}

function childGroupsOf(id: string): Content[] {
  return groups.value.filter((group) => group.meta.parentGroupId === id)
}

async function loadAll(): Promise<void> {
  if (!props.modelValue || !props.draftId || !props.collectionId || !props.locale) {
    definition.value = null
    definitionRevision.value = ''
    groups.value = []
    items.value = []
    selectedGroupId.value = null
    error.value = ''
    message.value = ''
    return
  }
  const version = ++loadGeneration
  const selectedDraft = props.draftId
  const selectedCollection = props.collectionId
  const selectedLocale = props.locale
  const previousSelected = selectedGroupId.value
  loading.value = true
  error.value = ''
  try {
    const current = await api<{ content: Content; revision: string }>(
      'GET',
      `/api/drafts/${selectedDraft}/content/collection/${selectedCollection}?locale=${encodeURIComponent(selectedLocale)}`,
    )
    const allGroups: Content[] = []
    let groupCursor: string | null = null
    do {
      const params = new URLSearchParams({ locale: selectedLocale, limit: '100' })
      if (groupCursor) params.set('cursor', groupCursor)
      const result = await api<{ groups: Content[]; pageInfo: { nextCursor: string | null } }>(
        'GET',
        `/api/drafts/${selectedDraft}/collections/${selectedCollection}/groups?${params}`,
      )
      if (version !== loadGeneration) return
      allGroups.push(...result.groups.map((group) => ({
        ...group,
        collectionId: group.collectionId ?? selectedCollection,
      })))
      groupCursor = result.pageInfo.nextCursor
    } while (groupCursor)

    const allItems: Content[] = []
    let itemCursor: string | null = null
    do {
      const params = new URLSearchParams({ locale: selectedLocale, limit: '100' })
      if (itemCursor) params.set('cursor', itemCursor)
      const result = await api<{ items: Content[]; pageInfo: { nextCursor: string | null } }>(
        'GET',
        `/api/drafts/${selectedDraft}/collections/${selectedCollection}/items?${params}`,
      )
      if (version !== loadGeneration) return
      allItems.push(...result.items.map((item) => ({
        ...item,
        collectionId: item.collectionId ?? selectedCollection,
      })))
      itemCursor = result.pageInfo.nextCursor
    } while (itemCursor)

    if (version !== loadGeneration) return
    definition.value = current.content
    definitionRevision.value = current.revision
    groups.value = allGroups
    items.value = allItems
    selectedGroupId.value = resolveSelectedGroupAfterLoad(
      previousSelected,
      allGroups.map(groupIdOf),
    )
  } catch (reason) {
    if (version !== loadGeneration) return
    definition.value = null
    definitionRevision.value = ''
    groups.value = []
    items.value = []
    selectedGroupId.value = null
    error.value = (reason as Error).message
  } finally {
    if (version === loadGeneration) loading.value = false
  }
}

function openCreate(parentId = ''): void {
  if (isUncategorizedGroupId(parentId)) return
  createParentId.value = parentId
  createTitle.value = ''
  createSlug.value = ''
  createSlugSeed.value = crypto.randomUUID()
  createSlugTouched.value = false
  createOpen.value = true
  error.value = ''
  message.value = ''
}

watch(createTitle, (value) => {
  if (!createOpen.value || createSlugTouched.value) return
  createSlug.value = value ? slugFromPageTitle(value, createSlugSeed.value) : ''
})

function onCreateSlugInput(value: string | number): void {
  createSlugTouched.value = true
  createSlug.value = String(value)
}

async function createGroup(): Promise<void> {
  if (busy.value || !props.draftId || !props.collectionId) return
  if (!levels.value.length) {
    error.value = '当前内容类型没有配置分组层级，请先在设置中添加层级。'
    return
  }
  if (!createTitle.value.trim() || !createSlug.value.trim()) {
    error.value = '请填写分组标题和网址名称。'
    return
  }
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    const parent = groups.value.find((group) => groupIdOf(group) === createParentId.value)
    const next = parent
      ? levels.value.findIndex((level) => level.levelId === parent.meta.levelId) + 1
      : 0
    if (!levels.value[next]) throw new Error('当前层级不能再添加子分组')
    const now = new Date().toISOString()
    const contentId = crypto.randomUUID()
    await api('POST', `/api/drafts/${props.draftId}/collections/${props.collectionId}/groups`, {
      ref: 'group',
      collectionId: props.collectionId,
      meta: {
        schemaVersion: 1,
        status: 'draft',
        createdAt: now,
        updatedAt: now,
        groupId: contentId,
        parentGroupId: createParentId.value || null,
        levelId: levels.value[next].levelId,
        order: groups.value.filter((group) => (group.meta.parentGroupId ?? null) === (createParentId.value || null)).length,
      },
      locale: {
        schemaVersion: 1,
        locale: props.locale,
        slug: createSlug.value.trim(),
        title: createTitle.value.trim(),
        summary: '',
        cover: null,
        seo: { title: createTitle.value.trim(), description: '', ogImage: null },
        blocks: [],
        sourceHash: null,
        updatedAt: now,
      },
    })
    createOpen.value = false
    await loadAll()
    selectedGroupId.value = contentId
    message.value = '分组已创建'
  } catch (reason) {
    error.value = (reason as Error).message
  } finally {
    busy.value = false
  }
}

function openRename(id: string): void {
  if (isUncategorizedGroupId(id)) return
  const group = groups.value.find((entry) => groupIdOf(entry) === id)
  if (!group) return
  renameTargetId.value = id
  renameTitle.value = group.locale.title
  renameOpen.value = true
  error.value = ''
  message.value = ''
}

async function renameGroup(): Promise<void> {
  if (busy.value || !renameTargetId.value || !props.draftId) return
  const title = renameTitle.value.trim()
  if (!title) {
    error.value = '请填写分组标题。'
    return
  }
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    const endpoint = `/api/drafts/${props.draftId}/content/group/${renameTargetId.value}?locale=${encodeURIComponent(props.locale)}`
    const current = await api<{ content: Content; revision: string }>('GET', endpoint)
    const next = {
      ...current.content,
      locale: {
        ...current.content.locale,
        title,
        seo: {
          ...(current.content.locale.seo ?? { description: '', ogImage: null }),
          title: current.content.locale.seo?.title === current.content.locale.title
            ? title
            : (current.content.locale.seo?.title ?? title),
        },
      },
    }
    await api('PUT', endpoint, next, { headers: { 'If-Match': `"${current.revision}"` } })
    renameOpen.value = false
    await loadAll()
    message.value = '分组已改名'
  } catch (reason) {
    error.value = (reason as Error).message
  } finally {
    busy.value = false
  }
}

function requestDelete(id: string): void {
  if (isUncategorizedGroupId(id)) return
  const group = groups.value.find((entry) => groupIdOf(entry) === id)
  if (!group) return
  if (childGroupsOf(id).length) {
    error.value = '请先删除该分组下的全部子分组。'
    message.value = ''
    return
  }
  if (itemsInGroup(id).length) {
    error.value = '请先移走该分组下的全部条目，再删除分组。'
    message.value = ''
    return
  }
  deleteTarget.value = group
  error.value = ''
  message.value = ''
}

async function confirmDelete(): Promise<void> {
  if (!deleteTarget.value || busy.value || !props.draftId) return
  const id = groupIdOf(deleteTarget.value)
  if (childGroupsOf(id).length) {
    error.value = '请先删除该分组下的全部子分组。'
    deleteTarget.value = null
    return
  }
  if (itemsInGroup(id).length) {
    error.value = '请先移走该分组下的全部条目，再删除分组。'
    deleteTarget.value = null
    return
  }
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    const endpoint = `/api/drafts/${props.draftId}/content/group/${id}?locale=${encodeURIComponent(props.locale)}`
    const current = await api<{ revision: string }>('GET', endpoint)
    await api('DELETE', endpoint, undefined, { headers: { 'If-Match': `"${current.revision}"` } })
    deleteTarget.value = null
    if (selectedGroupId.value === id) selectedGroupId.value = UNCATEGORIZED_GROUP_ID
    await loadAll()
    message.value = '分组已删除'
  } catch (reason) {
    error.value = reason instanceof ApiError && reason.status === 409
      ? '该分组仍被其他内容引用，无法删除。'
      : (reason as Error).message
  } finally {
    busy.value = false
  }
}

async function moveItem(item: Content, targetGroupId: string): Promise<void> {
  if (busy.value || !props.draftId || !targetGroupId) return
  const assignment = groupAssignmentForMove(targetGroupId)
  const currentIds = itemGroupIds(item)
  const primary = item.meta.primaryGroupId == null ? null : String(item.meta.primaryGroupId)
  const alreadyUncategorized = isUncategorizedGroupId(targetGroupId) && itemIsUncategorized(item)
  const alreadyInTarget = !isUncategorizedGroupId(targetGroupId)
    && currentIds.length === 1
    && currentIds[0] === targetGroupId
    && primary === targetGroupId
  if (alreadyUncategorized || alreadyInTarget) return
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    const endpoint = `/api/drafts/${props.draftId}/content/item/${itemIdOf(item)}?locale=${encodeURIComponent(props.locale)}`
    const current = await api<{ content: Content; revision: string }>('GET', endpoint)
    const next = {
      ...current.content,
      meta: {
        ...current.content.meta,
        groupIds: assignment.groupIds,
        primaryGroupId: assignment.primaryGroupId,
        updatedAt: new Date().toISOString(),
      },
    }
    await api('PUT', endpoint, next, { headers: { 'If-Match': `"${current.revision}"` } })
    await loadAll()
    message.value = '条目分组已更新'
  } catch (reason) {
    error.value = (reason as Error).message
  } finally {
    busy.value = false
  }
}

async function reorder(value: { parentId: string | null; ids: string[] }): Promise<void> {
  if (!props.draftId || !props.collectionId || !definitionRevision.value || busy.value) return
  const ids = value.ids.filter((id) => !isUncategorizedGroupId(id))
  if (!ids.length) return
  const currentIds = groups.value
    .filter((group) => (group.meta.parentGroupId ?? null) === value.parentId)
    .sort((a, b) => Number(a.meta.order) - Number(b.meta.order))
    .map(groupIdOf)
  if (
    currentIds.length === ids.length
    && currentIds.every((id, index) => id === ids[index])
  ) return

  busy.value = true
  error.value = ''
  message.value = ''
  const previousGroups = groups.value
  const previousRevision = definitionRevision.value
  const orderById = new Map(ids.map((id, order) => [id, order]))
  groups.value = groups.value.map((group) => {
    const order = orderById.get(groupIdOf(group))
    if (order === undefined) return group
    return { ...group, meta: { ...group.meta, order } }
  })
  try {
    const result = await api<{ revision: string }>(
      'POST',
      `/api/drafts/${props.draftId}/collections/${props.collectionId}/reorder`,
      {
        ref: 'group',
        locale: props.locale,
        revision: previousRevision,
        orders: ids.map((id, order) => ({ id, order })),
      },
    )
    definitionRevision.value = result.revision
    message.value = '分组顺序已保存'
  } catch (reason) {
    groups.value = previousGroups
    definitionRevision.value = previousRevision
    error.value = (reason as Error).message
  } finally {
    busy.value = false
  }
}

function itemMoveValue(item: Content): string {
  if (itemIsUncategorized(item)) return UNCATEGORIZED_GROUP_ID
  return String(item.meta.primaryGroupId || itemGroupIds(item)[0] || UNCATEGORIZED_GROUP_ID)
}

function onClosed(): void {
  loadGeneration++
  definition.value = null
  definitionRevision.value = ''
  groups.value = []
  items.value = []
  selectedGroupId.value = null
  error.value = ''
  message.value = ''
  loading.value = false
  busy.value = false
  createOpen.value = false
  renameOpen.value = false
  deleteTarget.value = null
}

watch(
  () => [props.modelValue, props.draftId, props.collectionId, props.locale] as const,
  () => { void loadAll() },
  { immediate: true },
)
</script>

<template>
  <el-drawer
    v-model="visible"
    :title="`${collectionTitle || '内容类型'} · 分组`"
    size="90%"
    destroy-on-close
    @closed="onClosed"
  >
    <div data-testid="collection-groups-drawer" class="drawer-root">
      <el-alert v-if="error" :title="error" type="error" show-icon :closable="false" class="drawer-alert" />
      <el-alert v-if="message" :title="message" type="success" show-icon :closable="false" class="drawer-alert" />

      <div class="toolbar">
        <el-button type="primary" :disabled="!levels.length" @click="openCreate('')">新建分组</el-button>
        <span v-if="!levels.length" class="hint">请先在「网站设置 → 内容类型设置」中配置分组层级。</span>
      </div>

      <div v-loading="loading" class="layout">
        <aside class="panel groups-panel">
          <h3>分组</h3>
          <CmsGroupTree
            v-if="!loading"
            :nodes="groupTreeNodes"
            :parent-id="null"
            :selected-id="selectedGroupId"
            manage
            :can-add-child="canAddChild"
            @reorder="reorder"
            @select="selectedGroupId = $event"
            @add-child="openCreate"
            @rename="openRename"
            @delete="requestDelete"
          />
          <p v-if="!loading && !groups.length" class="empty groups-empty-hint">尚未创建其他分组。</p>
        </aside>

        <section class="panel items-panel">
          <h3>
            {{ selectedGroupId ? `条目 · ${selectedGroupTitle}` : '条目' }}
          </h3>
          <p v-if="!selectedGroupId" class="empty">请选择左侧分组以查看条目。</p>
          <el-table v-else :data="selectedItems" empty-text="该分组下没有条目。" style="width: 100%">
            <el-table-column label="标题" min-width="180">
              <template #default="{ row }">{{ row.locale.title }}</template>
            </el-table-column>
            <el-table-column label="发布设置" width="120">
              <template #default="{ row }">
                <el-tag :type="row.meta.status === 'published' ? 'success' : 'info'" size="small">
                  {{ row.meta.status === 'published' ? '参与发布' : '暂不发布' }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="切换分组" min-width="220">
              <template #default="{ row }">
                <el-select
                  :model-value="itemMoveValue(row)"
                  placeholder="选择分组"
                  style="width: 100%"
                  :disabled="busy"
                  @change="moveItem(row, String($event))"
                >
                  <el-option
                    v-for="target in moveTargets"
                    :key="target.id"
                    :label="target.title"
                    :value="target.id"
                  />
                </el-select>
              </template>
            </el-table-column>
          </el-table>
        </section>
      </div>
    </div>

    <el-dialog v-model="createOpen" title="新建分组" width="440px" append-to-body destroy-on-close>
      <el-form label-position="top" @submit.prevent="createGroup">
        <el-form-item label="标题" required>
          <el-input v-model="createTitle" />
        </el-form-item>
        <el-form-item label="网址名称" required>
          <el-input
            :model-value="createSlug"
            placeholder="例如：product-series"
            @update:model-value="onCreateSlugInput"
          />
        </el-form-item>
        <el-form-item label="上级分组">
          <el-select v-model="createParentId" clearable placeholder="没有上级分组" style="width: 100%">
            <el-option label="没有上级分组" value="" />
            <el-option
              v-for="group in parentCandidates"
              :key="groupIdOf(group)"
              :label="group.locale.title"
              :value="groupIdOf(group)"
            />
          </el-select>
        </el-form-item>
        <div class="dialog-actions">
          <el-button type="primary" native-type="submit" :loading="busy">创建</el-button>
          <el-button @click="createOpen = false">取消</el-button>
        </div>
      </el-form>
    </el-dialog>

    <el-dialog v-model="renameOpen" title="分组改名" width="400px" append-to-body destroy-on-close>
      <el-form label-position="top" @submit.prevent="renameGroup">
        <el-form-item label="标题" required>
          <el-input v-model="renameTitle" />
        </el-form-item>
        <div class="dialog-actions">
          <el-button type="primary" native-type="submit" :loading="busy">保存</el-button>
          <el-button @click="renameOpen = false">取消</el-button>
        </div>
      </el-form>
    </el-dialog>

    <el-dialog v-model="deleteVisible" title="删除分组" width="420px" append-to-body destroy-on-close>
      <p>确认删除「{{ deleteTarget?.locale.title }}」？删除前该分组下不能有条目或子分组。</p>
      <template #footer>
        <el-button type="danger" :loading="busy" @click="confirmDelete">确认删除</el-button>
        <el-button @click="deleteTarget = null">取消</el-button>
      </template>
    </el-dialog>
  </el-drawer>
</template>

<style scoped>
.drawer-root { display: flex; flex-direction: column; gap: 12px; min-height: 100%; }
.drawer-alert { margin: 0; }
.toolbar { display: flex; align-items: center; gap: 12px; }
.hint { color: var(--el-text-color-secondary); font-size: 13px; }
.layout {
  display: grid;
  grid-template-columns: minmax(280px, 1.1fr) minmax(320px, 1.4fr);
  gap: 16px;
  min-height: 420px;
  align-items: start;
}
.panel {
  border: 1px solid var(--el-border-color);
  border-radius: var(--el-border-radius-base);
  padding: 12px;
  min-height: 360px;
  background: var(--el-bg-color);
}
.panel h3 { margin: 0 0 12px; font-size: 15px; font-weight: 600; }
.empty { color: var(--el-text-color-secondary); margin: 0; }
.groups-empty-hint { margin-top: 8px; }
.dialog-actions { display: flex; gap: 8px; margin-top: 8px; }
@media (max-width: 960px) {
  .layout { grid-template-columns: 1fr; }
}
</style>
