import { requiredPages } from '@olps/domain'

export type SitePageEntry = {
  ref: 'page' | 'collection' | 'group' | 'item'
  meta: Record<string, unknown>
  locale: { title: string }
  collectionId?: string
}

export const sitePageTypeLabels: Record<SitePageEntry['ref'], string> = {
  page: '独立页面',
  collection: '列表页面',
  group: '分组页面',
  item: '条目页面',
}

const roleOrder = new Map<string, number>(requiredPages.map((page, index) => [page.role, index]))

const refOrder: Record<SitePageEntry['ref'], number> = {
  page: 0,
  collection: 1,
  group: 2,
  item: 3,
}

/** 必备页面置顶，其余按类型与标题排序 */
export function sortSitePages<T extends SitePageEntry>(entries: T[]): T[] {
  return [...entries].sort((left, right) => {
    const leftKey = sortKey(left)
    const rightKey = sortKey(right)
    for (let index = 0; index < leftKey.length; index += 1) {
      const a = leftKey[index]!
      const b = rightKey[index]!
      if (a < b) return -1
      if (a > b) return 1
    }
    return 0
  })
}

function sortKey(entry: SitePageEntry): [number, number, string] {
  if (entry.ref === 'page') {
    const role = typeof entry.meta.role === 'string' ? entry.meta.role : ''
    if (roleOrder.has(role)) return [0, roleOrder.get(role)!, entry.locale.title]
    return [1, 0, entry.locale.title]
  }
  return [2 + refOrder[entry.ref], 0, entry.locale.title]
}

export function filterSitePages<T extends SitePageEntry>(
  entries: T[],
  options: { q?: string; status?: string },
): T[] {
  const query = options.q?.trim().toLowerCase() ?? ''
  return entries.filter((entry) => {
    if (query && !entry.locale.title.toLowerCase().includes(query)) return false
    if (options.status && entry.meta.status !== options.status) return false
    return true
  })
}
