import { getLocaleDirection, isLocaleCode } from '@olps/domain'

/** 网站常用语言代码；名称由 Intl.DisplayNames 生成，便于中英文搜索 */
export const selectableLocaleCodes = [
  'ar',
  'bg',
  'bn',
  'cs',
  'da',
  'de',
  'de-AT',
  'de-CH',
  'el',
  'en',
  'en-AU',
  'en-GB',
  'en-US',
  'es',
  'es-419',
  'es-MX',
  'et',
  'fa',
  'fi',
  'fil',
  'fr',
  'fr-CA',
  'he',
  'hi',
  'hr',
  'hu',
  'id',
  'it',
  'ja',
  'ko',
  'lt',
  'lv',
  'ms',
  'nb',
  'nl',
  'pl',
  'pt',
  'pt-BR',
  'pt-PT',
  'ro',
  'ru',
  'sk',
  'sl',
  'sv',
  'th',
  'tr',
  'uk',
  'ur',
  'vi',
  'zh-CN',
  'zh-HK',
  'zh-TW',
] as const

/** 常见中文叫法，补齐 DisplayNames 未覆盖的检索词 */
const localeSearchAliases: Record<string, string[]> = {
  en: ['英文', '英语'],
  'en-AU': ['英文', '英语'],
  'en-GB': ['英文', '英语', '英式英语'],
  'en-US': ['英文', '英语', '美式英语'],
  'zh-CN': ['中文', '简体中文', '简体', '汉语'],
  'zh-HK': ['中文', '繁体中文', '繁體中文', '繁体', '繁體', '香港'],
  'zh-TW': ['中文', '繁体中文', '繁體中文', '繁体', '繁體', '台湾', '台灣'],
  ja: ['日文', '日语'],
  ko: ['韩文', '韩语', '韓文', '韓語'],
  fr: ['法文', '法语'],
  de: ['德文', '德语'],
  es: ['西班牙文', '西班牙语'],
  'pt-BR': ['葡萄牙文', '葡萄牙语', '巴西葡萄牙语'],
  ru: ['俄文', '俄语'],
  ar: ['阿拉伯文', '阿拉伯语'],
  hi: ['印地语', '印度语', '印地文'],
}

/** 语言选择器用各语言自称；中文变体单独写清简繁 */
const preferredDisplayNames: Record<string, string> = {
  en: 'English',
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
  'zh-HK': '繁體中文（香港）',
}

export type LocaleOption = {
  code: string
  dir: 'ltr' | 'rtl'
  zhName: string
  enName: string
  label: string
  searchText: string
}

const zhNames = new Intl.DisplayNames(['zh-CN'], { type: 'language' })
const enNames = new Intl.DisplayNames(['en'], { type: 'language' })

function buildLocaleOption(code: string): LocaleOption | null {
  if (!isLocaleCode(code)) return null
  const zhName = zhNames.of(code) ?? code
  const enName = enNames.of(code) ?? code
  const aliases = localeSearchAliases[code] ?? []
  const searchText = [code, zhName, enName, ...aliases].join(' ').toLowerCase()
  return {
    code,
    dir: getLocaleDirection(code),
    zhName,
    enName,
    label: `${zhName} / ${enName}（${code}）`,
    searchText,
  }
}

export const localeOptions: LocaleOption[] = selectableLocaleCodes
  .map(buildLocaleOption)
  .filter((option): option is LocaleOption => option !== null)

export function filterLocaleOptions(options: LocaleOption[], query: string): LocaleOption[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return options
  return options.filter((option) => option.searchText.includes(needle))
}

export function localeOptionsExcluding(usedCodes: Iterable<string>): LocaleOption[] {
  const used = new Set(usedCodes)
  return localeOptions.filter((option) => !used.has(option.code))
}

/** 已启用语言的展示信息；可选列表之外的代码回退到 Intl 名称 */
export function resolveLocaleOption(code: string): LocaleOption {
  const known = localeOptions.find((option) => option.code === code)
  if (known) return known
  return buildLocaleOption(code) ?? {
    code,
    dir: isLocaleCode(code) ? getLocaleDirection(code) : 'ltr',
    zhName: code,
    enName: code,
    label: code,
    searchText: code.toLowerCase(),
  }
}

/** 管理界面语言选择器展示名：各语言用自称（如 हिन्दी），便于识别 */
export function localeDisplayName(code: string): string {
  if (preferredDisplayNames[code]) return preferredDisplayNames[code]
  return new Intl.DisplayNames([code], { type: 'language' }).of(code)
    ?? resolveLocaleOption(code).zhName
}
