import { describe, expect, it } from 'vitest'
import { collaborationSchemaStatements } from './db-schema.js'

function findStatement(fragment: string): string | undefined {
  return collaborationSchemaStatements.find((sql) => sql.includes(fragment))
}

describe('db-schema page_score_reports', () => {
  it('包含 page_score_reports 表定义与必备字段', () => {
    const sql = findStatement('CREATE TABLE IF NOT EXISTS page_score_reports')
    expect(sql).toBeDefined()
    const requiredFragments = [
      'report_id TEXT PRIMARY KEY',
      'draft_id TEXT NOT NULL REFERENCES site_drafts(draft_id) ON DELETE CASCADE',
      'ref TEXT NOT NULL',
      'content_id TEXT NOT NULL',
      'locale TEXT NOT NULL',
      'revision TEXT NOT NULL',
      'status TEXT NOT NULL',
      'score DOUBLE PRECISION',
      'urgency TEXT',
      'grade TEXT',
      'summary JSONB',
      'breakdown JSONB',
      'rule_version TEXT',
      'trigger TEXT NOT NULL',
      'error TEXT',
      'created_at TIMESTAMPTZ NOT NULL',
      'completed_at TIMESTAMPTZ',
    ]
    for (const fragment of requiredFragments) {
      expect(sql).toContain(fragment)
    }
  })

  it('包含按 draft/ref/content/locale/created_at 查询最新报告的索引', () => {
    const sql = findStatement('idx_page_score_reports_latest')
    expect(sql).toBeDefined()
    expect(sql).toContain(
      'CREATE INDEX IF NOT EXISTS idx_page_score_reports_latest ON page_score_reports(draft_id, ref, content_id, locale, created_at DESC)',
    )
  })
})
