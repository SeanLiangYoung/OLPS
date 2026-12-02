import { describe, expect, it } from 'vitest'
import { MAX_PLANNED_QUERIES, planKnowledgeQueries } from './plan-knowledge-queries.js'

describe('planKnowledgeQueries', () => {
  it('无要求与现状时不调用模型并返回空列表', async () => {
    let called = false
    const queries = await planKnowledgeQueries({}, async () => {
      called = true
      return { queries: [] }
    })
    expect(called).toBe(false)
    expect(queries).toEqual([])
  })

  it('规范化模型输出：去重、截断、校验 role', async () => {
    const queries = await planKnowledgeQueries(
      { title: 'Home', requirements: '柴油发电机' },
      async () => ({
        queries: [
          { query: '柴油发电机' },
          { query: '柴油发电机' },
          { query: 'x' },
          { query: 'Weichai', role: 'not-a-role' },
          { query: '产品图', role: 'product_image', pathPrefix: 'wiki/sources/' },
          { query: 'extra-1' },
          { query: 'extra-2' },
          { query: 'extra-3' },
          { query: 'extra-4' },
          { query: 'extra-5' },
        ],
      }),
    )
    expect(queries).toHaveLength(MAX_PLANNED_QUERIES)
    expect(queries[0]).toEqual({ query: '柴油发电机' })
    expect(queries.some((item) => item.query === 'Weichai' && item.role === undefined)).toBe(true)
    expect(queries).toContainEqual({
      query: '产品图',
      role: 'product_image',
      pathPrefix: 'wiki/sources/',
    })
  })

  it('模型返回非法 JSON 形状时抛出', async () => {
    await expect(
      planKnowledgeQueries({ title: 'Home' }, async () => ({ hello: 'world' })),
    ).rejects.toThrow('知识库检索规划缺少 queries 数组')
  })
})
