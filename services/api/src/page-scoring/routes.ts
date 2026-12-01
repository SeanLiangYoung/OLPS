import { Hono } from 'hono'
import { z } from 'zod'
import { getAuthUser, requireAuth, type AuthVariables } from '../auth-middleware.js'
import { pool } from '../db.js'
import { ContentError } from '../content-sandbox.js'
import { resourceErrorResponse } from '../managed-resource-context.js'
import { latestByContent, listLatestForDraft } from './store.js'

export const pageScoreRoutes = new Hono<{ Variables: AuthVariables }>()

async function assertDraftOwner(draftId: string, userId: string): Promise<void> {
  const access = await pool.query('SELECT 1 FROM draft_owners WHERE draft_id=$1 AND user_id=$2', [draftId, userId])
  if (!access.rowCount) throw new ContentError('FORBIDDEN')
}

function requireLocale(raw: string | undefined): string {
  return z.string().min(1).parse(raw)
}

pageScoreRoutes.get('/drafts/:draftId/content-scores', requireAuth, async (c) => {
  try {
    const draftId = c.req.param('draftId')!
    await assertDraftOwner(draftId, getAuthUser(c).userId)
    const locale = requireLocale(c.req.query('locale'))
    const items = await listLatestForDraft(draftId, locale)
    return c.json({ items })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return c.json({ error: 'locale 参数无效', code: 'VALIDATION_FAILED', details: { issues: error.issues } }, 400)
    }
    return resourceErrorResponse(error, c)
  }
})

pageScoreRoutes.get('/drafts/:draftId/content/:ref/:id/score-report', requireAuth, async (c) => {
  try {
    const draftId = c.req.param('draftId')!
    await assertDraftOwner(draftId, getAuthUser(c).userId)
    const locale = requireLocale(c.req.query('locale'))
    const report = await latestByContent(draftId, c.req.param('ref')!, c.req.param('id')!, locale)
    if (!report) return c.json({ error: '评分报告不存在', code: 'NOT_FOUND' }, 404)
    return c.json(report)
  } catch (error) {
    if (error instanceof z.ZodError) {
      return c.json({ error: 'locale 参数无效', code: 'VALIDATION_FAILED', details: { issues: error.issues } }, 400)
    }
    return resourceErrorResponse(error, c)
  }
})
