import type { ContentContext, ContentKind } from '../content-sandbox.js'
import { runPageScore } from './run-page-score.js'

export type EnqueuePageScoreAfterContentSaveInput = {
  ref: ContentKind
  contentId: string
  locale: string
  revision: string
}

/** 内容写入事务提交后异步调度评分；失败只写报告，不影响写入结果 */
export function enqueuePageScoreAfterContentSave(
  context: ContentContext,
  input: EnqueuePageScoreAfterContentSaveInput,
): void {
  queueMicrotask(() => {
    void runPageScore(context, {
      draftId: context.draftId,
      userId: context.userId,
      ref: input.ref,
      contentId: input.contentId,
      locale: input.locale,
      revision: input.revision,
      trigger: 'content_save',
    }).catch((error) => {
      console.error(error)
    })
  })
}
