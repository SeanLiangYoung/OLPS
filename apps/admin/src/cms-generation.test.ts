import { describe, expect, it } from 'vitest'
import {
  filterSelectedGenerationNodes,
  generationLabels,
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
  it('score_nodes 标签为重新评分所选内容，并属于结构操作', () => {
    expect(generationLabels.score_nodes).toBe('重新评分所选内容')
    expect(structureOperations.has('score_nodes')).toBe(true)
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
