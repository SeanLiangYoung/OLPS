import { describe, expect, it } from 'vitest'
import { filterSitePages, sortSitePages, type SitePageEntry } from './cmsAllPages'

function entry(
  ref: SitePageEntry['ref'],
  title: string,
  meta: Record<string, unknown> = {},
): SitePageEntry {
  return { ref, meta: { status: 'published', ...meta }, locale: { title } }
}

describe('cmsAllPages', () => {
  it('必备页面按职责顺序排在最前，其后为其他独立页面与内容页', () => {
    const sorted = sortSitePages([
      entry('item', '产品 A'),
      entry('page', '活动页', { role: null }),
      entry('page', 'About', { role: 'about' }),
      entry('collection', '产品'),
      entry('page', 'Home', { role: 'home' }),
      entry('group', '系列'),
    ])
    expect(sorted.map((item) => item.locale.title)).toEqual([
      'Home',
      'About',
      '活动页',
      '产品',
      '系列',
      '产品 A',
    ])
  })

  it('按标题与发布状态筛选', () => {
    const entries = [
      entry('page', 'Home', { role: 'home', status: 'published' }),
      entry('item', '草稿产品', { status: 'draft' }),
      entry('collection', '产品', { status: 'published' }),
    ]
    expect(filterSitePages(entries, { q: '产品' }).map((item) => item.locale.title)).toEqual([
      '草稿产品',
      '产品',
    ])
    expect(filterSitePages(entries, { status: 'draft' }).map((item) => item.locale.title)).toEqual([
      '草稿产品',
    ])
  })
})
