import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { createContent } from '../content-sandbox.js'
import { withCmsContentSite } from '../test-support/cms-content-fixture.js'
import { insertQueued, latestByContent } from './store.js'
import { runPageScore } from './run-page-score.js'

it('runPageScore 对真实草稿页面完成评分，同 revision content_save 跳过，失败写入 failed', () =>
  withCmsContentSite(async (context) => {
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
        slug: `score-${pageId}`,
        title: 'Industrial mini excavator for construction buyers',
        summary: 'Compact excavators for contractors',
        cover: null,
        seo: {
          title: 'Industrial mini excavator for construction buyers',
          description: 'Compact excavators with specs, cases, and quote form for contractors',
          ogImage: null,
        },
        blocks: [
          {
            id: randomUUID(),
            type: 'core/heading',
            props: { text: 'Industrial mini excavator for construction buyers', level: 1 },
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

    const first = await runPageScore(context, {
      draftId: context.draftId,
      userId: context.userId,
      ref: 'page',
      contentId: pageId,
      locale: 'en',
      revision: created.revision,
      trigger: 'content_save',
    })
    expect(first.status).toBe('completed')
    expect(first.reportId).toMatch(/^psr_/)

    const completed = await latestByContent(context.draftId, 'page', pageId, 'en', context.database)
    expect(completed).toMatchObject({
      reportId: first.reportId,
      status: 'completed',
      revision: created.revision,
      trigger: 'content_save',
      error: null,
    })
    expect(typeof completed?.score).toBe('number')
    expect(completed?.breakdown).toBeTruthy()
    expect(completed?.summary).toBeTruthy()
    expect(completed?.ruleVersion).toBeTruthy()
    expect(completed?.urgency).toMatch(/^(critical|high|medium|low)$/)
    expect(completed?.grade).toBeTruthy()

    const countAfterFirst = Number(
      (await context.database.query('SELECT count(*)::int AS n FROM page_score_reports WHERE draft_id=$1 AND content_id=$2', [
        context.draftId,
        pageId,
      ])).rows[0].n,
    )
    expect(countAfterFirst).toBe(1)

    const skipped = await runPageScore(context, {
      draftId: context.draftId,
      userId: context.userId,
      ref: 'page',
      contentId: pageId,
      locale: 'en',
      revision: created.revision,
      trigger: 'content_save',
    })
    expect(skipped).toEqual({ reportId: first.reportId, status: 'skipped' })
    expect(
      Number(
        (await context.database.query('SELECT count(*)::int AS n FROM page_score_reports WHERE draft_id=$1 AND content_id=$2', [
          context.draftId,
          pageId,
        ])).rows[0].n,
      ),
    ).toBe(1)

    const rescore = await runPageScore(context, {
      draftId: context.draftId,
      userId: context.userId,
      ref: 'page',
      contentId: pageId,
      locale: 'en',
      revision: created.revision,
      trigger: 'manual_rescore',
    })
    expect(rescore.status).toBe('completed')
    expect(rescore.reportId).not.toBe(first.reportId)
    const latest = await latestByContent(context.draftId, 'page', pageId, 'en', context.database)
    expect(latest).toMatchObject({
      reportId: rescore.reportId,
      status: 'completed',
      trigger: 'manual_rescore',
      revision: created.revision,
    })
    expect(typeof latest?.score).toBe('number')

    const queuedId = await insertQueued(
      {
        draftId: context.draftId,
        ref: 'page',
        contentId: pageId,
        locale: 'en',
        revision: created.revision,
        trigger: 'manual_rescore',
      },
      context.database,
    )
    const withExisting = await runPageScore(context, {
      draftId: context.draftId,
      userId: context.userId,
      ref: 'page',
      contentId: pageId,
      locale: 'en',
      revision: created.revision,
      trigger: 'manual_rescore',
      reportId: queuedId,
    })
    expect(withExisting).toEqual({ reportId: queuedId, status: 'completed' })

    const missingId = randomUUID()
    const failed = await runPageScore(context, {
      draftId: context.draftId,
      userId: context.userId,
      ref: 'page',
      contentId: missingId,
      locale: 'en',
      revision: 'sha256:missing',
      trigger: 'content_save',
    })
    expect(failed.status).toBe('failed')
    expect(failed.reportId).toMatch(/^psr_/)
    const failedReport = await latestByContent(context.draftId, 'page', missingId, 'en', context.database)
    expect(failedReport).toMatchObject({
      reportId: failed.reportId,
      status: 'failed',
    })
    expect(failedReport?.error).toBeTruthy()
  }),
120000)
