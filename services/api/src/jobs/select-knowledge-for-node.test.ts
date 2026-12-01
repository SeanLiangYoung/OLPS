import { describe, expect, it } from 'vitest'
import {
  selectKnowledgeForNode,
  tokenizeForOverlap,
  type KnowledgeDocument,
} from './select-knowledge-for-node.js'

function doc(documentId: string, title: string, content: string): KnowledgeDocument {
  return { documentId, title, content }
}

describe('tokenizeForOverlap', () => {
  it('拉丁词小写切分，汉字取 bigram', () => {
    expect([...tokenizeForOverlap('Hello, WORLD!')].sort()).toEqual(['hello', 'world'])
    expect([...tokenizeForOverlap('公司简介')].sort()).toEqual(['公司', '司简', '简介'])
  })
})

describe('selectKnowledgeForNode', () => {
  it('按词项重叠取 topN', () => {
    const documents = [
      doc('1', 'Pricing FAQ', 'questions about pricing plans'),
      doc('2', 'Product catalog', 'widgets and gadgets for sale'),
      doc('3', 'Shipping policy', 'delivery timelines and regions'),
      doc('4', 'Pricing tiers', 'pricing for enterprise customers'),
    ]
    const selected = selectKnowledgeForNode({
      documents,
      title: 'Pricing page',
      requirements: 'Explain pricing options',
      topN: 2,
    })
    expect(selected.map((item) => item.documentId)).toEqual(['1', '4'])
  })

  it('默认 topN 为 8', () => {
    const documents = Array.from({ length: 12 }, (_, index) =>
      doc(String(index), `Topic ${index} alpha`, `alpha content ${index}`),
    )
    const selected = selectKnowledgeForNode({
      documents,
      title: 'alpha overview',
      requirements: 'alpha details',
    })
    expect(selected).toHaveLength(8)
  })

  it('0 命中时返回全部 documents 浅拷贝', () => {
    const documents = [
      doc('a', 'Alpha', 'unrelated content'),
      doc('b', 'Beta', 'also unrelated'),
    ]
    const selected = selectKnowledgeForNode({
      documents,
      title: 'ZZZ',
      requirements: 'QQQ',
    })
    expect(selected).toEqual(documents)
    expect(selected).not.toBe(documents)
  })

  it('中文词项可命中', () => {
    const documents = [
      doc('1', '产品手册', '介绍核心功能与规格'),
      doc('2', '招聘信息', '开放岗位列表'),
    ]
    const selected = selectKnowledgeForNode({
      documents,
      title: '产品介绍',
      requirements: '写出核心功能',
      topN: 1,
    })
    expect(selected.map((item) => item.documentId)).toEqual(['1'])
  })

  it('同分时优先保留总览标记文档', () => {
    const documents = [
      doc('detail', 'Service detail', 'shared keyword only once'),
      doc('overview', 'Company overview', 'shared keyword only once'),
    ]
    const selected = selectKnowledgeForNode({
      documents,
      title: 'keyword page',
      requirements: 'shared keyword',
      topN: 1,
    })
    expect(selected.map((item) => item.documentId)).toEqual(['overview'])
  })
})
