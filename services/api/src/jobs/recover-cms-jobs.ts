import { pool } from '../db.js'
import { fetchDraftRow, openDraftWorkspaceFromRow } from '../draft-preview-support.js'
import { appendJobEvent } from './events.js'
import { runCmsJob } from './runner.js'

const interrupted = {
  code: 'INTERNAL_ERROR',
  error: '服务已重新启动，生成任务中断，请重新开始',
  details: {},
} as const

/** 进程重启后：中断的 running 标记失败，queued 重新执行 */
export async function recoverCmsJobsOnStartup(): Promise<void> {
  const running = await pool.query(
    `UPDATE jobs
     SET status='failed', error=$1, result=$2, updated_at=NOW()
     WHERE status='running'
     RETURNING job_id`,
    [interrupted.error, interrupted],
  )
  for (const row of running.rows) {
    await appendJobEvent(pool, row.job_id, 'job_failed', { ...interrupted })
  }

  const queued = await pool.query(
    `SELECT job_id, user_id, draft_id FROM jobs WHERE status='queued' ORDER BY created_at ASC`,
  )
  for (const row of queued.rows) {
    try {
      const workspace = await openDraftWorkspaceFromRow(await fetchDraftRow(row.draft_id))
      const context = {
        userId: String(row.user_id),
        draftId: String(row.draft_id),
        database: pool,
        workspace,
      }
      void runCmsJob(context, String(row.job_id)).catch((error) => console.error(error))
    } catch (error) {
      console.error(error)
      const failed = {
        code: 'INTERNAL_ERROR',
        error: error instanceof Error ? error.message : String(error),
        details: {},
      }
      await pool.query(
        `UPDATE jobs SET status='failed', error=$2, result=$3, updated_at=NOW() WHERE job_id=$1 AND status='queued'`,
        [row.job_id, failed.error, failed],
      )
      await appendJobEvent(pool, String(row.job_id), 'job_failed', failed)
    }
  }
}
