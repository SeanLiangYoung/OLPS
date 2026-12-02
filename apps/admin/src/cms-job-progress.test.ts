import { describe, expect, it } from 'vitest'
import type { GenerationNode } from './cms-generation'
import {
  applyJobProgressEvent,
  countGenerationNodes,
  emptyJobProgress,
  failureTextFromPayload,
  findNodeTitle,
  jobProgressPercent,
  jobTerminalStatusText,
  mergeGenerationFailuresIntoScores,
  parseJobProgressStored,
  serializeJobProgressStored,
  truncateFailureText,
} from './cms-job-progress'

function node(partial: Partial<GenerationNode> & Pick<GenerationNode, 'nodeId' | 'title'>): GenerationNode {
  return {
    ref: 'page',
    requirements: '',
    children: [],
    ...partial,
  }
}

const tree: GenerationNode[] = [
  node({
    nodeId: 'root',
    title: '首页',
    children: [
      node({ nodeId: 'child-a', title: '关于我们' }),
      node({ nodeId: 'child-b', title: '  ' }),
    ],
  }),
]

describe('countGenerationNodes / findNodeTitle', () => {
  it('按树展开统计节点数量', () => {
    expect(countGenerationNodes(tree)).toBe(3)
  })

  it('按 nodeId 取 title，找不到或空 title 时回退为 id', () => {
    expect(findNodeTitle(tree, 'child-a')).toBe('关于我们')
    expect(findNodeTitle(tree, 'child-b')).toBe('child-b')
    expect(findNodeTitle(tree, 'missing')).toBe('missing')
  })
})

describe('jobProgressPercent', () => {
  it('按已结束节点数计算百分比', () => {
    expect(
      jobProgressPercent({ completed: 1, failed: 1, skipped: 0, nodeTotal: 4 }),
    ).toBe(50)
  })

  it('nodeTotal 为 0 时保持小进度', () => {
    expect(jobProgressPercent(emptyJobProgress(0))).toBe(5)
  })

  it('终态一律为 100', () => {
    expect(
      jobProgressPercent({ completed: 1, failed: 0, skipped: 0, nodeTotal: 4 }, { status: 'completed' }),
    ).toBe(100)
    expect(
      jobProgressPercent({ completed: 0, failed: 1, skipped: 0, nodeTotal: 4 }, { status: 'failed' }),
    ).toBe(100)
  })
})

describe('jobTerminalStatusText', () => {
  it('全部成功显示处理完成', () => {
    expect(
      jobTerminalStatusText({ status: 'completed', completed: 3, failed: 0, skipped: 0 }),
    ).toBe('处理完成')
  })

  it('失败但有成功或跳过时显示部分完成', () => {
    expect(
      jobTerminalStatusText({ status: 'failed', completed: 2, failed: 1, skipped: 1 }),
    ).toBe('部分完成（成功 2 / 失败 1 / 跳过 1）')
    expect(
      jobTerminalStatusText({ status: 'failed', completed: 0, failed: 0, skipped: 2 }),
    ).toBe('部分完成（成功 0 / 失败 0 / 跳过 2）')
  })

  it('全失败显示处理没有完成', () => {
    expect(
      jobTerminalStatusText({ status: 'failed', completed: 0, failed: 3, skipped: 0 }),
    ).toBe('处理没有完成')
  })
})

describe('applyJobProgressEvent', () => {
  it('job_started 用 nodeTotal 覆盖总数', () => {
    const next = applyJobProgressEvent(emptyJobProgress(10), {
      type: 'job_started',
      payload: { nodeTotal: 7 },
    })
    expect(next.nodeTotal).toBe(7)
  })

  it('累计完成、失败、跳过与内容区域，并记录当前节点与失败摘要', () => {
    let state = emptyJobProgress(3)
    state = applyJobProgressEvent(state, { type: 'node_started', payload: { nodeId: 'a' } })
    expect(state.currentNodeId).toBe('a')
    state = applyJobProgressEvent(state, { type: 'outline_completed', payload: { nodeId: 'a' } })
    state = applyJobProgressEvent(state, { type: 'block_completed', payload: { blockId: 'b1' } })
    state = applyJobProgressEvent(state, { type: 'node_completed', payload: { nodeId: 'a' } })
    state = applyJobProgressEvent(state, {
      type: 'node_failed',
      payload: { nodeId: 'b', error: 'props 校验失败' },
    })
    state = applyJobProgressEvent(state, {
      type: 'node_skipped',
      payload: { nodeId: 'c', reason: 'existing_blocks' },
    })
    expect(state).toMatchObject({
      completed: 1,
      failed: 1,
      skipped: 1,
      areas: 1,
      currentNodeId: 'c',
      lastFailureSummary: 'props 校验失败',
      failedNodeIds: ['b'],
      failedNodeErrors: { b: 'props 校验失败' },
    })
  })

  it('node_failed 记录节点，node_completed 同一节点时从失败列表移除', () => {
    let state = emptyJobProgress(2)
    state = applyJobProgressEvent(state, {
      type: 'node_failed',
      payload: { nodeId: 'x', error: 'VALIDATION_FAILED' },
    })
    expect(state.failedNodeIds).toEqual(['x'])
    expect(state.failedNodeErrors).toEqual({ x: 'VALIDATION_FAILED' })
    state = applyJobProgressEvent(state, { type: 'node_completed', payload: { nodeId: 'x' } })
    expect(state.failedNodeIds).toEqual([])
    expect(state.failedNodeErrors).toEqual({})
  })
})

describe('mergeGenerationFailuresIntoScores', () => {
  it('失败节点覆盖为 critical 红色迫切程度，并标记 generationFailed 与 error', () => {
    const merged = mergeGenerationFailuresIntoScores(
      {
        a: { urgency: 'low', status: 'completed', score: 90 },
        b: { urgency: 'medium', status: 'completed', score: 70 },
      },
      ['b'],
      { b: 'source=current 仅用于总列表页或分组页' },
    )
    expect(merged.a).toEqual({ urgency: 'low', status: 'completed', score: 90 })
    expect(merged.b).toEqual({
      urgency: 'critical',
      status: 'failed',
      score: 70,
      error: 'source=current 仅用于总列表页或分组页',
      generationFailed: true,
    })
  })
})

describe('parseJobProgressStored failedNodeIds', () => {
  it('往返保存 failedNodeIds 与 failedNodeErrors；旧数据缺省为空', () => {
    const stored = {
      ...emptyJobProgress(2),
      after: 4,
      failedNodeIds: ['n-fail'],
      failedNodeErrors: { 'n-fail': '评分失败原因' },
    }
    const parsed = parseJobProgressStored(serializeJobProgressStored(stored))
    expect(parsed.failedNodeIds).toEqual(['n-fail'])
    expect(parsed.failedNodeErrors).toEqual({ 'n-fail': '评分失败原因' })
    expect(parseJobProgressStored(JSON.stringify({ after: 1 })).failedNodeIds).toEqual([])
    expect(parseJobProgressStored(JSON.stringify({ after: 1 })).failedNodeErrors).toEqual({})
  })
})

describe('failureTextFromPayload / truncateFailureText', () => {
  it('优先取 payload.error，过长时截断', () => {
    const long = 'x'.repeat(300)
    expect(failureTextFromPayload({ error: long }, () => 'fallback').endsWith('…')).toBe(true)
    expect(truncateFailureText('短错误')).toBe('短错误')
  })
})

describe('parseJobProgressStored / serializeJobProgressStored', () => {
  it('往返保存 counts 与 after', () => {
    const stored = {
      ...emptyJobProgress(4),
      after: 12,
      completed: 1,
      failed: 1,
      skipped: 1,
      areas: 2,
      currentNodeId: 'n1',
      lastFailureSummary: '失败',
    }
    const roundTrip = parseJobProgressStored(serializeJobProgressStored(stored))
    expect(roundTrip).toEqual(stored)
  })

  it('兼容旧版仅含 after/areas 的进度', () => {
    const parsed = parseJobProgressStored(JSON.stringify({ after: 3, areas: 5 }))
    expect(parsed.after).toBe(3)
    expect(parsed.areas).toBe(5)
    expect(parsed.completed).toBe(0)
    expect(parsed.nodeTotal).toBe(0)
  })
})
