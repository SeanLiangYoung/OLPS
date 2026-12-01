import { describe, expect, it } from 'vitest'
import { scoreBadgeType, urgencyDotColor } from './page-score-display'

describe('urgencyDotColor', () => {
  it('无报告返回灰色', () => {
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
  it('无分数返回 info', () => {
    expect(scoreBadgeType(null)).toBe('info')
    expect(scoreBadgeType(undefined)).toBe('info')
  })

  it('按分数区间返回徽章类型', () => {
    expect(scoreBadgeType(80)).toBe('success')
    expect(scoreBadgeType(100)).toBe('success')
    expect(scoreBadgeType(65)).toBe('primary')
    expect(scoreBadgeType(79.9)).toBe('primary')
    expect(scoreBadgeType(50)).toBe('warning')
    expect(scoreBadgeType(64.9)).toBe('warning')
    expect(scoreBadgeType(49.9)).toBe('danger')
    expect(scoreBadgeType(0)).toBe('danger')
  })
})
