import type { ContentContext, ManagedContent } from '../content-sandbox.js'
import { saveContentBatch } from '../content-sandbox.js'
import { promoteKnowledgeAssets } from '../promote-knowledge-assets.js'
import { appendJobEvent } from './events.js'

export function contentNodeId(content: ManagedContent): string {
  return String(content.meta[`${content.ref}Id`])
}

/** 单个节点成功后立即：提升知识库素材 → 写入草稿 → 发出 node_completed（generate_nodes / translate_site） */
export async function persistGeneratedNode(
  context: ContentContext,
  input: {
    jobId: string
    siteId: string
    content: ManagedContent
    revision: string | null
  },
): Promise<{ content: ManagedContent; revision: string }> {
  const promoted = await promoteKnowledgeAssets(context, input.siteId, input.content)
  const [written] = await saveContentBatch(context, [
    { content: promoted, revision: input.revision },
  ])
  await appendJobEvent(context.database, input.jobId, 'node_completed', {
    nodeId: contentNodeId(written.content),
  })
  return written
}
