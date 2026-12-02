import type { SiteModel } from '@olps/render'
import { renderTarget, type RenderTargetRef } from '@olps/render'
import { scorePhase1Audit } from '@olps/page-scoring'
import { loadWorkspace } from '@olps/site-builder'
import type { ContentContext } from '../content-sandbox.js'
import { buildPhase1AuditInput, reportFieldsFromPhase1Result } from './adapt-phase1-input.js'
import {
  insertQueued,
  markCompleted,
  markFailed,
  markRunning,
  type PageScoreTrigger,
} from './store.js'

export type RunPageScoreInput = {
  draftId: string
  userId: string
  ref: string
  contentId: string
  locale: string
  revision: string
  trigger: PageScoreTrigger
  /** 已有 queued 行时可传入；否则 insertQueued */
  reportId?: string
}

export type RunPageScoreResult =
  | { reportId: string; status: 'completed' | 'skipped' }
  | { reportId: string; status: 'failed'; error: string }

type ContentLocaleView = {
  title: string
  seo: { title: string; description: string }
}

export async function runPageScore(
  context: ContentContext,
  input: RunPageScoreInput,
): Promise<RunPageScoreResult> {
  if (input.trigger === 'content_save') {
    const existingId = await findCompletedReportId(
      context,
      input.draftId,
      input.ref,
      input.contentId,
      input.locale,
      input.revision,
    )
    if (existingId) {
      return { reportId: existingId, status: 'skipped' }
    }
  }

  const reportId =
    input.reportId ??
    (await insertQueued(
      {
        draftId: input.draftId,
        ref: input.ref,
        contentId: input.contentId,
        locale: input.locale,
        revision: input.revision,
        trigger: input.trigger,
      },
      context.database,
    ))

  try {
    await markRunning(reportId, context.database)
    const loaded = await loadWorkspace(context.workspace.getState().workspacePath)
    const resolved = resolveScoreTarget(loaded.model, input.ref, input.contentId, input.locale)
    const html = await renderTarget(loaded.model, resolved.target, input.locale, {
      reader: loaded.reader,
      mode: 'preview',
    })
    const auditInput = buildPhase1AuditInput({
      html,
      title: resolved.localeView.seo.title.trim() || resolved.localeView.title,
      metaDescription: resolved.localeView.seo.description,
      companyName: loaded.model.settings.company.name,
      siteUrl: loaded.model.settings.siteUrl,
      locale: input.locale,
    })
    const fields = reportFieldsFromPhase1Result(scorePhase1Audit(auditInput))
    await markCompleted(reportId, fields, context.database)
    return { reportId, status: 'completed' }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    try {
      await markFailed(reportId, message, context.database)
    } catch {
      // 报告行写入失败时仍向调用方返回 failed，由调用方记录日志
    }
    return { reportId, status: 'failed', error: message }
  }
}

async function findCompletedReportId(
  context: ContentContext,
  draftId: string,
  ref: string,
  contentId: string,
  locale: string,
  revision: string,
): Promise<string | null> {
  const result = await context.database.query(
    `SELECT report_id
     FROM page_score_reports
     WHERE draft_id=$1 AND ref=$2 AND content_id=$3 AND locale=$4 AND revision=$5 AND status='completed'
     ORDER BY created_at DESC
     LIMIT 1`,
    [draftId, ref, contentId, locale, revision],
  )
  if (!result.rowCount) return null
  return String(result.rows[0].report_id)
}

function resolveScoreTarget(
  model: SiteModel,
  ref: string,
  contentId: string,
  locale: string,
): { target: RenderTargetRef; localeView: ContentLocaleView } {
  if (ref === 'page') {
    const page = model.pages.find((entry) => entry.meta.pageId === contentId)
    if (!page) throw new Error(`page 不存在: ${contentId}`)
    return {
      target: { kind: 'page', pageId: contentId },
      localeView: requireLocale(page.locales[locale], `page:${contentId}`, locale),
    }
  }
  if (ref === 'collection') {
    const collection = model.collections.find((entry) => entry.definition.collectionId === contentId)
    if (!collection) throw new Error(`collection 不存在: ${contentId}`)
    return {
      target: { kind: 'collection', collectionId: contentId },
      localeView: requireLocale(collection.indexLocales[locale], `collection:${contentId}`, locale),
    }
  }
  if (ref === 'group') {
    for (const collection of model.collections) {
      const group = collection.groups.find((entry) => entry.meta.groupId === contentId)
      if (!group) continue
      return {
        target: { kind: 'group', collectionId: collection.definition.collectionId, groupId: contentId },
        localeView: requireLocale(group.locales[locale], `group:${contentId}`, locale),
      }
    }
    throw new Error(`group 不存在: ${contentId}`)
  }
  if (ref === 'item') {
    for (const collection of model.collections) {
      const item = collection.items.find((entry) => entry.meta.itemId === contentId)
      if (!item) continue
      return {
        target: { kind: 'item', collectionId: collection.definition.collectionId, itemId: contentId },
        localeView: requireLocale(item.locales[locale], `item:${contentId}`, locale),
      }
    }
    throw new Error(`item 不存在: ${contentId}`)
  }
  throw new Error(`不支持的 content ref: ${ref}`)
}

function requireLocale(
  file: { title: string; seo: { title: string; description: string } } | undefined,
  label: string,
  locale: string,
): ContentLocaleView {
  if (!file) throw new Error(`${label} 缺少语言 ${locale}`)
  return {
    title: file.title,
    seo: { title: file.seo.title, description: file.seo.description },
  }
}
