export type GenerationNode={nodeId:string;ref:'page'|'collection'|'group'|'item';collectionId?:string;title:string;requirements:string;meta?:Record<string,unknown>;children?:GenerationNode[]}
export const generationLabels={
  extract_basic_info:'提取基本信息',
  propose_site_structure:'规划网站结构',
  generate_nodes:'生成所选内容',
  score_nodes:'生成评分报告',
  generate_node:'创建新页面',
  revise_node:'修改已有内容',
  rewrite_block:'改写内容区域',
  generate_legal_pages:'生成法律说明页面',
  translate_node:'翻译一项内容',
  translate_site:'翻译整个网站',
  generate_seo:'生成搜索引擎信息',
} as const
export type GenerationType=keyof typeof generationLabels
/** 历史 Job 类型展示名（已不再作为可选项） */
export const legacyJobTypeLabels={
  translate_strings:'翻译网站固定文字',
} as const
export function generationJobLabel(type:string):string{
  if(type in generationLabels)return generationLabels[type as GenerationType]
  if(type in legacyJobTypeLabels)return legacyJobTypeLabels[type as keyof typeof legacyJobTypeLabels]
  return type
}
export const structureOperations=new Set<GenerationType>(['propose_site_structure','generate_nodes','score_nodes'])
/** 勾选已有内容后批量处理（与评分报告相同的树勾选交互） */
export const contentSelectionOperations=new Set<GenerationType>(['generate_seo'])

/** 与 API slugFromNodeTitle 相同规则：英文标题转路径段，非拉丁标题用 nodeId 占位 */
export function slugFromPageTitle(title: string, nodeId: string): string {
  const fromTitle = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  if (fromTitle) return fromTitle
  return `content-${nodeId.replace(/-/g, '').slice(0, 12)}`
}

export type ContentListEntry={
  ref:GenerationNode['ref']
  meta:Record<string,unknown>
  locale:{title:string}
  collectionId?:string
}

function contentEntryId(content:ContentListEntry):string{
  return String(content.meta[`${content.ref}Id`])
}

function contentEntryNode(content:ContentListEntry,children:GenerationNode[]=[]):GenerationNode{
  const nodeId=contentEntryId(content)
  const collectionId=
    content.collectionId??
    (content.ref==='collection'?nodeId:undefined)
  return {
    nodeId,
    ref:content.ref,
    title:content.locale.title,
    requirements:'',
    ...(collectionId?{collectionId}:{}),
    children,
  }
}

/** 将草稿已有内容整理为可勾选的结构树（页面在前，内容列表带分组与条目） */
export function generationNodesFromContents(contents:ContentListEntry[]):GenerationNode[]{
  const pages=contents.filter((item)=>item.ref==='page')
  const collections=contents.filter((item)=>item.ref==='collection')
  const groups=contents.filter((item)=>item.ref==='group')
  const items=contents.filter((item)=>item.ref==='item')
  const result:GenerationNode[]=pages.map((page)=>contentEntryNode(page))
  for(const collection of collections){
    const collectionId=contentEntryId(collection)
    const collectionGroups=groups.filter((group)=>group.collectionId===collectionId)
    const collectionItems=items.filter((item)=>item.collectionId===collectionId)
    const groupIds=new Set(collectionGroups.map((group)=>contentEntryId(group)))
    function groupChildren(parentId:string|null):GenerationNode[]{
      return collectionGroups
        .filter((group)=>(group.meta.parentGroupId??null)===parentId)
        .map((group)=>{
          const groupId=contentEntryId(group)
          const nestedGroups=groupChildren(groupId)
          const nestedItems=collectionItems
            .filter((item)=>item.meta.primaryGroupId===groupId)
            .map((item)=>contentEntryNode(item))
          return contentEntryNode(group,[...nestedGroups,...nestedItems])
        })
    }
    const orphanItems=collectionItems
      .filter((item)=>{
        const primary=item.meta.primaryGroupId
        return typeof primary!=='string'||!groupIds.has(primary)
      })
      .map((item)=>contentEntryNode(item))
    result.push(contentEntryNode(collection,[...groupChildren(null),...orphanItems]))
  }
  return result
}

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
