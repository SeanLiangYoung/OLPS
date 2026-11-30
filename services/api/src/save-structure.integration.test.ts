import { randomUUID } from 'node:crypto'
import { afterAll, expect, it } from 'vitest'
import { app } from './app.js'
import { createTestPool, resetTestDatabase } from './test-support/reset-test-db.js'
import { registerUser, requestJson } from './test-support/http.js'

const database = createTestPool()
afterAll(async () => {
  await database.end()
})

async function waitSiteReady(siteId: string, token: string): Promise<void> {
  await expect
    .poll(
      async () => {
        const result = await requestJson(app, 'GET', `/api/sites/${siteId}/initialization`, { token })
        if (result.body.initStatus === 'failed') throw new Error(String(result.body.error))
        return result.body.initStatus
      },
      { timeout: 30_000 },
    )
    .toBe('ready')
}

it('一键保存结构：新建内容为 draft 且 blocks 为空，已存在节点跳过', async () => {
  await resetTestDatabase()
  const owner = await registerUser(app, {
    account: `save-struct-${randomUUID().slice(0, 8)}`,
    password: 'SaveStructure123!',
    name: '保存结构',
  })
  const created = await requestJson(app, 'POST', '/api/sites', {
    token: owner.accessToken,
    body: { name: '结构保存站' },
  })
  expect(created.status).toBe(201)
  const siteId = String((created.body.site as Record<string, unknown>).siteId)
  const draftId = String((created.body.draft as Record<string, unknown>).draftId)
  await waitSiteReady(siteId, owner.accessToken)

  const homeId = '11111111-1111-4111-8111-111111111101'
  const pageId = randomUUID()
  const itemId = randomUUID()
  const productsId = '22222222-2222-4222-8222-222222222202'

  const save = await requestJson(app, 'POST', `/api/drafts/${draftId}/save-structure`, {
    token: owner.accessToken,
    body: {
      locale: 'en',
      nodes: [
        {
          nodeId: homeId,
          ref: 'page',
          title: 'Home',
          requirements: '首页',
          meta: { role: 'home' },
          children: [],
        },
        {
          nodeId: pageId,
          ref: 'page',
          title: 'Custom Landing',
          requirements: '待生成落地页',
          children: [],
        },
        {
          nodeId: productsId,
          ref: 'collection',
          title: 'Products',
          requirements: '产品列表',
          children: [
            {
              nodeId: itemId,
              ref: 'item',
              collectionId: productsId,
              title: 'Generator A',
              requirements: '待生成产品详情',
              children: [],
            },
          ],
        },
      ],
    },
  })
  expect(save.status, JSON.stringify(save.body)).toBe(200)
  expect(save.body.created).toEqual(expect.arrayContaining([pageId, itemId]))
  expect(save.body.skipped).toEqual(expect.arrayContaining([homeId, productsId]))

  const page = await requestJson(app, 'GET', `/api/drafts/${draftId}/content/page/${pageId}?locale=en`, {
    token: owner.accessToken,
  })
  expect(page.status).toBe(200)
  const pageContent = page.body.content as {
    meta: { status: string }
    locale: { blocks: unknown[]; slug: string; title: string }
  }
  expect(pageContent.meta.status).toBe('draft')
  expect(pageContent.locale.blocks).toEqual([])
  expect(pageContent.locale.title).toBe('Custom Landing')
  expect(pageContent.locale.slug).toBe('custom-landing')

  const item = await requestJson(
    app,
    'GET',
    `/api/drafts/${draftId}/content/item/${itemId}?locale=en`,
    { token: owner.accessToken },
  )
  expect(item.status).toBe(200)
  const itemContent = item.body.content as {
    meta: { status: string }
    locale: { blocks: unknown[] }
    collectionId: string
  }
  expect(itemContent.meta.status).toBe('draft')
  expect(itemContent.locale.blocks).toEqual([])
  expect(itemContent.collectionId).toBe(productsId)

  const again = await requestJson(app, 'POST', `/api/drafts/${draftId}/save-structure`, {
    token: owner.accessToken,
    body: {
      locale: 'en',
      nodes: [
        {
          nodeId: pageId,
          ref: 'page',
          title: 'Custom Landing',
          requirements: '再次保存应跳过',
          children: [],
        },
      ],
    },
  })
  expect(again.status).toBe(200)
  expect(again.body.created).toEqual([])
  expect(again.body.skipped).toEqual([pageId])
})
