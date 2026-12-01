import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { ContentError, createContent, readContent, type ManagedContent } from '../content-sandbox.js'
import { withCmsContentSite } from '../test-support/cms-content-fixture.js'
import { appendJobEvent, migrateJobEvents, readJobEvents } from './events.js'
import { contentNodeId, persistGeneratedNode } from './persist-generated-node.js'

process.env.GIT_CONFIG_COUNT = '1'
process.env.GIT_CONFIG_KEY_0 = 'core.longpaths'
process.env.GIT_CONFIG_VALUE_0 = 'true'

async function createEmptyPage(context: Parameters<Parameters<typeof withCmsContentSite>[0]>[0], title: string) {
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
      slug: `persist-${pageId}`,
      title,
      summary: title,
      cover: null,
      seo: { title, description: title, ogImage: null },
      blocks: [],
      sourceHash: null,
      updatedAt: now,
    },
  })
  return { pageId, revision: created.revision, content: created.content }
}

function withHtmlBlock(content: ManagedContent, html: string): ManagedContent {
  const now = new Date().toISOString()
  return {
    ...content,
    meta: { ...content.meta, updatedAt: now },
    locale: {
      ...content.locale,
      blocks: [
        {
          id: randomUUID(),
          type: 'core/html',
          props: { html },
          children: [],
        },
      ],
      updatedAt: now,
    },
  }
}

it('A 立即写入并发 node_completed 后，B 在 persist 阶段失败时 A 保留、B 未改写', () =>
  withCmsContentSite(async (context) => {
    const client = await context.database.connect()
    try {
      await migrateJobEvents(client)
    } finally {
      client.release()
    }

    const siteId = String(
      (await context.database.query('SELECT site_id FROM site_drafts WHERE draft_id=$1', [context.draftId]))
        .rows[0].site_id,
    )
    const jobId = randomUUID()
    await context.database.query(
      "INSERT INTO jobs(job_id,user_id,draft_id,site_id,type,status,request,created_at,updated_at) VALUES($1,$2,$3,$4,'generate_nodes','running','{}',NOW(),NOW())",
      [jobId, context.userId, context.draftId, siteId],
    )

    const pageA = await createEmptyPage(context, 'Persist Node A')
    const pageB = await createEmptyPage(context, 'Persist Node B')
    const initialB = await readContent(context, 'page', pageB.pageId, 'en')

    await appendJobEvent(context.database, jobId, 'node_started', { nodeId: pageA.pageId })
    const writtenA = await persistGeneratedNode(context, {
      jobId,
      siteId,
      content: withHtmlBlock(pageA.content, '<p>Node A persisted immediately.</p>'),
      revision: pageA.revision,
    })
    expect(contentNodeId(writtenA.content)).toBe(pageA.pageId)

    const afterA = await readContent(context, 'page', pageA.pageId, 'en')
    expect(afterA.content.locale.blocks).toEqual(writtenA.content.locale.blocks)
    expect((afterA.content.locale.blocks as Array<{ props: { html: string } }>)[0]?.props.html).toContain(
      'Node A persisted immediately',
    )

    const eventsAfterA = await readJobEvents(context.database, jobId, 0)
    expect(eventsAfterA.some((event) => event.type === 'node_completed' && event.payload.nodeId === pageA.pageId)).toBe(
      true,
    )

    await appendJobEvent(context.database, jobId, 'node_started', { nodeId: pageB.pageId })
    let persistBError: unknown
    try {
      await persistGeneratedNode(context, {
        jobId,
        siteId,
        content: withHtmlBlock(pageB.content, '<p>Node B should not persist.</p>'),
        revision: 'stale-revision-for-conflict',
      })
    } catch (error) {
      persistBError = error
      await appendJobEvent(context.database, jobId, 'node_failed', {
        nodeId: pageB.pageId,
        code: error instanceof ContentError ? error.code : 'VALIDATION_FAILED',
        error: error instanceof Error ? error.message : String(error),
      })
    }
    expect(persistBError).toBeInstanceOf(ContentError)
    expect((persistBError as ContentError).code).toBe('REVISION_CONFLICT')

    const afterB = await readContent(context, 'page', pageB.pageId, 'en')
    expect(afterB.content.locale.blocks).toEqual(initialB.content.locale.blocks)
    expect(afterB.revision).toBe(initialB.revision)

    const stillA = await readContent(context, 'page', pageA.pageId, 'en')
    expect((stillA.content.locale.blocks as Array<{ props: { html: string } }>)[0]?.props.html).toContain(
      'Node A persisted immediately',
    )

    const events = await readJobEvents(context.database, jobId, 0)
    const completedA = events.findIndex(
      (event) => event.type === 'node_completed' && event.payload.nodeId === pageA.pageId,
    )
    const failedB = events.findIndex(
      (event) => event.type === 'node_failed' && event.payload.nodeId === pageB.pageId,
    )
    expect(completedA).toBeGreaterThanOrEqual(0)
    expect(failedB).toBeGreaterThan(completedA)
    expect(events.some((event) => event.type === 'node_completed' && event.payload.nodeId === pageB.pageId)).toBe(
      false,
    )
  }),
)
