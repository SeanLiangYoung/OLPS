import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { createContent, saveContent, saveContentBatch } from '../content-sandbox.js'
import { withCmsContentSite } from '../test-support/cms-content-fixture.js'
import { latestByContent } from './store.js'

function buildPage(pageId: string, title: string, slug: string) {
  const now = new Date().toISOString()
  return {
    ref: 'page' as const,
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
      slug,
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
  }
}

async function waitForScoreReport(
  context: { draftId: string; database: import('pg').Pool },
  contentId: string,
  revision: string,
) {
  await expect
    .poll(
      async () => {
        const report = await latestByContent(context.draftId, 'page', contentId, 'en', context.database)
        if (!report) return null
        if (report.revision !== revision) return null
        if (report.status !== 'completed' && report.status !== 'failed') return null
        return report.status
      },
      { timeout: 120000, interval: 200 },
    )
    .toMatch(/^(completed|failed)$/)
  const report = await latestByContent(context.draftId, 'page', contentId, 'en', context.database)
  expect(report).toMatchObject({
    revision,
    trigger: 'content_save',
  })
  expect(report?.status === 'completed' || report?.status === 'failed').toBe(true)
  return report!
}

it('createContent / saveContent / saveContentBatch 成功后自动触发 content_save 评分', () =>
  withCmsContentSite(async (context) => {
    const pageId = randomUUID()
    const created = await createContent(
      context,
      buildPage(pageId, 'Industrial mini excavator for construction buyers', `score-create-${pageId}`),
    )
    const afterCreate = await waitForScoreReport(context, pageId, created.revision)
    expect(afterCreate.reportId).toMatch(/^psr_/)

    const changed = structuredClone(created.content)
    changed.locale.title = 'Updated industrial mini excavator for buyers'
    changed.locale.seo = {
      ...(changed.locale.seo as Record<string, unknown>),
      title: changed.locale.title,
    }
    const saved = await saveContent(context, pageId, changed, created.revision)
    expect(saved.revision).not.toBe(created.revision)
    const afterSave = await waitForScoreReport(context, pageId, saved.revision)
    expect(afterSave.reportId).not.toBe(afterCreate.reportId)
    expect(afterSave.trigger).toBe('content_save')

    const batchPageId = randomUUID()
    const batchContent = buildPage(
      batchPageId,
      'Batch industrial excavator landing for contractors',
      `score-batch-${batchPageId}`,
    )
    const [batched] = await saveContentBatch(context, [{ content: batchContent, revision: null }])
    const afterBatch = await waitForScoreReport(context, batchPageId, batched.revision)
    expect(afterBatch.reportId).toMatch(/^psr_/)
    expect(afterBatch.trigger).toBe('content_save')
  }),
300000)
