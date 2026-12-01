export function extractDeclaredBrandName(html: string): string | undefined {
  if (!html) return undefined
  return brandFromMeta(html, 'og:site_name')
    ?? brandFromMeta(html, 'application-name')
    ?? brandFromJsonLd(html)
    ?? brandFromTitle(html)
}

function brandFromMeta(html: string, key: string): string | undefined {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const name = (htmlAttribute(tag, 'property') ?? htmlAttribute(tag, 'name') ?? '').toLowerCase()
    if (name !== key) continue
    const value = htmlAttribute(tag, 'content')
    if (value) return decodeHtmlEntities(value)
  }
  return undefined
}

function brandFromJsonLd(html: string): string | undefined {
  const names: Array<{ type: string; name: string }> = []
  for (const script of html.match(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi) ?? []) {
    const raw = script.replace(/^<script\b[^>]*>/i, '').replace(/<\/script>$/i, '')
    try {
      collectJsonLdNames(JSON.parse(raw), names)
    } catch {
      // 忽略无法解析的 JSON-LD 块。
    }
  }
  return names.find((item) => /\borganization\b/i.test(item.type))?.name
    ?? names.find((item) => /\bwebsite\b/i.test(item.type))?.name
}

function collectJsonLdNames(node: unknown, names: Array<{ type: string; name: string }>): void {
  if (Array.isArray(node)) {
    for (const item of node) collectJsonLdNames(item, names)
    return
  }
  if (!node || typeof node !== 'object') return
  const record = node as Record<string, unknown>
  if (record['@graph'] !== undefined) collectJsonLdNames(record['@graph'], names)
  const rawType = record['@type']
  const type = Array.isArray(rawType) ? rawType.map(String).join(' ') : String(rawType ?? '')
  const name = typeof record.name === 'string' ? decodeHtmlEntities(record.name).trim() : ''
  if (name && /\b(?:organization|website)\b/i.test(type)) names.push({ type, name })
}

function brandFromTitle(html: string): string | undefined {
  const raw = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]
  if (!raw) return undefined
  const title = decodeHtmlEntities(raw).replace(/\s+/g, ' ').trim()
  const parts = title.split(/\s*[|\u2013\u2014]\s*/).map((part) => part.trim()).filter(Boolean)
  if (parts.length < 2) return undefined
  const last = parts[parts.length - 1] ?? ''
  return last.length >= 2 && last.length <= 80 ? last : undefined
}

function htmlAttribute(tag: string, name: string): string | undefined {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return tag.match(new RegExp(`\\b${escaped}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1]?.trim() || undefined
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&ndash;/gi, '\u2013')
    .replace(/&mdash;/gi, '\u2014')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
}
