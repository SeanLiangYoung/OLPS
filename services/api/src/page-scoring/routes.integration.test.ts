import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { Hono } from 'hono'
import { expect, it } from 'vitest'
import { pool, recreatePool } from '../db.js'
import { migrateWithClient } from '../db-schema.js'
import { createSession, createAccessToken } from '../sessions.js'
import { insertQueued, markCompleted } from './store.js'
import { pageScoreRoutes } from './routes.js'

it('content-scores 与 score-report 校验 locale、权限与最新完整报告', async () => {
  const url = process.env.TEST_DATABASE_URL!
  if (!new URL(url).pathname.includes('_test_')) throw new Error('只允许测试数据库')
  const schema = `page_score_routes_${randomUUID().replaceAll('-', '')}`
  const admin = new pg.Client({ connectionString: url })
  await admin.connect()
  await admin.query(`CREATE SCHEMA ${schema}`)
  const previousSchema = process.env.PG_TEST_SCHEMA
  process.env.PG_TEST_SCHEMA = schema
  recreatePool()
  const client = await pool.connect()
  try {
    await migrateWithClient(client)
    await client.query("INSERT INTO users VALUES('owner','owner','password','Owner',NOW(),NOW())")
    await client.query("INSERT INTO users VALUES('stranger','stranger','password','Stranger',NOW(),NOW())")
    await client.query("INSERT INTO sites(site_id,name,settings,created_at,updated_at) VALUES('site_1','Site','{}',NOW(),NOW())")
    const draftId = randomUUID()
    await client.query(
      "INSERT INTO site_drafts(draft_id,site_id,name,sandbox_id,status,created_at,updated_at) VALUES($1,'site_1','Draft',$2,'active',NOW(),NOW())",
      [draftId, randomUUID()],
    )
    await client.query('INSERT INTO draft_owners(draft_id,user_id,created_at) VALUES($1,$2,NOW())', [draftId, 'owner'])

    const ownerToken = createAccessToken()
    await createSession('owner', ownerToken)
    const strangerToken = createAccessToken()
    await createSession('stranger', strangerToken)

    const reportId = await insertQueued({
      draftId,
      ref: 'page',
      contentId: 'home',
      locale: 'zh-CN',
      revision: 'rev_9f2a',
      trigger: 'content_save',
    })
    const summary = { headline: '结构可用，转化引导不足', topIssues: ['cta_missing', 'heading_hierarchy'] }
    const breakdown = { structure: 80, conversion: 58, seo: 74 }
    await markCompleted(reportId, {
      score: 72.5,
      urgency: 'medium',
      grade: 'B',
      summary,
      breakdown,
      ruleVersion: 'page-score@1.0.0',
    })

    const app = new Hono().route('/api', pageScoreRoutes)
    const auth = (token: string) => ({ Authorization: `Bearer ${token}` })

    const missingLocale = await app.request(`/api/drafts/${draftId}/content-scores`, { headers: auth(ownerToken) })
    expect(missingLocale.status).toBe(400)

    const forbidden = await app.request(`/api/drafts/${draftId}/content-scores?locale=zh-CN`, {
      headers: auth(strangerToken),
    })
    expect(forbidden.status).toBe(403)

    const unauthorized = await app.request(`/api/drafts/${draftId}/content-scores?locale=zh-CN`)
    expect(unauthorized.status).toBe(401)

    const list = await app.request(`/api/drafts/${draftId}/content-scores?locale=zh-CN`, {
      headers: auth(ownerToken),
    })
    expect(list.status, await list.clone().text()).toBe(200)
    const listBody = await list.json()
    expect(listBody.items).toHaveLength(1)
    expect(listBody.items[0]).toMatchObject({
      reportId,
      ref: 'page',
      contentId: 'home',
      locale: 'zh-CN',
      revision: 'rev_9f2a',
      status: 'completed',
      score: 72.5,
      urgency: 'medium',
      grade: 'B',
      trigger: 'content_save',
      error: null,
    })
    expect(listBody.items[0]).not.toHaveProperty('summary')
    expect(listBody.items[0]).not.toHaveProperty('breakdown')

    const missingReport = await app.request(`/api/drafts/${draftId}/content/page/missing/score-report?locale=zh-CN`, {
      headers: auth(ownerToken),
    })
    expect(missingReport.status).toBe(404)

    const detailMissingLocale = await app.request(`/api/drafts/${draftId}/content/page/home/score-report`, {
      headers: auth(ownerToken),
    })
    expect(detailMissingLocale.status).toBe(400)

    const detail = await app.request(`/api/drafts/${draftId}/content/page/home/score-report?locale=zh-CN`, {
      headers: auth(ownerToken),
    })
    expect(detail.status, await detail.clone().text()).toBe(200)
    expect(await detail.json()).toMatchObject({
      reportId,
      draftId,
      ref: 'page',
      contentId: 'home',
      locale: 'zh-CN',
      revision: 'rev_9f2a',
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
  } finally {
    client.release()
    await pool.end()
    if (previousSchema === undefined) delete process.env.PG_TEST_SCHEMA
    else process.env.PG_TEST_SCHEMA = previousSchema
    recreatePool()
    await admin.query(`DROP SCHEMA ${schema} CASCADE`)
    await admin.end()
  }
}, 120000)
