import { describe, expect, it } from 'vitest'
import {
  breakdownDimensions,
  formatPageScore,
  indexPageScoresByContent,
  pageScoreInFlight,
  pageScoreLookupKey,
  scoreBadgeType,
  summaryHeadline,
  summaryTopIssues,
  urgencyDotColor,
  urgencyLabel,
  type PageScoreListItem,
} from './page-score-display'

function listItem(overrides: Partial<PageScoreListItem> = {}): PageScoreListItem {
  return {
    reportId: 'psr_1',
    ref: 'page',
    contentId: 'home',
    locale: 'zh-CN',
    revision: 'rev_1',
    status: 'completed',
    score: 72,
    urgency: 'medium',
    grade: 'B',
    trigger: 'content_save',
    error: null,
    createdAt: '2026-03-01T08:00:00.000Z',
    completedAt: '2026-03-01T08:00:12.000Z',
    ...overrides,
  }
}

describe('urgencyDotColor', () => {
  it('无报告时返回灰色', () => {
    expect(urgencyDotColor(null)).toBe('#c0c4cc')
    expect(urgencyDotColor(undefined)).toBe('#c0c4cc')
  })

  it('critical 与 high 返回红色', () => {
    expect(urgencyDotColor('critical')).toBe('#f56c6c')
    expect(urgencyDotColor('high')).toBe('#f56c6c')
  })

  it('medium 返回黄色', () => {
    expect(urgencyDotColor('medium')).toBe('#e6a23c')
  })

  it('low 返回绿色', () => {
    expect(urgencyDotColor('low')).toBe('#67c23a')
  })
})

describe('scoreBadgeType', () => {
  it('无分数时返回 info', () => {
    expect(scoreBadgeType(null)).toBe('info')
    expect(scoreBadgeType(undefined)).toBe('info')
  })

  it('分数映射到 Element Plus tag type', () => {
    expect(scoreBadgeType(80)).toBe('success')
    expect(scoreBadgeType(95)).toBe('success')
    expect(scoreBadgeType(65)).toBe('primary')
    expect(scoreBadgeType(79.9)).toBe('primary')
    expect(scoreBadgeType(50)).toBe('warning')
    expect(scoreBadgeType(64.9)).toBe('warning')
    expect(scoreBadgeType(49.9)).toBe('danger')
    expect(scoreBadgeType(0)).toBe('danger')
  })
})

describe('page score helpers', () => {
  it('按 ref+contentId 建立索引', () => {
    const map = indexPageScoresByContent([
      listItem({ contentId: 'home', score: 80 }),
      listItem({ ref: 'item', contentId: 'news-1', score: 55 }),
    ])
    expect(map.get(pageScoreLookupKey('page', 'home'))?.score).toBe(80)
    expect(map.get(pageScoreLookupKey('item', 'news-1'))?.score).toBe(55)
  })

  it('queued 或 running 判定为进行中', () => {
    expect(pageScoreInFlight([listItem({ status: 'completed' })])).toBe(false)
    expect(pageScoreInFlight([listItem({ status: 'queued' })])).toBe(true)
    expect(pageScoreInFlight([listItem({ status: 'running' })])).toBe(true)
  })

  it('格式化分数与 urgency 文案', () => {
    expect(formatPageScore(80)).toBe('80')
    expect(formatPageScore(72.5)).toBe('72.5')
    expect(formatPageScore(null)).toBe('—')
    expect(urgencyLabel('critical')).toBe('紧急')
    expect(urgencyLabel(null)).toBe('—')
  })

  it('读取 summary headline / topIssues 与 breakdown dimensions', () => {
    expect(summaryHeadline({ headline: '结构可用' })).toBe('结构可用')
    expect(summaryHeadline({ urgencyLabel: '中等紧急' })).toBe('中等紧急')
    expect(summaryTopIssues({ topIssues: ['cta_missing', ''] })).toEqual(['cta_missing'])
    expect(
      breakdownDimensions({
        dimensions: [{ key: 'content', label: '内容', score: 40, maxScore: 50 }],
      }),
    ).toEqual([{ key: 'content', label: '内容', score: 40, maxScore: 50 }])
  })
})
