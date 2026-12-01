export type GenerationNode={nodeId:string;ref:'page'|'collection'|'group'|'item';collectionId?:string;title:string;requirements:string;meta?:Record<string,unknown>;children?:GenerationNode[]}
export const generationLabels={
  extract_basic_info:'提取基本信息',
  propose_site_structure:'规划网站结构',
  generate_nodes:'生成所选内容',
  score_nodes:'重新评分所选内容',
  generate_node:'新建一项内容',
  revise_node:'修改已有内容',
  rewrite_block:'改写内容区域',
  generate_legal_pages:'生成法律说明页面',
  translate_node:'翻译一项内容',
  translate_site:'翻译整个网站',
  translate_strings:'翻译网站固定文字',
  generate_seo:'生成搜索引擎信息',
} as const
export type GenerationType=keyof typeof generationLabels
export const structureOperations=new Set<GenerationType>(['propose_site_structure','generate_nodes','score_nodes'])

/** 按勾选的 nodeId 过滤结构树；未勾选的父节点下，已勾选子节点提升到当前层 */
export function filterSelectedGenerationNodes(
  nodes: GenerationNode[],
  selectedIds: ReadonlySet<string>,
): GenerationNode[] {
  const result: GenerationNode[] = []
  for (const node of nodes) {
    const children = filterSelectedGenerationNodes(node.children ?? [], selectedIds)
    if (selectedIds.has(node.nodeId)) {
      result.push({ ...node, children })
      continue
    }
    result.push(...children)
  }
  return result
}
