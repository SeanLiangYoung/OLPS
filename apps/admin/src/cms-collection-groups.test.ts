import { describe, expect, it } from 'vitest'
import {
  UNCATEGORIZED_GROUP_ID,
  groupAssignmentForMove,
  itemBelongsToSelectedGroup,
  itemIsUncategorized,
  isUncategorizedGroupId,
  resolveSelectedGroupAfterLoad,
} from './cms-collection-groups'

describe('cms-collection-groups', () => {
  it('识别未分组哨兵标识', () => {
    expect(isUncategorizedGroupId(UNCATEGORIZED_GROUP_ID)).toBe(true)
    expect(isUncategorizedGroupId('group-1')).toBe(false)
    expect(isUncategorizedGroupId(null)).toBe(false)
  })

  it('primaryGroupId 与 groupIds 皆空时视为未分组', () => {
    expect(itemIsUncategorized({ meta: { primaryGroupId: null, groupIds: [] } })).toBe(true)
    expect(itemIsUncategorized({ meta: { primaryGroupId: '', groupIds: [] } })).toBe(true)
    expect(itemIsUncategorized({ meta: { primaryGroupId: 'g1', groupIds: ['g1'] } })).toBe(false)
    expect(itemIsUncategorized({ meta: { primaryGroupId: null, groupIds: ['g1'] } })).toBe(false)
  })

  it('按选中分组过滤条目，未分组桶只含无归属条目', () => {
    const uncategorized = { meta: { primaryGroupId: null, groupIds: [] } }
    const inGroup = { meta: { primaryGroupId: 'g1', groupIds: ['g1'] } }
    expect(itemBelongsToSelectedGroup(uncategorized, UNCATEGORIZED_GROUP_ID)).toBe(true)
    expect(itemBelongsToSelectedGroup(inGroup, UNCATEGORIZED_GROUP_ID)).toBe(false)
    expect(itemBelongsToSelectedGroup(inGroup, 'g1')).toBe(true)
    expect(itemBelongsToSelectedGroup(uncategorized, 'g1')).toBe(false)
  })

  it('切换到未分组时清空归属，切换到真实分组时写入归属', () => {
    expect(groupAssignmentForMove(UNCATEGORIZED_GROUP_ID)).toEqual({
      primaryGroupId: null,
      groupIds: [],
    })
    expect(groupAssignmentForMove('g1')).toEqual({
      primaryGroupId: 'g1',
      groupIds: ['g1'],
    })
  })

  it('加载后默认选中未分组，并保留仍有效的上次选中', () => {
    expect(resolveSelectedGroupAfterLoad(null, ['g1'])).toBe(UNCATEGORIZED_GROUP_ID)
    expect(resolveSelectedGroupAfterLoad('missing', ['g1'])).toBe(UNCATEGORIZED_GROUP_ID)
    expect(resolveSelectedGroupAfterLoad('g1', ['g1'])).toBe('g1')
    expect(resolveSelectedGroupAfterLoad(UNCATEGORIZED_GROUP_ID, ['g1'])).toBe(UNCATEGORIZED_GROUP_ID)
  })
})
