import { describe, expect, it } from 'vitest'
import {
  BLOCK_GENERATION_OUTPUT,
  LOCALE_SHELL_GENERATION_OUTPUT,
  LOCALE_SHELL_GENERATION_SHAPE_REMINDER,
  OUTLINE_GENERATION_OUTPUT,
  SEO_GENERATION_OUTPUT,
  SEO_GENERATION_SHAPE_REMINDER,
  TRANSLATE_LOCALE_OUTPUT,
  TRANSLATE_LOCALE_SHAPE_REMINDER,
  buildBlockPromptContext,
  buildLocaleShellPromptContext,
  buildOutlinePromptContext,
  buildSeoPromptContext,
  buildTranslatePromptContext,
  type GenerationLinkTarget,
  type GenerationKnowledgeAsset,
  type GenerationKnowledgeDocument,
} from './generation-prompt-context.js'

const knowledge: GenerationKnowledgeDocument[] = [
  { documentId: 'doc-1', title: 'Company', content: 'About the company' },
]

const knowledgeAssets: GenerationKnowledgeAsset[] = [
  {
    assetId: 'asset-1',
    role: 'product',
    sourcePath: 'a.jpg',
    mimeType: 'image/jpeg',
    caption: null,
    width: 100,
    height: 80,
  },
]

const linkTargets: GenerationLinkTarget[] = [
  { ref: 'page', id: 'page-contact', title: 'Contact', path: '/en/contact/' },
]

describe('buildOutlinePromptContext', () => {
  it('只保留大纲所需字段，不含完整 content / plugins / connectors / request', () => {
    const context = buildOutlinePromptContext({
      locale: 'en',
      pageRole: 'home',
      title: 'Home',
      requirements: 'Hero and products',
      knowledge,
      knowledgeAssets,
      mediaGuidance: 'use assets',
      blocks: [
        {
          type: 'theme/hero',
          name: 'Hero',
          description: 'Hero section',
          accepts: [],
          fieldTypes: ['text', 'link'],
        },
      ],
    })

    expect(context).toEqual({
      locale: 'en',
      pageRole: 'home',
      title: 'Home',
      requirements: 'Hero and products',
      knowledge,
      knowledgeAssets,
      mediaGuidance: 'use assets',
      blocks: [
        {
          type: 'theme/hero',
          name: 'Hero',
          description: 'Hero section',
          accepts: [],
          fieldTypes: ['text', 'link'],
        },
      ],
      output: OUTLINE_GENERATION_OUTPUT,
    })
    expect(context).not.toHaveProperty('content')
    expect(context).not.toHaveProperty('meta')
    expect(context).not.toHaveProperty('ref')
    expect(context).not.toHaveProperty('plugins')
    expect(context).not.toHaveProperty('connectors')
    expect(context).not.toHaveProperty('request')
    expect(context).not.toHaveProperty('fieldShapes')
    expect(OUTLINE_GENERATION_OUTPUT).toContain('id')
    expect(OUTLINE_GENERATION_OUTPUT).toContain('type')
    expect(OUTLINE_GENERATION_OUTPUT).toContain('requirements')
    expect(OUTLINE_GENERATION_OUTPUT).toMatch(/禁止/)
  })

  it('pageRole 为空时输出 null', () => {
    const context = buildOutlinePromptContext({
      locale: 'en',
      pageRole: null,
      title: 'About',
      requirements: 'Company profile',
      knowledge: [],
      knowledgeAssets: [],
      mediaGuidance: 'no assets',
      blocks: [],
    })
    expect(context.pageRole).toBeNull()
  })
})

describe('buildBlockPromptContext', () => {
  it('只保留本区块字段与收紧后的 output，不含完整 content 外壳', () => {
    const fields = [
      { key: 'heading', type: 'text', label: 'Heading', required: true, translatable: true },
      { key: 'buttonLink', type: 'link', label: 'Button link', required: false, translatable: false },
    ]
    const context = buildBlockPromptContext({
      locale: 'en',
      pageRole: 'home',
      title: 'Home',
      knowledge,
      knowledgeAssets,
      linkTargets,
      block: {
        id: 'hero',
        type: 'theme/hero',
        requirements: 'Company introduction with CTA',
      },
      fields,
      fieldShapes: { heading: '示例短文本', buttonLink: { external: {}, internal: {} } },
      mediaGuidance: 'use assets',
    })
    expect(context.mediaGuidance).toBe('use assets')

    expect(context.locale).toBe('en')
    expect(context.pageRole).toBe('home')
    expect(context.title).toBe('Home')
    expect(context.knowledge).toEqual(knowledge)
    expect(context.block).toEqual({
      id: 'hero',
      type: 'theme/hero',
      requirements: 'Company introduction with CTA',
    })
    expect(context.fields).toEqual(fields)
    expect(context.fieldShapes).toEqual({
      heading: '示例短文本',
      buttonLink: { external: {}, internal: {} },
    })
    expect(context.linkTargets).toEqual(linkTargets)
    expect(context.output).toBe(BLOCK_GENERATION_OUTPUT)
    expect(context).not.toHaveProperty('content')
    expect(context).not.toHaveProperty('meta')
    expect(context).not.toHaveProperty('ref')
    expect(context).not.toHaveProperty('plugins')
    expect(context).not.toHaveProperty('connectors')
    expect(context).not.toHaveProperty('request')
    expect(BLOCK_GENERATION_OUTPUT).toMatch(/props/)
    expect(BLOCK_GENERATION_OUTPUT).toMatch(/children/)
    expect(BLOCK_GENERATION_OUTPUT).toMatch(/禁止/)
    expect(BLOCK_GENERATION_OUTPUT).toMatch(/ref/)
    expect(BLOCK_GENERATION_OUTPUT).toMatch(/meta/)
    expect(BLOCK_GENERATION_OUTPUT).toMatch(/locale/)
  })

  it('字段不含 link 时不带 linkTargets', () => {
    const context = buildBlockPromptContext({
      locale: 'en',
      pageRole: null,
      title: 'Home',
      knowledge: [],
      knowledgeAssets,
      linkTargets,
      block: { id: 'intro', type: 'core/html', requirements: 'Intro html' },
      fields: [{ key: 'html', type: 'richtext', label: 'HTML', required: true, translatable: true }],
      fieldShapes: { html: { type: 'doc', content: [] } },
      mediaGuidance: 'use assets',
    })
    expect(context).not.toHaveProperty('linkTargets')
  })

  it('字段不含 media / mediaList 时不带 knowledgeAssets', () => {
    const context = buildBlockPromptContext({
      locale: 'en',
      pageRole: null,
      title: 'Home',
      knowledge: [],
      knowledgeAssets,
      linkTargets: [],
      block: { id: 'hero', type: 'theme/hero', requirements: 'Hero' },
      fields: [
        { key: 'heading', type: 'text', label: 'Heading', required: true, translatable: true },
        { key: 'buttonLink', type: 'link', label: 'Link', required: false, translatable: false },
      ],
      fieldShapes: { heading: 't', buttonLink: {} },
      mediaGuidance: 'use assets',
    })
    expect(context).not.toHaveProperty('knowledgeAssets')
    expect(context.linkTargets).toEqual([])
  })

  it('字段含 media 时保留 knowledgeAssets', () => {
    const context = buildBlockPromptContext({
      locale: 'en',
      pageRole: null,
      title: 'Home',
      knowledge: [],
      knowledgeAssets,
      linkTargets: [],
      block: { id: 'gallery', type: 'core/gallery', requirements: 'Images' },
      fields: [{ key: 'images', type: 'mediaList', label: 'Images', required: false, translatable: false }],
      fieldShapes: { images: [] },
      mediaGuidance: 'use assets',
    })
    expect(context.knowledgeAssets).toEqual(knowledgeAssets)
  })

  it('rewrite 时可附带已有 props', () => {
    const context = buildBlockPromptContext({
      locale: 'en',
      pageRole: null,
      title: 'Home',
      knowledge: [],
      knowledgeAssets: [],
      linkTargets: [],
      block: { id: 'hero', type: 'theme/hero', requirements: 'Rewrite heading' },
      fields: [{ key: 'heading', type: 'text', label: 'Heading', required: true, translatable: true }],
      fieldShapes: { heading: '示例' },
      mediaGuidance: 'no assets',
      existingProps: { heading: 'Old heading' },
    })
    expect(context.existingProps).toEqual({ heading: 'Old heading' })
  })
})

describe('buildLocaleShellPromptContext', () => {
  it('只保留 locale 空壳所需字段，禁止顶层 ref/meta，output 明确禁止回传外壳', () => {
    const shellLocale = {
      schemaVersion: 1,
      locale: 'en',
      slug: 'about',
      title: 'About',
      summary: '',
      cover: null,
      seo: { title: 'About', description: '', ogImage: null },
      blocks: [],
      sourceHash: null,
      updatedAt: '2026-01-01T00:00:00.000Z',
    }
    const context = buildLocaleShellPromptContext({
      locale: 'en',
      pageRole: null,
      node: {
        nodeId: '10e745f4-4ea1-4291-af03-14df31b9201d',
        ref: 'page',
        title: 'About',
        requirements: 'Company profile',
      },
      knowledge,
      shellLocale,
    })

    expect(context).toEqual({
      locale: 'en',
      pageRole: null,
      node: {
        nodeId: '10e745f4-4ea1-4291-af03-14df31b9201d',
        ref: 'page',
        title: 'About',
        requirements: 'Company profile',
      },
      knowledge,
      shellLocale,
      output: LOCALE_SHELL_GENERATION_OUTPUT,
    })
    expect(context).not.toHaveProperty('content')
    expect(context).not.toHaveProperty('meta')
    expect(context).not.toHaveProperty('ref')
    expect(context).not.toHaveProperty('plugins')
    expect(context).not.toHaveProperty('connectors')
    expect(context).not.toHaveProperty('request')
    expect(LOCALE_SHELL_GENERATION_OUTPUT).toMatch(/locale/)
    expect(LOCALE_SHELL_GENERATION_OUTPUT).toMatch(/schemaVersion:1/)
    expect(LOCALE_SHELL_GENERATION_OUTPUT).toMatch(/禁止/)
    expect(LOCALE_SHELL_GENERATION_OUTPUT).toMatch(/ref/)
    expect(LOCALE_SHELL_GENERATION_OUTPUT).toMatch(/meta/)
    expect(LOCALE_SHELL_GENERATION_SHAPE_REMINDER).toMatch(/locale/)
    expect(LOCALE_SHELL_GENERATION_SHAPE_REMINDER).toMatch(/ref/)
    expect(LOCALE_SHELL_GENERATION_SHAPE_REMINDER).toMatch(/meta/)
  })

  it('翻译提示词只含源语言文件与目标语言，要求 {locale:...}', () => {
    const sourceLocale = {
      schemaVersion: 1,
      locale: 'en',
      slug: '',
      title: 'Home',
      summary: '',
      cover: null,
      seo: { title: 'Home', description: '', ogImage: null },
      blocks: [],
      sourceHash: null,
      updatedAt: '2026-12-02T00:00:00.000Z',
    }
    const context = buildTranslatePromptContext({
      targetLocale: 'zh-CN',
      pageRole: 'home',
      sourceLocale,
      knowledge,
      knowledgeAssets,
    })

    expect(context).toEqual({
      targetLocale: 'zh-CN',
      pageRole: 'home',
      sourceLocale,
      knowledge,
      knowledgeAssets,
      output: TRANSLATE_LOCALE_OUTPUT,
    })
    expect(context).not.toHaveProperty('content')
    expect(context).not.toHaveProperty('meta')
    expect(context).not.toHaveProperty('ref')
    expect(context).not.toHaveProperty('request')
    expect(TRANSLATE_LOCALE_OUTPUT).toMatch(/locale/)
    expect(TRANSLATE_LOCALE_OUTPUT).toMatch(/禁止/)
    expect(TRANSLATE_LOCALE_OUTPUT).toMatch(/ref/)
    expect(TRANSLATE_LOCALE_OUTPUT).toMatch(/meta/)
    expect(TRANSLATE_LOCALE_SHAPE_REMINDER).toMatch(/locale/)
    expect(TRANSLATE_LOCALE_SHAPE_REMINDER).toMatch(/title/)
  })
})

describe('buildSeoPromptContext', () => {
  it('只保留当前节点 seo 所需字段，不含 request.nodes / blocks 目录 / plugins', () => {
    const localeContent = {
      schemaVersion: 1,
      locale: 'en',
      slug: 'about',
      title: 'About',
      summary: 'Company profile',
      cover: null,
      seo: { title: 'About', description: '', ogImage: null },
      blocks: [{ id: 'b1', type: 'core/richtext', props: { content: 'About us' }, children: [] }],
      sourceHash: null,
      updatedAt: '2026-01-01T00:00:00.000Z',
    }
    const company = { name: 'Acme' }
    const context = buildSeoPromptContext({
      locale: 'en',
      pageRole: null,
      title: 'About',
      instruction: 'Emphasize industrial pumps',
      company,
      knowledge,
      knowledgeAssets,
      localeContent,
    })

    expect(context).toEqual({
      locale: 'en',
      pageRole: null,
      title: 'About',
      instruction: 'Emphasize industrial pumps',
      company,
      knowledge,
      knowledgeAssets,
      localeContent,
      output: SEO_GENERATION_OUTPUT,
    })
    expect(context).not.toHaveProperty('request')
    expect(context).not.toHaveProperty('nodes')
    expect(context).not.toHaveProperty('blocks')
    expect(context).not.toHaveProperty('plugins')
    expect(context).not.toHaveProperty('connectors')
    expect(context).not.toHaveProperty('content')
    expect(context).not.toHaveProperty('meta')
    expect(context).not.toHaveProperty('ref')
    expect(SEO_GENERATION_OUTPUT).toMatch(/seo/)
    expect(SEO_GENERATION_OUTPUT).toMatch(/title/)
    expect(SEO_GENERATION_OUTPUT).toMatch(/description/)
    expect(SEO_GENERATION_OUTPUT).toMatch(/ogImage/)
    expect(SEO_GENERATION_OUTPUT).toMatch(/禁止/)
    expect(SEO_GENERATION_OUTPUT).toMatch(/pages/)
    expect(SEO_GENERATION_SHAPE_REMINDER).toMatch(/seo/)
    expect(SEO_GENERATION_SHAPE_REMINDER).toMatch(/pages/)
  })

  it('无 instruction 时不写入 instruction 字段', () => {
    const context = buildSeoPromptContext({
      locale: 'zh-CN',
      pageRole: 'home',
      title: '首页',
      company: { name: '示例公司' },
      knowledge: [],
      knowledgeAssets: [],
      localeContent: { title: '首页', summary: '', seo: { title: '首页', description: '', ogImage: null } },
    })
    expect(context).not.toHaveProperty('instruction')
    expect(context.pageRole).toBe('home')
  })
})
