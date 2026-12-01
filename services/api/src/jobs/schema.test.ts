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
