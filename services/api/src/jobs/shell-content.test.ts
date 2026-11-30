import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { validateSchema } from '@olps/domain'
import { shellContentFromNode } from './shell-content.js'

describe('shellContentFromNode', () => {
  it('创建 draft 空页面，中文标题使用占位 slug', () => {
    const nodeId = randomUUID()
    const content = shellContentFromNode(
      { nodeId, ref: 'page', title: '解决方案介绍', requirements: '待生成' },
      'zh-CN',
    )
    expect(content.meta.status).toBe('draft')
    expect(content.locale.blocks).toEqual([])
    expect(content.locale.slug).toMatch(/^content-[a-f0-9]{12}$/)
    expect(validateSchema('page-meta', content.meta).valid).toBe(true)
    expect(validateSchema('page-locale', content.locale, { pageRole: null }).valid).toBe(true)
  })

  it('home 角色页面 slug 为空', () => {
    const content = shellContentFromNode(
      {
        nodeId: randomUUID(),
        ref: 'page',
        title: 'Home',
        requirements: '',
        meta: { role: 'home' },
      },
      'en',
    )
    expect(content.meta.role).toBe('home')
    expect(content.locale.slug).toBe('')
    expect(validateSchema('page-locale', content.locale, { pageRole: 'home' }).valid).toBe(true)
  })
})
