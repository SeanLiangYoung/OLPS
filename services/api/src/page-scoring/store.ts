import { randomUUID } from 'node:crypto'
import type pg from 'pg'
import { pool } from '../db.js'

export type PageScoreTrigger = 'content_save' | 'manual_rescore'
export type PageScoreStatus = 'queued' | 'running' | 'completed' | 'failed'
export type PageScoreUrgency = 'critical' | 'high' | 'medium' | 'low'

export type InsertQueuedInput = {
  draftId: string
  ref: string
  contentId: string
  locale: string
  revision: string
  trigger: PageScoreTrigger
}

export type MarkCompletedFields = {
  score: number
  urgency: PageScoreUrgency
  grade: string
  summary: unknown
  breakdown: unknown
  ruleVersion: string
}

/** 列表摘要：不含 summary / breakdown / ruleVersion / draftId；含 error 供失败态展示 */
export type PageScoreReportListItem = {
  reportId: string
  ref: string
  contentId: string
  locale: string
  revision: string
  status: PageScoreStatus
  score: number | null
  urgency: PageScoreUrgency | null
  grade: string | null
  trigger: PageScoreTrigger
  error: string | null
  createdAt: string
  completedAt: string | null
}

/** 完整报告 */
export type PageScoreReport = PageScoreReportListItem & {
  draftId: string
  summary: unknown | null
  breakdown: unknown | null
  ruleVersion: string | null
}

type Queryable = Pick<pg.Pool, 'query'>

function toIso(value: Date | string | null): string | null {
  if (value == null) return null
  return new Date(value).toISOString()
}

function mapListItem(row: pg.QueryResultRow): PageScoreReportListItem {
  return {
    reportId: String(row.report_id),
    ref: String(row.ref),
    contentId: String(row.content_id),
    locale: String(row.locale),
    revision: String(row.revision),
    status: row.status as PageScoreStatus,
    score: row.score == null ? null : Number(row.score),
    urgency: (row.urgency as PageScoreUrgency | null) ?? null,
    grade: row.grade == null ? null : String(row.grade),
    trigger: row.trigger as PageScoreTrigger,
    error: row.error == null ? null : String(row.error),
    createdAt: toIso(row.created_at)!,
    completedAt: toIso(row.completed_at),
  }
}

function mapReport(row: pg.QueryResultRow): PageScoreReport {
  return {
    ...mapListItem(row),
    draftId: String(row.draft_id),
    summary: row.summary ?? null,
    breakdown: row.breakdown ?? null,
    ruleVersion: row.rule_version == null ? null : String(row.rule_version),
  }
}

export async function insertQueued(input: InsertQueuedInput, database: Queryable = pool): Promise<string> {
  const reportId = `psr_${randomUUID()}`
  await database.query(
    `INSERT INTO page_score_reports(
      report_id, draft_id, ref, content_id, locale, revision, status, trigger, created_at
    ) VALUES ($1,$2,$3,$4,$5,$6,'queued',$7,NOW())`,
    [reportId, input.draftId, input.ref, input.contentId, input.locale, input.revision, input.trigger],
  )
  return reportId
}

export async function markRunning(reportId: string, database: Queryable = pool): Promise<void> {
  const result = await database.query(
    `UPDATE page_score_reports SET status='running' WHERE report_id=$1 RETURNING report_id`,
    [reportId],
  )
  if (!result.rowCount) throw new Error(`page_score_reports 不存在: ${reportId}`)
}

export async function markCompleted(
  reportId: string,
  fields: MarkCompletedFields,
  database: Queryable = pool,
): Promise<void> {
  const result = await database.query(
    `UPDATE page_score_reports SET
      status='completed',
      score=$2,
      urgency=$3,
      grade=$4,
      summary=$5::jsonb,
      breakdown=$6::jsonb,
      rule_version=$7,
      error=NULL,
      completed_at=NOW()
    WHERE report_id=$1
    RETURNING report_id`,
    [
      reportId,
      fields.score,
      fields.urgency,
      fields.grade,
      JSON.stringify(fields.summary),
      JSON.stringify(fields.breakdown),
      fields.ruleVersion,
    ],
  )
  if (!result.rowCount) throw new Error(`page_score_reports 不存在: ${reportId}`)
}

export async function markFailed(reportId: string, error: string, database: Queryable = pool): Promise<void> {
  const result = await database.query(
    `UPDATE page_score_reports SET
      status='failed',
      error=$2,
      completed_at=NOW()
    WHERE report_id=$1
    RETURNING report_id`,
    [reportId, error],
  )
  if (!result.rowCount) throw new Error(`page_score_reports 不存在: ${reportId}`)
}

export async function latestByContent(
  draftId: string,
  ref: string,
  contentId: string,
  locale: string,
  database: Queryable = pool,
): Promise<PageScoreReport | null> {
  const result = await database.query(
    `SELECT *
     FROM page_score_reports
     WHERE draft_id=$1 AND ref=$2 AND content_id=$3 AND locale=$4
     ORDER BY created_at DESC
     LIMIT 1`,
    [draftId, ref, contentId, locale],
  )
  if (!result.rowCount) return null
  return mapReport(result.rows[0])
}

export async function listLatestForDraft(
  draftId: string,
  locale: string,
  database: Queryable = pool,
): Promise<PageScoreReportListItem[]> {
  const result = await database.query(
    `SELECT DISTINCT ON (ref, content_id)
      report_id, ref, content_id, locale, revision, status, score, urgency, grade, trigger, error, created_at, completed_at
     FROM page_score_reports
     WHERE draft_id=$1 AND locale=$2
     ORDER BY ref, content_id, created_at DESC`,
    [draftId, locale],
  )
  return result.rows.map(mapListItem)
}
