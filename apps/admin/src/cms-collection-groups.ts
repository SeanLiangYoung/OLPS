/** 分组抽屉中的「未分组」虚拟桶标识，不对应磁盘上的 group 文件 */
export const UNCATEGORIZED_GROUP_ID = '__uncategorized__'
export const UNCATEGORIZED_GROUP_TITLE = '未分组'

export function isUncategorizedGroupId(id: string | null | undefined): boolean {
  return id === UNCATEGORIZED_GROUP_ID
}

export function itemIsUncategorized(item: { meta: Record<string, unknown> }): boolean {
  const primary = item.meta.primaryGroupId
  const ids = Array.isArray(item.meta.groupIds) ? item.meta.groupIds : []
  return (primary == null || primary === '') && ids.length === 0
}

export function itemBelongsToSelectedGroup(
  item: { meta: Record<string, unknown> },
  selectedGroupId: string,
): boolean {
  if (isUncategorizedGroupId(selectedGroupId)) return itemIsUncategorized(item)
  const ids = Array.isArray(item.meta.groupIds) ? item.meta.groupIds.map(String) : []
  return ids.includes(selectedGroupId) || String(item.meta.primaryGroupId ?? '') === selectedGroupId
}

/** 切换分组时写入的归属字段；目标为未分组时清空归属 */
export function groupAssignmentForMove(targetGroupId: string): {
  primaryGroupId: string | null
  groupIds: string[]
} {
  if (isUncategorizedGroupId(targetGroupId)) {
    return { primaryGroupId: null, groupIds: [] }
  }
  return { primaryGroupId: targetGroupId, groupIds: [targetGroupId] }
}

/** 加载完成后的默认选中：保留仍有效的上次选中，否则选中未分组 */
export function resolveSelectedGroupAfterLoad(
  previousSelected: string | null,
  realGroupIds: string[],
): string {
  if (
    previousSelected
    && (isUncategorizedGroupId(previousSelected) || realGroupIds.includes(previousSelected))
  ) {
    return previousSelected
  }
  return UNCATEGORIZED_GROUP_ID
}
