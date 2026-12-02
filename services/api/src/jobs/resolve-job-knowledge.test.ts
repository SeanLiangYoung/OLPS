import { describe, expect, it } from 'vitest'
import {
  buildJobKnowledgeQuery,
  resolveJobKnowledgeBySearch,
  resolveJobKnowledgeForGeneration,
  type JobKnowledgeBundle,
} from './resolve-job-knowledge.js'
import type { PlannedKnowledgeQuery } from './plan-knowledge-queries.js'

describe('buildJobKnowledgeQuery', () => {
  it('拼接标题与要求', () => {
    expect(buildJobKnowledgeQuery({ title: 'Home', requirements: '强调柴油机' })).toBe(
      'Home\n强调柴油机',
    )
  })
})

describe('resolveJobKnowledgeBySearch', () => {
  it('规划无 query 时返回空包且不调用 search', async () => {
    const searchCalls: unknown[] = []
    const bundle = await resolveJobKnowledgeBySearch({
      context: {} as never,
      siteId: 'site',
      title: 'Home',
      requirements: '柴油机',
      planQueries: async () => [],
      search: async (...args) => {
        searchCalls.push(args)
        return []
      },
    })
    expect(searchCalls).toEqual([])
    expect(bundle).toEqual({ knowledge: [], knowledgeAssets: [], assetOwnership: {} })
  })

  it('按规划 query 调用知识库 search；无命中时返回空包', async () => {
    const planned: PlannedKnowledgeQuery[] = [{ query: 'Weichai' }, { query: '发电机' }]
    const queries: string[] = []
    const bundle = await resolveJobKnowledgeBySearch({
      context: {} as never,
      siteId: 'site-1',
      title: 'Weichai',
      requirements: '发电机',
      planQueries: async () => planned,
      search: async (_siteId, input) => {
        queries.push(input.query)
        return []
      },
    })
    expect(queries).toEqual(['Weichai', '发电机'])
    expect(bundle.knowledge).toEqual([])
    expect(bundle.knowledgeAssets).toEqual([])
  })

  it('检索失败时向上抛出', async () => {
    await expect(
      resolveJobKnowledgeBySearch({
        context: {} as never,
        siteId: 'site-1',
        title: 'Weichai',
        requirements: '发电机',
        planQueries: async () => [{ query: 'Weichai' }],
        search: async () => {
          throw new Error('search down')
        },
      }),
    ).rejects.toThrow('search down')
  })
})

describe('resolveJobKnowledgeForGeneration', () => {
  it('显式资料包原样返回，不发起检索', async () => {
    const explicitBundle: JobKnowledgeBundle = {
      knowledge: [
        { documentId: 'a', title: 'Weichai 600kva', content: 'weichai diesel' },
        { documentId: 'b', title: 'Company overview', content: 'about us' },
      ],
      knowledgeAssets: [],
      assetOwnership: { a: [], b: [] },
    }
    const searchCalls: unknown[] = []
    const bundle = await resolveJobKnowledgeForGeneration({
      context: {} as never,
      siteId: 'site',
      title: 'Weichai product',
      requirements: 'weichai diesel',
      explicitBundle,
      search: async (...args) => {
        searchCalls.push(args)
        return []
      },
      planQueries: async () => [{ query: 'should-not-run' }],
    })
    expect(searchCalls).toEqual([])
    expect(bundle.knowledge.map((document) => document.documentId)).toEqual(['a', 'b'])
  })
})
