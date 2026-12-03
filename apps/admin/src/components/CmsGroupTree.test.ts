import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import CmsGroupTree from './CmsGroupTree.vue'

describe('CmsGroupTree', () => {
  it('子分组渲染在上级分组的嵌套树中', () => {
    const wrapper = mount(CmsGroupTree, {
      props: {
        parentId: null,
        manage: true,
        canAddChild: (id: string) => id === 'root',
        nodes: [
          {
            id: 'root',
            title: '根分组',
            children: [{ id: 'child', title: '子分组', children: [] }],
          },
        ],
      },
      attachTo: document.body,
    })

    const rootTree = wrapper.get('.cms-group-tree')
    const nestedTree = rootTree.get('.cms-group-tree')
    expect(nestedTree.text()).toContain('子分组')
    expect(rootTree.findAll(':scope > li')).toHaveLength(1)
    expect(nestedTree.findAll(':scope > li')).toHaveLength(1)
    // 子分组没有「添加子分组」，且挂在根分组节点内部
    expect(nestedTree.get('.row').text()).not.toContain('添加子分组')
    expect(rootTree.get(':scope > li > .row').text()).toContain('添加子分组')
    wrapper.unmount()
  })
})
