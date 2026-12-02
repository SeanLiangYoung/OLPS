import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { createContent } from '../content-sandbox.js'
import { latestByContent } from '../page-scoring/store.js'
import { withCmsContentSite } from '../test-support/cms-content-fixture.js'
import { readJobEvents } from './events.js'
import { runCmsJob, submitCmsJob } from './runner.js'

// Windows 沙箱路径较深时，为子进程 Git 注入 longpaths，避免 Filename too long
process.env.GIT_CONFIG_COUNT = '1'
process.env.GIT_CONFIG_KEY_0 = 'core.longpaths'
process.env.GIT_CONFIG_VALUE_0 = 'true'

async function createScoreablePage(
  context: Parameters<Parameters<typeof withCmsContentSite>[0]>[0],
  title: string,
) {
  const now = new Date().toISOString()
  const pageId = randomUUID()
  const created = await createContent(context, {
    ref: 'page',
    meta: {
      schemaVersion: 1,
      pageId,
      role: null,
      template: 'page',
      status: 'draft',
      createdAt: now,
      updatedAt: now,
    },
    locale: {
      schemaVersion: 1,
      locale: 'en',
      slug: `score-nodes-${pageId}`,
      title,
      summary: 'Compact excavators for contractors',
      cover: null,
      seo: {
        title,
        description: 'Compact excavators with specs, cases, and quote form for contractors',
        ogImage: null,
      },
      blocks: [
        {
          id: randomUUID(),
          type: 'core/heading',
          props: { text: title, level: 1 },
          children: [],
        },
        {
          id: randomUUID(),
          type: 'core/html',
          props: {
            html: '<p>Our company supplies compact excavators for rental fleets and contractors.</p><p>Contact sales@example.com to request a quote.</p>',
          },
          children: [],
        },
      ],
      sourceHash: null,
      updatedAt: now,
    },
  })
  return { pageId, revision: created.revision }
}

it('score_nodes 对 2 个 node 强制重跑评分并写出 manual_rescore 报告；空 nodes 校验失败；缺失内容 node_failed', () =>
  withCmsContentSite(async (context) => {
    await expect(
      submitCmsJob(context, 'score_nodes', { draftId: context.draftId, locale: 'en', nodes: [] }, 'empty-nodes'),
    ).rejects.toThrow('VALIDATION_FAILED')

    const first = await createScoreablePage(context, 'Industrial mini excavator for construction buyers')
    const second = await createScoreablePage(context, 'Heavy duty excavator rental for site managers')
    const missingId = randomUUID()

    const request = {
      draftId: context.draftId,
      locale: 'en',
      nodes: [
        { nodeId: first.pageId, ref: 'page' as const, title: 'A', requirements: '' },
        { nodeId: second.pageId, ref: 'page' as const, title: 'B', requirements: '' },
        { nodeId: missingId, ref: 'page' as const, title: 'Missing', requirements: '' },
      ],
    }
    const job = await submitCmsJob(context, 'score_nodes', request, 'score-two-nodes')
    expect(job.type).toBe('score_nodes')
    expect(job.status).toBe('queued')

    await runCmsJob(context, job.jobId)

    const stored = (await context.database.query('SELECT status, error, result FROM jobs WHERE job_id=$1', [job.jobId])).rows[0]
    expect(stored.status).toBe('failed')

    const events = await readJobEvents(context.database, job.jobId, 0)
    const types = events.map((event) => event.type)
    expect(types).toContain('job_started')
    expect(types.filter((type) => type === 'node_started')).toHaveLength(3)
    expect(types.filter((type) => type === 'node_completed')).toHaveLength(2)
    expect(types.filter((type) => type === 'node_failed')).toHaveLength(1)
    expect(types).toContain('job_failed')

    const failedEvent = events.find((event) => event.type === 'node_failed')
    expect(failedEvent?.payload).toMatchObject({ nodeId: missingId, code: 'NOT_FOUND' })
    expect(typeof failedEvent?.payload.error).toBe('string')
    expect(String(failedEvent?.payload.error).length).toBeGreaterThan(0)

    const jobFailed = events.find((event) => event.type === 'job_failed')
    expect(jobFailed?.payload).toMatchObject({
      code: 'VALIDATION_FAILED',
      error: expect.any(String),
      details: {
        failures: expect.arrayContaining([
          expect.objectContaining({ nodeId: missingId, error: expect.any(String) }),
        ]),
      },
    })
    expect(String(jobFailed?.payload.error)).not.toBe('VALIDATION_FAILED')

    const reportA = await latestByContent(context.draftId, 'page', first.pageId, 'en', context.database)
    const reportB = await latestByContent(context.draftId, 'page', second.pageId, 'en', context.database)
    expect(reportA).toMatchObject({
      status: 'completed',
      trigger: 'manual_rescore',
      revision: first.revision,
      contentId: first.pageId,
    })
    expect(reportB).toMatchObject({
      status: 'completed',
      trigger: 'manual_rescore',
      revision: second.revision,
      contentId: second.pageId,
    })
    expect(typeof reportA?.score).toBe('number')
    expect(typeof reportB?.score).toBe('number')
    expect(reportA?.reportId).not.toBe(reportB?.reportId)
  }),
120000)
