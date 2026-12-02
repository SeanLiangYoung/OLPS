/** 模型返回的 locale 可能缺少或写错 schemaVersion；写入前强制为 1 */
export function ensureLocaleSchemaVersion(locale: Record<string, unknown>): void {
  locale.schemaVersion = 1
}
