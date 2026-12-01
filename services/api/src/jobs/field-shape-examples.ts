/** 按 field.type 给出可塞进 LLM prompt 的 props 形状示例 */
export const fieldShapeExamples: Record<string, unknown> = {
  text: '示例短文本',
  richtext: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: '示例段落' }],
      },
    ],
  },
  number: 1,
  boolean: true,
  select: 'option-value',
  date: '2026-01-01',
  color: '#336699',
  // link / media 各给两种合法形态，供模型对照选择
  link: {
    external: { kind: 'external', url: 'https://example.com', newWindow: true },
    internal: { kind: 'internal', target: { ref: 'page', id: 'home' } },
  },
  // 占位字符串故意带 <>，避免模型当成可提交的真实 id
  media: {
    mediaId: { mediaId: '<mediaId from draft media library>' },
    assetId: { assetId: '<assetId from knowledgeAssets>' },
  },
  mediaList: [
    { mediaId: '<mediaId from draft media library>' },
    { assetId: '<assetId from knowledgeAssets>' },
  ],
  reference: { ref: 'item', id: 'item-example-id' },
  table: [{ label: '列值', value: 1 }],
  list: [{ text: '列表项' }],
}

/** 返回当前区块各字段的示例 props 片段，键为 field.key */
export function shapeExamplesForFields(
  fields: Array<{ key: string; type: string }>,
): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(fieldShapeExamples, field.type)) {
      result[field.key] = fieldShapeExamples[field.type]
    }
  }
  return result
}
