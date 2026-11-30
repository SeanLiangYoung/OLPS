import type { ManagedContent } from '../content-sandbox.js'

/** home / not-found 页面的 slug 必须是空字符串 */
export function normalizeSpecialPageSlug(content: ManagedContent): void {
  if (content.ref !== 'page') return
  if (content.meta.role === 'home' || content.meta.role === 'not-found') {
    content.locale.slug = ''
  }
}

export function slugFromNodeTitle(
  title: string,
  pageRole: string | null | undefined,
  nodeId?: string,
): string {
  if (pageRole === 'home' || pageRole === 'not-found') return ''
  const fromTitle = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  if (fromTitle) return fromTitle
  if (nodeId) return `content-${nodeId.replace(/-/g, '').slice(0, 12)}`
  return ''
}

export function prefixFromNodeTitle(title: string, nodeId: string, metaPrefix?: unknown): string {
  if (typeof metaPrefix === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(metaPrefix)) return metaPrefix
  const fromTitle = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  if (fromTitle && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(fromTitle)) return fromTitle
  return `list-${nodeId.replace(/-/g, '').slice(0, 12)}`
}
