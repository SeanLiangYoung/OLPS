/** 模型返回的 locale 可能缺少或写错 schemaVersion / locale；写入前强制校正 */
export function ensureLocaleSchemaVersion(
  locale: Record<string, unknown>,
  targetLocale?: string,
): void {
  locale.schemaVersion = 1
  if (targetLocale !== undefined) locale.locale = targetLocale
}
