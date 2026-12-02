/** 把模型常见的错误外壳归一成 {locale: record} */
export function normalizeLocaleShellOutput(output: unknown): unknown {
  if (!output || typeof output !== 'object' || Array.isArray(output)) return output
  const record = output as Record<string, unknown>
  const inner = record.locale
  if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
    return { locale: inner }
  }
  if (
    typeof inner === 'string' &&
    ('title' in record || 'blocks' in record || 'schemaVersion' in record || 'slug' in record || 'seo' in record)
  ) {
    return { locale: record }
  }
  return output
}
