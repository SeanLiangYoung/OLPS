import { describe, expect, it } from 'vitest'
import type { SiteModel } from '@olps/render'
import {
  buildGeneratedLinkIndex,
  normalizeGeneratedLinkPath,
  resolveGeneratedLinks,
} from './resolve-generated-links.js'

/** 仅填充 URL 解析所需字段；经 unknown 断言以避开无关 SiteModel 字段 */
function minimalModel(): SiteModel {
  return {
    settings: {},
    appearance: {},
    plugins: { schemaVersion: 1, plugins: {} },
    redirects: { schemaVersion: 1, redirects: [] },
    publishConfig: { schemaVersion: 1, connectors: {} },
    pages: [
      {
        meta: {
          schemaVersion: 1,
          pageId: 'page-home',
          role: 'home',
          template: 'page',
          status: 'draft',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        locales: {
          en: {
            schemaVersion: 1,
            locale: 'en',
            slug: '',
            title: 'Home',
            summary: '',
            cover: null,
            seo: { title: 'Home', description: '', ogImage: null },
            blocks: [],
            sourceHash: null,
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        },
        directoryPath: 'source/pages/page-home',
      },
      {
        meta: {
          schemaVersion: 1,
          pageId: 'page-about',
          role: 'about',
          template: 'page',
          status: 'draft',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        locales: {
          en: {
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
          },
        },
        directoryPath: 'source/pages/page-about',
      },
    ],
    collections: [
      {
        definition: {
          schemaVersion: 1,
          collectionId: 'col-products',
          name: 'Products',
          labels: { en: 'Products' },
          prefix: 'products',
          levels: [],
          fields: [],
          structuredData: null,
          feed: false,
          status: 'draft',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        definitionPath: 'source/collections/col-products/collection.json',
        indexLocales: {
          en: {
            schemaVersion: 1,
            locale: 'en',
            title: 'Products',
            summary: '',
            cover: null,
            seo: { title: 'Products', description: '', ogImage: null },
            blocks: [],
            sourceHash: null,
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        },
        groups: [
          {
            collectionId: 'col-products',
            meta: {
              schemaVersion: 1,
              groupId: 'group-series',
              parentGroupId: null,
              levelId: 'level-1',
              order: 0,
              status: 'draft',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
            locales: {
              en: {
                schemaVersion: 1,
                locale: 'en',
                slug: 'series-a',
                title: 'Series A',
                summary: '',
                cover: null,
                seo: { title: 'Series A', description: '', ogImage: null },
                blocks: [],
                sourceHash: null,
                updatedAt: '2026-01-01T00:00:00.000Z',
              },
            },
            directoryPath: 'source/collections/col-products/groups/group-series',
          },
        ],
        items: [
          {
            collectionId: 'col-products',
            meta: {
              schemaVersion: 1,
              itemId: 'item-pump',
              primaryGroupId: 'group-series',
              groupIds: ['group-series'],
              order: 0,
              fields: {},
              status: 'draft',
              publishedAt: null,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
            locales: {
              en: {
                schemaVersion: 1,
                locale: 'en',
                slug: 'pump-a',
                title: 'Pump A',
                summary: '',
                cover: null,
                seo: { title: 'Pump A', description: '', ogImage: null },
                blocks: [],
                fields: {},
                sourceHash: null,
                updatedAt: '2026-01-01T00:00:00.000Z',
              },
            },
            directoryPath: 'source/collections/col-products/items/item-pump',
          },
        ],
      },
    ],
    media: [],
    i18n: {},
  } as unknown as SiteModel
}

describe('normalizeGeneratedLinkPath', () => {
  it('统一补全目录尾斜杠并去掉 query', () => {
    expect(normalizeGeneratedLinkPath('/en/about?x=1')).toBe('/en/about/')
    expect(normalizeGeneratedLinkPath('/en/about/')).toBe('/en/about/')
  })
})

describe('resolveGeneratedLinks', () => {
  const index = buildGeneratedLinkIndex(minimalModel(), 'en')

  it('匹配页面绝对路径时改为 internal', () => {
    const result = resolveGeneratedLinks(
      { buttonLink: { kind: 'external', url: '/en/about/', newWindow: false } },
      index,
    )
    expect(result.buttonLink).toEqual({
      kind: 'internal',
      target: { ref: 'page', id: 'page-about' },
    })
  })

  it('匹配 slug 别名路径时改为 internal', () => {
    const result = resolveGeneratedLinks(
      { link: { kind: 'external', url: '/about', newWindow: true } },
      index,
    )
    expect(result.link).toEqual({
      kind: 'internal',
      target: { ref: 'page', id: 'page-about' },
    })
  })

  it('匹配 collection / item 路径', () => {
    const collection = resolveGeneratedLinks(
      { a: { kind: 'external', url: '/en/products/', newWindow: false } },
      index,
    )
    expect(collection.a).toEqual({
      kind: 'internal',
      target: { ref: 'collection', id: 'col-products' },
    })

    const item = resolveGeneratedLinks(
      { a: { kind: 'external', url: '/products/pump-a/', newWindow: false } },
      index,
    )
    expect(item.a).toEqual({
      kind: 'internal',
      target: { ref: 'item', id: 'item-pump' },
    })
  })

  it('匹配不到时保持 external', () => {
    const original = { kind: 'external', url: '/unknown-path/', newWindow: false }
    const result = resolveGeneratedLinks({ link: original }, index)
    expect(result.link).toEqual(original)
  })

  it('http external 与已是 internal 的 link 保持不变', () => {
    const props = {
      external: { kind: 'external', url: 'https://example.com', newWindow: true },
      internal: { kind: 'internal', target: { ref: 'page', id: 'page-home' } },
    }
    expect(resolveGeneratedLinks(props, index)).toEqual(props)
  })

  it('递归处理嵌套 list 中的 link', () => {
    const result = resolveGeneratedLinks(
      {
        items: [{ cta: { kind: 'external', url: '/en/about/', newWindow: false } }],
      },
      index,
    )
    expect(result.items).toEqual([
      { cta: { kind: 'internal', target: { ref: 'page', id: 'page-about' } } },
    ])
  })
})
