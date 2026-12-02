import { describe, expect, it } from 'vitest'
import {
  blockContentPreview,
  blockSelectLabel,
  blockTypeLabel,
  plainPreview,
} from './cms-block-labels'

describe('plainPreview', () => {
  it('去掉 HTML 并截断过长文本', () => {
    expect(plainPreview('<p>Welcome to your new site.</p>')).toBe('Welcome to your new site.')
    expect(plainPreview('a'.repeat(40))).toBe(`${'a'.repeat(28)}…`)
  })
})

describe('blockTypeLabel', () => {
  it('已知类型返回中文名，未知类型用路径末段', () => {
    expect(blockTypeLabel('core/html')).toBe('正文区域')
    expect(blockTypeLabel('theme/hero')).toBe('首屏')
    expect(blockTypeLabel('plugin/inquiry-form/form')).toBe('询盘表单')
    expect(blockTypeLabel('theme/custom-banner')).toBe('custom-banner')
  })
})

describe('blockContentPreview', () => {
  it('优先取 heading / title / html 等字段', () => {
    expect(blockContentPreview({ heading: 'Build faster' })).toBe('Build faster')
    expect(blockContentPreview({ html: '<p>Hello world</p>' })).toBe('Hello world')
    expect(blockContentPreview({})).toBe('')
  })
})

describe('blockSelectLabel', () => {
  it('带序号、类型与预览，同类也可区分', () => {
    expect(
      blockSelectLabel({ type: 'theme/hero', props: { heading: 'Welcome' } }, 0),
    ).toBe('1. 首屏 · Welcome')
    expect(blockSelectLabel({ type: 'core/html', props: {} }, 2)).toBe('3. 正文区域')
    expect(
      blockSelectLabel({ type: 'theme/unknown-x', props: { title: 'Alpha' } }, 4),
    ).toBe('5. unknown-x · Alpha')
  })
})
