import { createHash } from 'node:crypto'
import { z } from 'zod'
import { completeJson } from '../ai-client.js'
import { ContentError, withContentTransaction, type ContentContext } from '../content-sandbox.js'
import { packageFixedStrings } from '../fixed-strings.js'

export type FixedStringsNeedInput = {
  sourceEffective: Record<string, string>
  targetEffective: Record<string, string>
  packageNative: boolean
}

/** 目标语言固定文字是否仍需 AI 翻译（缺键，或非原生语言包且全文仍与源语言相同） */
export function needsFixedStringsTranslation(input: FixedStringsNeedInput): boolean {
  const keys = Object.keys(input.sourceEffective)
  if (!keys.length) return false
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(input.targetEffective, key)) return true
  }
  if (input.packageNative) return false
  return keys.every((key) => input.targetEffective[key] === input.sourceEffective[key])
}

async function readI18nStrings(context: ContentContext, locale: string): Promise<Record<string, string>> {
  const file = `source/i18n/${locale}.json`
  const names = await context.workspace.listFiles('source/i18n')
  if (!names.includes(file)) return {}
  const parsed = JSON.parse((await context.workspace.readFile(file)).toString()) as {
    strings?: Record<string, string>
  }
  return parsed.strings ?? {}
}

async function effectiveFixedStrings(
  context: ContentContext,
  locale: string,
): Promise<Record<string, string>> {
  return {
    ...(await packageFixedStrings(context, locale)),
    ...(await readI18nStrings(context, locale)),
  }
}

/** 主题/插件是否自带与默认语言不同的目标语言包（复制出来的同文语言包不算原生） */
export async function packageProvidesNativeFixedStrings(
  context: ContentContext,
  defaultLocale: string,
  targetLocale: string,
): Promise<boolean> {
  for (const kind of ['themes', 'plugins'] as const) {
    for (const file of await context.workspace.listFiles(kind)) {
      const parts = file.split('/')
      if (parts.length !== 4 || parts[2] !== 'languages' || parts[3] !== `${defaultLocale}.json`) {
        continue
      }
      const targetFile = `${parts[0]}/${parts[1]}/languages/${targetLocale}.json`
      const packageFiles = await context.workspace.listFiles(`${parts[0]}/${parts[1]}/languages`)
      if (!packageFiles.includes(targetFile)) continue
      const sourceBytes = await context.workspace.readFile(file)
      const targetBytes = await context.workspace.readFile(targetFile)
      if (!sourceBytes.equals(targetBytes)) return true
    }
  }
  return false
}

export async function loadFixedStringsNeedState(
  context: ContentContext,
  defaultLocale: string,
  targetLocale: string,
): Promise<FixedStringsNeedInput & { sourceEffective: Record<string, string> }> {
  const sourceEffective = await effectiveFixedStrings(context, defaultLocale)
  const targetEffective = await effectiveFixedStrings(context, targetLocale)
  const packageNative = await packageProvidesNativeFixedStrings(context, defaultLocale, targetLocale)
  return { sourceEffective, targetEffective, packageNative }
}

export type EnsureFixedStringsTranslatedInput = {
  context: ContentContext
  defaultLocale: string
  targetLocale: string
  instruction?: string
  system: string
  promptExtra?: Record<string, unknown>
}

export type EnsureFixedStringsTranslatedResult = 'translated' | 'skipped'

/** 若目标语言固定文字仍需翻译则调用模型写入 source/i18n；否则跳过 */
export async function ensureFixedStringsTranslated(
  input: EnsureFixedStringsTranslatedInput,
): Promise<EnsureFixedStringsTranslatedResult> {
  const state = await loadFixedStringsNeedState(input.context, input.defaultLocale, input.targetLocale)
  if (!needsFixedStringsTranslation(state)) return 'skipped'
  if (!Object.keys(state.sourceEffective).length) return 'skipped'

  const sourceFile = `source/i18n/${input.defaultLocale}.json`
  const targetFile = `source/i18n/${input.targetLocale}.json`
  const names = await input.context.workspace.listFiles('source/i18n')
  const sourceBytes = names.includes(sourceFile)
    ? await input.context.workspace.readFile(sourceFile)
    : Buffer.from(JSON.stringify({ schemaVersion: 1, strings: {} }))
  const targetBytes = names.includes(targetFile)
    ? await input.context.workspace.readFile(targetFile)
    : null
  const sourceRevision = createHash('sha256').update(sourceBytes).digest('hex')
  const targetRevision = targetBytes
    ? createHash('sha256').update(targetBytes).digest('hex')
    : null

  const result = await completeJson({
    system: input.system,
    user: JSON.stringify({
      ...input.promptExtra,
      instruction: input.instruction ?? '',
      targetLocale: input.targetLocale,
      source: { strings: state.sourceEffective },
      output: '{strings: {key: translated string}}',
    }),
  })
  const parsed = z
    .object({ strings: z.record(z.string(), z.string()) })
    .strict()
    .parse(result)
  const sourceKeys = Object.keys(state.sourceEffective).sort().join('\0')
  const resultKeys = Object.keys(parsed.strings).sort().join('\0')
  if (sourceKeys !== resultKeys) throw new ContentError('VALIDATION_FAILED', { field: 'strings' })

  await withContentTransaction(input.context, true, async (_client, backups) => {
    const currentNames = await input.context.workspace.listFiles('source/i18n')
    const current = currentNames.includes(targetFile)
      ? await input.context.workspace.readFile(targetFile)
      : null
    const currentSource = currentNames.includes(sourceFile)
      ? await input.context.workspace.readFile(sourceFile)
      : Buffer.from(JSON.stringify({ schemaVersion: 1, strings: {} }))
    if (
      (current ? createHash('sha256').update(current).digest('hex') : null) !== targetRevision ||
      createHash('sha256').update(currentSource).digest('hex') !== sourceRevision
    ) {
      throw new ContentError('REVISION_CONFLICT')
    }
    backups.set(targetFile, current)
    await input.context.workspace.writeFile(
      targetFile,
      Buffer.from(JSON.stringify({ schemaVersion: 1, strings: parsed.strings })),
    )
  })
  return 'translated'
}
