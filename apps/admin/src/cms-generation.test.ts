import { describe, expect, it } from 'vitest'
import {
  contentSelectionOperations,
  filterSelectedGenerationNodes,
  generationJobLabel,
  generationLabels,
  generationNodesFromContents,
  slugFromPageTitle,
  structureOperations,
  type GenerationNode,
} from './cms-generation'

function node(
  partial: Partial<GenerationNode> & Pick<GenerationNode, 'nodeId' | 'title'>,
): GenerationNode {
  return {
    ref: 'page',
    requirements: '',
    children: [],
    ...partial,
  }
}

describe('generationLabels 与 structureOperations', () => {
  it('score_nodes 标签为生成评分报告，并属于结构操作', () => {
    expect(generationLabels.score_nodes).toBe('生成评分报告')
    expect(structureOperations.has('score_nodes')).toBe(true)
  })

  it('generate_seo 通过勾选已有内容批量处理', () => {
    expect(generationLabels.generate_seo).toBe('生成搜索引擎信息')
    expect(contentSelectionOperations.has('generate_seo')).toBe(true)
    expect(structureOperations.has('generate_seo')).toBe(false)
  })

  it('generate_node 标签为创建新页面', () => {
    expect(generationLabels.generate_node).toBe('创建新页面')
  })

  it('不再提供独立的固定文字翻译选项', () => {
    expect('translate_strings' in generationLabels).toBe(false)
    expect(generationJobLabel('translate_strings')).toBe('翻译网站固定文字')
  })
})

describe('slugFromPageTitle', () => {
  it('英文标题转为路径段', () => {
    expect(slugFromPageTitle('About Us', 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee')).toBe('about-us')
  })

  it('非拉丁标题使用 nodeId 占位', () => {
    expect(slugFromPageTitle('解决方案', 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee')).toBe(
      'content-aaaaaaaabbbb',
    )
  })
})

describe('filterSelectedGenerationNodes', () => {
  const tree: GenerationNode[] = [
    node({
      nodeId: 'home',
      title: 'Home',
      children: [
        node({ nodeId: 'about', title: 'About' }),
        node({
          nodeId: 'products',
          title: 'Products',
          ref: 'collection',
          children: [node({ nodeId: 'item-1', title: 'Item', ref: 'item' })],
        }),
      ],
    }),
    node({ nodeId: 'contact', title: 'Contact' }),
  ]

  it('未勾选时返回空数组', () => {
    expect(filterSelectedGenerationNodes(tree, new Set())).toEqual([])
  })

  it('只保留勾选节点，并保留已勾选父节点下的已勾选子节点', () => {
    const filtered = filterSelectedGenerationNodes(
      tree,
      new Set(['home', 'about', 'contact']),
    )
    expect(filtered).toEqual([
      node({
        nodeId: 'home',
        title: 'Home',
        children: [node({ nodeId: 'about', title: 'About' })],
      }),
      node({ nodeId: 'contact', title: 'Contact' }),
    ])
  })

  it('父节点未勾选时，已勾选子节点提升到当前层', () => {
    const filtered = filterSelectedGenerationNodes(tree, new Set(['item-1']))
    expect(filtered).toEqual([node({ nodeId: 'item-1', title: 'Item', ref: 'item' })])
  })
})

describe('generationNodesFromContents', () => {
  it('页面在前，内容列表带分组与条目层级', () => {
    const nodes = generationNodesFromContents([
      {
        ref: 'page',
        meta: { pageId: 'page-home' },
        locale: { title: '首页' },
      },
      {
        ref: 'collection',
        meta: { collectionId: 'col-1' },
        locale: { title: '产品' },
      },
      {
        ref: 'group',
        meta: { groupId: 'group-1', parentGroupId: null },
        locale: { title: '分类' },
        collectionId: 'col-1',
      },
      {
        ref: 'item',
        meta: { itemId: 'item-1', primaryGroupId: 'group-1' },
        locale: { title: '泵' },
        collectionId: 'col-1',
      },
      {
        ref: 'item',
        meta: { itemId: 'item-2' },
        locale: { title: '未分组' },
        collectionId: 'col-1',
      },
    ])
    expect(nodes).toEqual([
      node({ nodeId: 'page-home', title: '首页' }),
      node({
        nodeId: 'col-1',
        title: '产品',
        ref: 'collection',
        collectionId: 'col-1',
        children: [
          node({
            nodeId: 'group-1',
            title: '分类',
            ref: 'group',
            collectionId: 'col-1',
            children: [
              node({
                nodeId: 'item-1',
                title: '泵',
                ref: 'item',
                collectionId: 'col-1',
              }),
            ],
          }),
          node({
            nodeId: 'item-2',
            title: '未分组',
            ref: 'item',
            collectionId: 'col-1',
          }),
        ],
      }),
    ])
  })
})
