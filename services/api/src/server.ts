import fs from 'node:fs'
import { serve } from '@hono/node-server'
import { appConfig } from './config.js'
import { pool } from './db.js'
import { cmsApp as app } from './cms-app.js'
import { assertCmsReady } from './cms-readiness.js'
import { assertCredentialsKey } from './credentials.js'
import { ensureBuiltinUsers } from './builtin-users.js'
import { resumeCmsInitializations } from './cms-initialization.js'
import { recoverCmsJobsOnStartup } from './jobs/recover-cms-jobs.js'
import { startDailyMarketingSync } from './marketing-scheduler.js'
import { startInquiryDeliveries } from './inquiry-delivery.js'

async function main(): Promise<void> {
  assertCredentialsKey()
  await assertCmsReady(pool)
  await ensureBuiltinUsers(pool)
  fs.mkdirSync(appConfig.publishRoot, { recursive: true })
  fs.mkdirSync(appConfig.previewRoot, { recursive: true })
  fs.mkdirSync(appConfig.sandboxRoot, { recursive: true })
  await recoverCmsJobsOnStartup()
  void resumeCmsInitializations()
  startDailyMarketingSync()
  startInquiryDeliveries()
  const host = process.env.API_HOST?.trim() || '127.0.0.1'
  serve({ fetch: app.fetch, port: appConfig.port, hostname: host }, (info) => {
    console.log(`OLPS API listening on http://${host}:${info.port}`)
  })
}

main().catch(async (error) => {
  console.error(error)
  await pool.end()
  process.exit(1)
})
