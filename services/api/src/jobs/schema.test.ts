import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { jobRequestSchema, jobTypes } from './schema.js'

it('jobTypes 接受 score_nodes，请求沿用 nodes + draftId + locale', () => {
  expect(jobTypes).toContain('score_nodes')
  const nodeId = randomUUID()
  const parsed = jobRequestSchema.parse({
    draftId: 'draft_test',
    locale: 'en',
    nodes: [
      {
        nodeId,
        ref: 'page',
        title: 'Rescore page',
        requirements: '',
      },
    ],
  })
  expect(parsed.nodes).toHaveLength(1)
  expect(parsed.nodes?.[0]?.nodeId).toBe(nodeId)
  expect(parsed.locale).toBe('en')
})

it('generate_seo 与 score_nodes 相同，请求使用 nodes + draftId + locale', () => {
  expect(jobTypes).toContain('generate_seo')
  const nodeId = randomUUID()
  const parsed = jobRequestSchema.parse({
    draftId: 'draft_test',
    locale: 'en',
    instruction: '突出工业泵关键词',
    nodes: [
      {
        nodeId,
        ref: 'page',
        title: 'Home',
        requirements: '',
      },
    ],
  })
  expect(parsed.nodes).toHaveLength(1)
  expect(parsed.nodes?.[0]?.nodeId).toBe(nodeId)
  expect(parsed.instruction).toBe('突出工业泵关键词')
})
