<script setup lang="ts">
import { ref, watch } from 'vue'
import draggable from 'vuedraggable'
export type GroupTreeNode = {
  id: string
  title: string
  children: GroupTreeNode[]
  /** 受保护节点：不可改名、删除、添加子分组，也不可拖动排序 */
  protected?: boolean
}
const props = withDefaults(defineProps<{
  nodes: GroupTreeNode[]
  parentId: string | null
  selectedId?: string | null
  manage?: boolean
  canAddChild?: (id: string) => boolean
}>(), {
  selectedId: null,
  manage: false,
  canAddChild: () => false,
})
const emit = defineEmits<{
  (event: 'reorder', value: { parentId: string | null; ids: string[] }): void
  (event: 'edit', id: string): void
  (event: 'select', id: string): void
  (event: 'add-child', id: string): void
  (event: 'rename', id: string): void
  (event: 'delete', id: string): void
}>()

/** 本地列表：拖拽后立刻保持新顺序，避免父组件尚未写回时被旧 props 拉回并再次触发 reorder */
const localNodes = ref<GroupTreeNode[]>([])

function treeSignature(nodes: GroupTreeNode[]): string {
  return nodes
    .map((node) => `${node.id}\u0001${node.title}\u0001${node.protected ? '1' : '0'}\u0001${treeSignature(node.children)}`)
    .join('\u0002')
}

watch(
  () => treeSignature(props.nodes),
  () => { localNodes.value = props.nodes },
  { immediate: true },
)

function onTitleClick(id: string): void {
  if (props.manage) emit('select', id)
  else emit('edit', id)
}

function onReorder(value: GroupTreeNode[]): void {
  localNodes.value = value
  const ids = value.filter((node) => !node.protected).map((node) => node.id)
  emit('reorder', { parentId: props.parentId, ids })
}
</script>
<template>
  <draggable
    :model-value="localNodes"
    item-key="id"
    handle=".cms-group-handle"
    filter=".cms-group-protected"
    :prevent-on-filter="true"
    tag="ul"
    class="cms-group-tree"
    @update:model-value="onReorder($event as GroupTreeNode[])"
  >
    <template #item="{ element }">
      <li :class="{ 'cms-group-protected': element.protected }">
        <div class="row" :class="{ selected: manage && selectedId === element.id }">
          <el-button
            v-if="!element.protected"
            class="cms-group-handle"
            text
            aria-label="拖动分组排序"
          >
            ↕
          </el-button>
          <span v-else class="cms-group-handle-spacer" aria-hidden="true" />
          <el-button
            text
            type="primary"
            class="cms-group-title"
            @click="onTitleClick(element.id)"
          >
            {{ element.title }}
          </el-button>
          <div v-if="manage && !element.protected" class="actions">
            <el-button
              v-if="canAddChild(element.id)"
              link
              type="primary"
              @click="emit('add-child', element.id)"
            >
              添加子分组
            </el-button>
            <el-button link type="primary" @click="emit('rename', element.id)">改名</el-button>
            <el-button link type="danger" @click="emit('delete', element.id)">删除</el-button>
          </div>
        </div>
        <CmsGroupTree
          v-if="element.children.length"
          :nodes="element.children"
          :parent-id="element.id"
          :selected-id="selectedId"
          :manage="manage"
          :can-add-child="canAddChild"
          @reorder="emit('reorder',$event)"
          @edit="emit('edit',$event)"
          @select="emit('select',$event)"
          @add-child="emit('add-child',$event)"
          @rename="emit('rename',$event)"
          @delete="emit('delete',$event)"
        />
      </li>
    </template>
  </draggable>
</template>
<style scoped>
.cms-group-tree{list-style:none;padding-left:0;margin:0}
/* 仅嵌套子树缩进；:deep 让递归子组件根节点也能应用 */
.cms-group-tree :deep(.cms-group-tree){padding-left:22px}
.cms-group-tree>li{margin:4px 0}
.cms-group-handle{cursor:grab}
.cms-group-handle-spacer{display:inline-block;width:32px;flex-shrink:0}
.cms-group-title{flex:1;min-width:0;justify-content:flex-start;text-align:left}
.cms-group-tree .row{
  display:flex;
  align-items:center;
  gap:4px;
  border:1px solid var(--el-border-color);
  border-radius:var(--el-border-radius-base);
  background:var(--el-bg-color);
  padding:4px 8px;
}
.cms-group-tree .row.selected{
  border-color:var(--el-color-primary);
  background:var(--el-color-primary-light-9);
}
.actions{display:flex;flex-wrap:wrap;gap:0;margin-left:auto}
</style>
