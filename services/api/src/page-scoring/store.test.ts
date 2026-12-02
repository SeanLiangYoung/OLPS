import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { describe, expect, it } from 'vitest'
import { migrateWithClient } from '../db-schema.js'
import {
  insertQueued,
  latestByContent,
  listLatestForDraft,
  markCompleted,
  markFailed,
  markRunning,
} from './store.js'

async function withPageScoreDb(action: (database: pg.Pool, draftId: string) => Promise<void>): Promise<void> {
  const url = process.env.TEST_DATABASE_URL!
  if (!new URL(url).pathname.includes('_test_')) throw new Error('只允许测试数据库')
  const schema = `page_score_store_${randomUUID().replaceAll('-', '')}`
  const admin = new pg.Client({ connectionString: url })
  await admin.connect()
  await admin.query(`CREATE SCHEMA ${schema}`)
  const database = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}` })
  const client = await database.connect()
  let draftId = ''
  try {
    await migrateWithClient(client)
    await client.query("INSERT INTO users VALUES('owner','owner','password','Owner',NOW(),NOW())")
    await client.query("INSERT INTO sites(site_id,name,settings,created_at,updated_at) VALUES('site_1','Site','{}',NOW(),NOW())")
    draftId = randomUUID()
    await client.query(
      "INSERT INTO site_drafts(draft_id,site_id,name,sandbox_id,status,created_at,updated_at) VALUES($1,'site_1','Draft',$2,'active',NOW(),NOW())",
      [draftId, randomUUID()],
    )
    await client.query('INSERT INTO draft_owners(draft_id,user_id,created_at) VALUES($1,$2,NOW())', [draftId, 'owner'])
  } finally {
    client.release()
  }
  try {
    await action(database, draftId)
  } finally {
    await database.end()
    await admin.query(`DROP SCHEMA ${schema} CASCADE`)
    await admin.end()
  }
}

describe('page score store', () => {
  it('insertQueued 写入 queued，状态流转与最新查询正确', async () => {
    await withPageScoreDb(async (database, draftId) => {
      const reportId = await insertQueued(
        {
          draftId,
          ref: 'page',
          contentId: 'home',
          locale: 'zh-CN',
          revision: 'rev_1',
          trigger: 'content_save',
        },
        database,
      )
      expect(reportId).toMatch(/^psr_/)

      const queued = (
        await database.query(
          'SELECT status, score, urgency, grade, summary, breakdown, rule_version, error, completed_at FROM page_score_reports WHERE report_id=$1',
          [reportId],
        )
      ).rows[0]
      expect(queued).toEqual({
        status: 'queued',
        score: null,
        urgency: null,
        grade: null,
        summary: null,
        breakdown: null,
        rule_version: null,
        error: null,
        completed_at: null,
      })

      await markRunning(reportId, database)
      expect((await database.query('SELECT status FROM page_score_reports WHERE report_id=$1', [reportId])).rows[0].status).toBe(
        'running',
      )

      const summary = { headline: '结构可用', topIssues: ['cta_missing'] }
      const breakdown = { structure: 80, conversion: 58, seo: 74 }
      await markCompleted(
        reportId,
        {
          score: 72.5,
          urgency: 'medium',
          grade: 'B',
          summary,
          breakdown,
          ruleVersion: 'page-score@1.0.0',
        },
        database,
      )

      const completed = await latestByContent(draftId, 'page', 'home', 'zh-CN', database)
      expect(completed).toMatchObject({
        reportId,
        draftId,
        ref: 'page',
        contentId: 'home',
        locale: 'zh-CN',
        revision: 'rev_1',
        status: 'completed',
        score: 72.5,
        urgency: 'medium',
        grade: 'B',
        summary,
        breakdown,
        ruleVersion: 'page-score@1.0.0',
        trigger: 'content_save',
        error: null,
      })
      expect(completed?.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
      expect(completed?.completedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)

      const newer = await insertQueued(
        {
          draftId,
          ref: 'page',
          contentId: 'home',
          locale: 'zh-CN',
          revision: 'rev_2',
          trigger: 'manual_rescore',
        },
        database,
      )
      await markFailed(newer, '评分超时', database)
      const failed = await latestByContent(draftId, 'page', 'home', 'zh-CN', database)
      expect(failed).toMatchObject({
        reportId: newer,
        status: 'failed',
        error: '评分超时',
        revision: 'rev_2',
        score: null,
        summary: null,
        breakdown: null,
      })
      expect(failed?.completedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)

      expect(await latestByContent(draftId, 'page', 'missing', 'zh-CN', database)).toBeNull()
    })
  })

  it('listLatestForDraft 每个节点返回最新摘要且不含 summary/breakdown', async () => {
    await withPageScoreDb(async (database, draftId) => {
      const homeOld = await insertQueued(
        {
          draftId,
          ref: 'page',
          contentId: 'home',
          locale: 'zh-CN',
          revision: 'rev_a',
          trigger: 'content_save',
        },
        database,
      )
      await markCompleted(
        homeOld,
        {
          score: 60,
          urgency: 'high',
          grade: 'C',
          summary: { headline: '旧报告' },
          breakdown: { structure: 60 },
          ruleVersion: 'page-score@1.0.0',
        },
        database,
      )

      await new Promise((resolve) => setTimeout(resolve, 20))

      const homeNew = await insertQueued(
        {
          draftId,
          ref: 'page',
          contentId: 'home',
          locale: 'zh-CN',
          revision: 'rev_b',
          trigger: 'manual_rescore',
        },
        database,
      )
      await markCompleted(
        homeNew,
        {
          score: 88,
          urgency: 'low',
          grade: 'A',
          summary: { headline: '新报告' },
          breakdown: { structure: 90 },
          ruleVersion: 'page-score@1.0.0',
        },
        database,
      )

      const about = await insertQueued(
        {
          draftId,
          ref: 'page',
          contentId: 'about',
          locale: 'zh-CN',
          revision: 'rev_c',
          trigger: 'content_save',
        },
        database,
      )
      await insertQueued(
        {
          draftId,
          ref: 'page',
          contentId: 'about',
          locale: 'en',
          revision: 'rev_en',
          trigger: 'content_save',
        },
        database,
      )

      const items = await listLatestForDraft(draftId, 'zh-CN', database)
      expect(items.map((item) => item.contentId).sort()).toEqual(['about', 'home'])
      const home = items.find((item) => item.contentId === 'home')!
      expect(home).toMatchObject({
        reportId: homeNew,
        ref: 'page',
        contentId: 'home',
        locale: 'zh-CN',
        revision: 'rev_b',
        status: 'completed',
        score: 88,
        urgency: 'low',
        grade: 'A',
        trigger: 'manual_rescore',
      })
      expect(home).not.toHaveProperty('summary')
      expect(home).not.toHaveProperty('breakdown')
      expect(home).not.toHaveProperty('ruleVersion')
      expect(home).not.toHaveProperty('draftId')
      expect(home.error).toBeNull()

      const aboutItem = items.find((item) => item.contentId === 'about')!
      expect(aboutItem).toMatchObject({
        reportId: about,
        status: 'queued',
        score: null,
        urgency: null,
        grade: null,
        revision: 'rev_c',
        error: null,
      })
    })
  })
})
