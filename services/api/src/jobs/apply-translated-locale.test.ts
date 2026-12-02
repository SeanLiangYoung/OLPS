import { describe, expect, it } from 'vitest'
import { applyTranslatedLocale } from './apply-translated-locale.js'

const registry = {
  get(type: string) {
    if (type === 'core/text') {
      return { fields: [{ key: 'content', type: 'richtext' }] }
    }
    if (type === 'core/button') {
      return {
        fields: [
          { key: 'label', type: 'text' },
          { key: 'link', type: 'link' },
        ],
      }
    }
    return undefined
  },
}

describe('applyTranslatedLocale', () => {
  it('丢掉 props 顶层多写的 children，并翻译可见文字', () => {
    const sourceLocale = {
      schemaVersion: 1,
      locale: 'en',
      slug: 'thank-you',
      title: 'Thank You',
      summary: '',
      cover: null,
      seo: { title: 'Thank You', description: 'Thanks', ogImage: null },
      blocks: [
        {
          id: 'thank-you-message',
          type: 'core/text',
          props: {
            content: {
              type: 'doc',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }],
            },
          },
          children: [],
        },
        {
          id: 'thank-you-back-button',
          type: 'core/button',
          props: {
            label: 'Back to Home',
            link: { kind: 'internal', target: { ref: 'page', id: 'page-home' } },
          },
          children: [],
        },
      ],
      sourceHash: null,
      updatedAt: '2026-12-02T00:00:00.000Z',
    }

    const translatedLocale = {
      schemaVersion: 1,
      locale: 'zh-CN',
      slug: 'thank-you-zh',
      title: '谢谢',
      summary: '',
      cover: null,
      seo: { title: '谢谢', description: '感谢提交', ogImage: { mediaId: 'should-ignore' } },
      blocks: [
        {
          id: 'thank-you-message',
          type: 'core/text',
          props: {
            content: {
              type: 'doc',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: '你好' }] }],
            },
            children: [],
          },
          children: [],
        },
        {
          id: 'thank-you-back-button',
          type: 'core/button',
          props: {
            label: '返回首页',
            link: { kind: 'external', url: 'https://example.com', newWindow: true },
          },
          children: [],
        },
      ],
    }

    const result = applyTranslatedLocale({
      sourceLocale,
      translatedLocale,
      targetLocale: 'zh-CN',
      registry,
    })

    expect(result.locale).toBe('zh-CN')
    expect(result.slug).toBe('thank-you')
    expect(result.title).toBe('谢谢')
    expect(result.seo).toEqual({ title: '谢谢', description: '感谢提交', ogImage: null })
    expect(result.blocks).toEqual([
      {
        id: 'thank-you-message',
        type: 'core/text',
        props: {
          content: {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: '你好' }] }],
          },
        },
        children: [],
      },
      {
        id: 'thank-you-back-button',
        type: 'core/button',
        props: {
          label: '返回首页',
          link: { kind: 'internal', target: { ref: 'page', id: 'page-home' } },
        },
        children: [],
      },
    ])
  })
})
