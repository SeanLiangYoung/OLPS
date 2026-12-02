/** 区块类型的展示名称；未知类型回退到路径末段 */
const TYPE_LABELS: Record<string, string> = {
  'core/heading': '标题',
  'core/text': '文字区域',
  'core/html': '正文区域',
  'core/image': '图片区域',
  'core/video': '视频区域',
  'core/button': '按钮',
  'core/columns': '分栏区域',
  'core/faq': '常见问题',
  'core/collection-list': '内容列表',
  'theme/hero': '首屏',
  'theme/cta': '行动号召',
  'theme/feature-grid': '功能网格',
  'theme/gallery': '图库',
  'theme/logo-wall': '标志墙',
  'theme/stats': '数据展示',
  'theme/pricing': '价格方案',
  'theme/case-studies': '案例',
  'theme/contact-info': '联系信息',
  'theme/spec-table': '规格表',
  'plugin/inquiry-form/form': '询盘表单',
  'plugin/whatsapp/button': 'WhatsApp 按钮',
  'plugin/google-maps/map': '地图',
}

const PREVIEW_KEYS = ['heading', 'title', 'text', 'label', 'buttonLabel', 'html', 'content', 'address'] as const

/** 去掉 HTML 标签并压缩空白，得到可读预览 */
export function plainPreview(value: string, maxLength = 28): string {
  const plain = value
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!plain) return ''
  if (plain.length <= maxLength) return plain
  return `${plain.slice(0, maxLength).trimEnd()}…`
}

export function blockTypeLabel(type: string): string {
  const known = TYPE_LABELS[type]
  if (known) return known
  const segment = type.split('/').filter(Boolean).pop() ?? type
  return segment || '内容区域'
}

/** 从区块 props 取一句可辨认的预览文字 */
export function blockContentPreview(props: Record<string, unknown>): string {
  for (const key of PREVIEW_KEYS) {
    const value = props[key]
    if (typeof value === 'string' && value.trim()) {
      const preview = plainPreview(value)
      if (preview) return preview
    }
  }
  return ''
}

export type BlockLabelSource = {
  type: string
  props: Record<string, unknown>
}

/**
 * 下拉选项标签：序号 + 类型名 + 内容预览，避免多个同类区块无法区分。
 * index 为页面顶层区块顺序（从 0 起）。
 */
export function blockSelectLabel(block: BlockLabelSource, index: number): string {
  const typeLabel = blockTypeLabel(block.type)
  const preview = blockContentPreview(block.props)
  const prefix = `${index + 1}. ${typeLabel}`
  return preview ? `${prefix} · ${preview}` : prefix
}
