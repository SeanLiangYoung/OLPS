import { extractDeclaredBrandName } from './extract-declared-brand-name.js'
import {
  COMPLIANCE_V23_RAW_MAX_SCORE,
  COMPLIANCE_V23_RULE_VERSION,
  type ComplianceV23Check,
  type ComplianceV23CheckStatus,
  type ComplianceV23Evidence,
  type ComplianceV23Group,
  type ComplianceV23Input,
  type ComplianceV23PageAvailability,
  type ComplianceV23Result,
  type ComplianceV23Severity,
} from './types-compliance-v23.js'

type HtmlFacts = {
  text: string
  hasCta: boolean
  hasChinaPhone: boolean
  hasEmail: boolean
  hasChinaAddress: boolean
  hasCompanyYear: boolean
  hasCountry: boolean
  hasFooterPrivacyLink: boolean
  hasPrivacyLink: boolean
  hasFullPrivacyStatement: boolean
  hasContactLink: boolean
  hasAboutLink: boolean
  socialLinkCount: number
  hasSearch: boolean
  hasFilter: boolean
  hasSort: boolean
}

export function scoreComplianceV23(input: ComplianceV23Input): ComplianceV23Result {
  const landing = factsOf(input.landingHtml)
  const home = factsOf(input.homeHtml ?? input.landingHtml)
  const contact = input.contactHtml === undefined ? null : factsOf(input.contactHtml)
  const about = input.aboutHtml === undefined ? null : factsOf(input.aboutHtml)
  const privacy = input.privacyHtml === undefined ? null : factsOf(input.privacyHtml)
  const productList = input.productListHtml === undefined ? null : factsOf(input.productListHtml)

  const controlled: ComplianceV23Check[] = [
    ctaCheck(landing, input.ctaProminence),
    binaryCheck({
      id: 'C-02', label: '页面包含中国联系电话', maxScore: 3, passed: landing.hasChinaPhone,
      description: '页面包含中国电话号码（+86、0086 或 11 位中国手机号）。',
      passDetail: '检测到中国联系电话。', failDetail: '未检测到中国联系电话。',
      evidence: evidence('phone', '中国电话', landing.hasChinaPhone ? 'present' : 'missing'),
      suggestion: '在页面中补充带 +86 区号的中国联系电话。', severity: 'warning',
    }),
    binaryCheck({
      id: 'C-03', label: '页面包含联系邮箱', maxScore: 2, passed: landing.hasEmail,
      description: '页面包含可识别的联系邮箱文本或 mailto 链接。',
      passDetail: '检测到联系邮箱。', failDetail: '未检测到联系邮箱。',
      evidence: evidence('email', '邮箱', landing.hasEmail ? 'present' : 'missing'),
      suggestion: '在页面页脚或联系区域补充企业联系邮箱。', severity: 'warning',
    }),
    binaryCheck({
      id: 'C-04', label: '页面包含中国地址', maxScore: 2, passed: landing.hasChinaAddress,
      description: '页面包含可识别的中国联系地址。',
      passDetail: '检测到中国联系地址。', failDetail: '未检测到中国联系地址。',
      evidence: evidence('address', '中国地址', landing.hasChinaAddress ? 'present' : 'missing'),
      suggestion: '在页面中补充完整中国联系地址。', severity: 'warning',
    }),
    binaryCheck({
      id: 'C-05', label: '公司运营年份', maxScore: 2, passed: landing.hasCompanyYear,
      description: '页面包含 Since、Established、Founded 等公司年份信息。',
      passDetail: '检测到公司运营年份。', failDetail: '未检测到带年份的公司运营信息。',
      evidence: evidence('company-year', '公司年份', landing.hasCompanyYear ? 'present' : 'missing'),
      suggestion: '补充“Since 2008”或等价的成立年份说明。', severity: 'info',
    }),
    binaryCheck({
      id: 'C-06', label: '页面包含国家名称', maxScore: 1, passed: landing.hasCountry,
      description: '页面包含公司所属国家名称。',
      passDetail: '检测到国家名称。', failDetail: '未检测到国家名称。',
      evidence: evidence('country', '国家', landing.hasCountry ? 'present' : 'missing'),
      suggestion: '补充公司所属国家或服务国家信息。', severity: 'info',
    }),
    binaryCheck({
      id: 'C-08', label: '页脚隐私政策链接', maxScore: 3, passed: landing.hasFooterPrivacyLink,
      description: '页脚包含指向隐私政策的链接。',
      passDetail: '检测到页脚隐私政策链接。', failDetail: '页脚未检测到隐私政策链接。',
      evidence: evidence('footer-privacy-link', '页脚隐私链接', landing.hasFooterPrivacyLink ? 'present' : 'missing'),
      suggestion: '在页脚添加指向 /privacy 或等价隐私政策路径的链接。', severity: 'critical',
    }),
  ]

  const website: ComplianceV23Check[] = [
    binaryCheck({
      id: 'W-01', label: '联系我们页面', maxScore: 3, passed: home.hasContactLink,
      description: '首页包含指向联系页的链接。',
      passDetail: '检测到联系页链接。', failDetail: '未检测到联系页链接。',
      evidence: evidence('contact-link', '联系页链接', home.hasContactLink ? 'present' : 'missing'),
      suggestion: '在首页导航、页脚或主菜单增加独立联系页链接。', severity: 'warning',
    }),
    pageFactCheck({ id: 'W-02', label: '联系页中国电话', maxScore: 1, page: contact, passed: (facts) => facts.hasChinaPhone, description: '联系页面包含中国电话。', suggestion: '在联系页补充中国联系电话。', evidenceLabel: '中国电话' }),
    pageFactCheck({ id: 'W-03', label: '联系页邮箱', maxScore: 1, page: contact, passed: (facts) => facts.hasEmail, description: '联系页面包含联系邮箱。', suggestion: '在联系页补充企业邮箱。', evidenceLabel: '邮箱' }),
    pageFactCheck({ id: 'W-04', label: '联系页中国地址', maxScore: 1, page: contact, passed: (facts) => facts.hasChinaAddress, description: '联系页面包含中国地址。', suggestion: '在联系页补充完整中国地址。', evidenceLabel: '中国地址' }),
    binaryCheck({
      id: 'W-05', label: '关于我们页面', maxScore: 3, passed: home.hasAboutLink,
      description: '首页包含指向关于我们页面的链接。',
      passDetail: '检测到关于我们页面链接。', failDetail: '未检测到关于我们页面链接。',
      evidence: evidence('about-link', '关于页链接', home.hasAboutLink ? 'present' : 'missing'),
      suggestion: '在首页导航、页脚或主菜单增加关于我们页面链接。', severity: 'warning',
    }),
    pageFactCheck({ id: 'W-06', label: '关于页公司年份', maxScore: 1, page: about, passed: (facts) => facts.hasCompanyYear, description: '关于页面包含公司运营年份。', suggestion: '在关于页面补充成立年份。', evidenceLabel: '公司年份' }),
    pageFactCheck({ id: 'W-07', label: '关于页公司国家', maxScore: 1, page: about, passed: (facts) => facts.hasCountry, description: '关于页面包含公司所属国家。', suggestion: '在关于页面补充国家信息。', evidenceLabel: '国家' }),
    socialCheck(home, input.socialLinkAvailability),
    binaryCheck({
      id: 'W-09', label: '首页搜索功能', maxScore: 1, passed: home.hasSearch,
      description: '首页包含搜索框或搜索图标。',
      passDetail: '检测到首页搜索功能。', failDetail: '未检测到首页搜索功能。',
      evidence: evidence('search', '搜索功能', home.hasSearch ? 'present' : 'missing'),
      suggestion: '在首页增加搜索框或搜索入口。', severity: 'info',
    }),
    pageFactCheck({ id: 'W-10', label: '产品列表页筛选功能', maxScore: 1, page: productList, passed: (facts) => facts.hasFilter, description: '产品列表页包含筛选器。', suggestion: '在产品列表页增加筛选器。', evidenceLabel: '筛选器' }),
    pageFactCheck({ id: 'W-11', label: '产品列表页排序功能', maxScore: 1, page: productList, passed: (facts) => facts.hasSort, description: '产品列表页包含排序选项。', suggestion: '在产品列表页增加排序选项。', evidenceLabel: '排序选项' }),
  ]

  const ssl = sslCheck(input.finalUrl)
  // P-03 Observatory / P-04 Safe Browsing removed; their 10pts redistributed into P-01/P-02/P-05/P-06.
  const privacySecurity: ComplianceV23Check[] = [
    privacyStatementCheck(landing),
    ssl.check,
    privacyContactCheck(privacy, input.privacyPageAvailability),
    brandCheck(input.finalUrl, input.brandName?.trim() || extractDeclaredBrandName(input.homeHtml ?? input.landingHtml)),
  ]

  const groups: ComplianceV23Group[] = [
    group('lps-controlled', 'LPS 生成内容合规', controlled),
    group('website', '网站基础设施合规', website),
    group('privacy-security', '隐私安全评分', privacySecurity),
  ]
  const checks = groups.flatMap((item) => item.checks)
  const rawScore = groups.reduce((sum, item) => sum + item.score, 0)
  const isComplete = checks.every((check) => check.status !== 'missing_data')
  const normalized = isComplete ? rawScore / COMPLIANCE_V23_RAW_MAX_SCORE * 100 : null
  const normalizedScore = normalized === null
    ? null
    : Math.round(Math.min(normalized, ssl.status === 'failed' ? 50 : normalized) * 10) / 10

  return {
    ruleVersion: COMPLIANCE_V23_RULE_VERSION,
    groups,
    rawScore,
    rawMaxScore: COMPLIANCE_V23_RAW_MAX_SCORE,
    normalizedScore,
    isComplete,
    redlines: {
      ssl: ssl.status,
      recommendPauseAds: false,
    },
  }
}

function group(id: ComplianceV23Group['id'], label: string, checks: ComplianceV23Check[]): ComplianceV23Group {
  return {
    id,
    label,
    score: checks.reduce((sum, check) => sum + check.score, 0),
    maxScore: checks.reduce((sum, check) => sum + check.maxScore, 0),
    checks,
  }
}

function ctaCheck(facts: HtmlFacts, prominence: ComplianceV23Input['ctaProminence']): ComplianceV23Check {
  if (prominence === 'prominent') {
    return passedCheck({ id: 'C-01', label: '行动引导按钮（CTA）', score: 5, maxScore: 5, description: '首屏有且突出的 CTA 得 5 分；有但不突出得 2 分。', detail: '已核验 CTA 位于首屏且突出。', evidence: evidence('cta', 'CTA', 'prominent'), suggestion: '保持 CTA 位于首屏且使用清晰的动作导向文案。' })
  }
  if (prominence === 'present' || facts.hasCta) {
    return passedCheck({ id: 'C-01', label: '行动引导按钮（CTA）', score: 2, maxScore: 5, description: '首屏有且突出的 CTA 得 5 分；有但不突出得 2 分。', detail: '检测到 CTA，但静态 HTML 无法证明其首屏突出性，按“有但不突出”计分。', evidence: evidence('cta', 'CTA', 'present'), suggestion: '补充首屏视觉核验；确保 CTA 高对比、易见且动作明确。' })
  }
  return failedCheck({ id: 'C-01', label: '行动引导按钮（CTA）', maxScore: 5, description: '首屏有且突出的 CTA 得 5 分；有但不突出得 2 分。', detail: '未检测到 CTA。', evidence: evidence('cta', 'CTA', 'missing'), suggestion: '在首屏添加明确的询价、联系或获取报价 CTA。', severity: 'critical' })
}

function socialCheck(facts: HtmlFacts, availability: ComplianceV23Input['socialLinkAvailability']): ComplianceV23Check {
  if (facts.socialLinkCount === 0) {
    return failedCheck({ id: 'W-08', label: '首页社交媒体标签可访问', maxScore: 2, description: '全部可用得 2 分；部分失效得 1 分；全失效或无标签得 0 分。', detail: '首页未检测到社交媒体链接。', evidence: evidence('social-links', '社媒链接', 'missing'), suggestion: '在首页添加可访问的企业社交媒体链接。', severity: 'info' })
  }
  if (availability === undefined) {
    return missingCheck({ id: 'W-08', label: '首页社交媒体标签可访问', maxScore: 2, description: '全部可用得 2 分；部分失效得 1 分；全失效或无标签得 0 分。', detail: `检测到 ${facts.socialLinkCount} 个社媒链接，但当前未核验其可访问性。`, suggestion: '完成社交媒体链接可访问性核验。', severity: 'info' })
  }
  if (availability === 'all_available') {
    return passedCheck({ id: 'W-08', label: '首页社交媒体标签可访问', score: 2, maxScore: 2, description: '全部可用得 2 分；部分失效得 1 分；全失效或无标签得 0 分。', detail: '首页社交媒体链接均可访问。', evidence: evidence('social-links', '社媒链接', 'all_available'), suggestion: '持续检查社交媒体链接有效性。' })
  }
  if (availability === 'partial_available') {
    return passedCheck({ id: 'W-08', label: '首页社交媒体标签可访问', score: 1, maxScore: 2, description: '全部可用得 2 分；部分失效得 1 分；全失效或无标签得 0 分。', detail: '首页存在部分不可访问的社交媒体链接。', evidence: evidence('social-links', '社媒链接', 'partial_available'), suggestion: '修复失效的社交媒体链接。' })
  }
  return failedCheck({ id: 'W-08', label: '首页社交媒体标签可访问', maxScore: 2, description: '全部可用得 2 分；部分失效得 1 分；全失效或无标签得 0 分。', detail: '首页社交媒体链接均不可访问。', evidence: evidence('social-links', '社媒链接', 'unavailable'), suggestion: '修复或移除失效的社交媒体链接。', severity: 'warning' })
}

function privacyStatementCheck(facts: HtmlFacts): ComplianceV23Check {
  if (facts.hasFullPrivacyStatement) {
    return passedCheck({ id: 'P-01', label: '生成页面包含隐私保护说明', score: 12, maxScore: 12, description: '完整隐私文本得 12 分；有隐私链接得 8 分；无得 0 分。', detail: '检测到完整隐私保护说明。', evidence: evidence('privacy-statement', '隐私说明', 'full'), suggestion: '保持隐私说明与实际数据处理一致。' })
  }
  if (facts.hasPrivacyLink) {
    return passedCheck({ id: 'P-01', label: '生成页面包含隐私保护说明', score: 8, maxScore: 12, description: '完整隐私文本得 12 分；有隐私链接得 8 分；无得 0 分。', detail: '检测到隐私政策链接。', evidence: evidence('privacy-statement', '隐私说明', 'link'), suggestion: '补充完整隐私说明可获得满分。' })
  }
  return failedCheck({ id: 'P-01', label: '生成页面包含隐私保护说明', maxScore: 12, description: '完整隐私文本得 12 分；有隐私链接得 8 分；无得 0 分。', detail: '未检测到隐私说明或隐私链接。', evidence: evidence('privacy-statement', '隐私说明', 'missing'), suggestion: '添加隐私政策链接或完整隐私保护说明。', severity: 'critical' })
}

function sslCheck(finalUrl: string | undefined): { check: ComplianceV23Check; status: ComplianceV23CheckStatus } {
  if (!finalUrl) {
    return {
      check: missingCheck({ id: 'P-02', label: '网站使用 SSL 协议（HTTPS）', maxScore: 10, description: 'HTTPS 得 10 分；HTTP 得 0 分且合规标准化分封顶 50。', detail: '未提供安全快照的最终 URL，无法核验 HTTPS。', suggestion: '使用安全快照记录最终跳转 URL 后重新核验。', severity: 'critical' }),
      status: 'missing_data',
    }
  }
  try {
    const parsed = new URL(finalUrl)
    if (parsed.protocol === 'https:') {
      return {
        check: passedCheck({ id: 'P-02', label: '网站使用 SSL 协议（HTTPS）', score: 10, maxScore: 10, description: 'HTTPS 得 10 分；HTTP 得 0 分且合规标准化分封顶 50。', detail: '安全快照最终 URL 使用 HTTPS。', evidence: evidence('final-url', '最终 URL', parsed.href), suggestion: '持续保持 HTTPS 可用。' }),
        status: 'passed',
      }
    }
    if (parsed.protocol === 'http:') {
      return {
        check: failedCheck({ id: 'P-02', label: '网站使用 SSL 协议（HTTPS）', maxScore: 10, description: 'HTTPS 得 10 分；HTTP 得 0 分且合规标准化分封顶 50。', detail: '安全快照最终 URL 仍使用 HTTP。', evidence: evidence('final-url', '最终 URL', parsed.href), suggestion: '配置 HTTPS 并强制将 HTTP 重定向至 HTTPS。', severity: 'critical' }),
        status: 'failed',
      }
    }
  } catch {
    // 无法解析的值不能等价于 HTTP 不合规。
  }
  return {
    check: missingCheck({ id: 'P-02', label: '网站使用 SSL 协议（HTTPS）', maxScore: 10, description: 'HTTPS 得 10 分；HTTP 得 0 分且合规标准化分封顶 50。', detail: '最终 URL 无法解析，无法核验 HTTPS。', suggestion: '提供有效的安全快照最终 URL 后重新核验。', severity: 'critical' }),
    status: 'missing_data',
  }
}

function brandCheck(finalUrl: string | undefined, brandName: string | undefined): ComplianceV23Check {
  if (!finalUrl || !brandName?.trim()) {
    return missingCheck({ id: 'P-06', label: '品牌名在域名中', maxScore: 4, description: '品牌名完整匹配域名得 4 分；部分匹配得 1 分；不匹配得 0 分。', detail: '缺少最终 URL 或规范品牌名，无法核验域名匹配。', suggestion: '提供规范品牌名与安全快照最终 URL。', severity: 'info' })
  }
  try {
    const hostname = new URL(finalUrl).hostname.toLowerCase()
    const normalizedHostname = normalizeIdentifier(hostname)
    const normalizedBrand = normalizeIdentifier(brandName)
    if (!normalizedBrand) {
      throw new Error('empty brand')
    }
    if (normalizedHostname.includes(normalizedBrand)) {
      return passedCheck({ id: 'P-06', label: '品牌名在域名中', score: 4, maxScore: 4, description: '品牌名完整匹配域名得 4 分；部分匹配得 1 分；不匹配得 0 分。', detail: '域名包含完整品牌名。', evidence: evidence('brand-domain', '品牌/域名', `${brandName} / ${hostname}`), suggestion: '保持品牌域名的一致性。' })
    }
    const words = brandName.toLowerCase().split(/[^a-z0-9\u4e00-\u9fff]+/u).filter((word) => word.length >= 3)
    if (words.some((word) => normalizedHostname.includes(normalizeIdentifier(word)))) {
      return passedCheck({ id: 'P-06', label: '品牌名在域名中', score: 1, maxScore: 4, description: '品牌名完整匹配域名得 4 分；部分匹配得 1 分；不匹配得 0 分。', detail: '域名仅包含部分品牌词。', evidence: evidence('brand-domain', '品牌/域名', `${brandName} / ${hostname}`), suggestion: '优先使用包含完整品牌名的域名。' })
    }
    return failedCheck({ id: 'P-06', label: '品牌名在域名中', maxScore: 4, description: '品牌名完整匹配域名得 4 分；部分匹配得 1 分；不匹配得 0 分。', detail: '域名未包含品牌名。', evidence: evidence('brand-domain', '品牌/域名', `${brandName} / ${hostname}`), suggestion: '使用能体现品牌名的域名或子域名。', severity: 'info' })
  } catch {
    return missingCheck({ id: 'P-06', label: '品牌名在域名中', maxScore: 4, description: '品牌名完整匹配域名得 4 分；部分匹配得 1 分；不匹配得 0 分。', detail: '最终 URL 无法解析，无法核验品牌域名匹配。', suggestion: '提供有效的安全快照最终 URL。', severity: 'info' })
  }
}

function privacyContactCheck(
  page: HtmlFacts | null,
  availability: ComplianceV23PageAvailability | undefined,
): ComplianceV23Check {
  if (page !== null) {
    return pageFactCheck({
      id: 'P-05',
      label: '隐私页面含公司联系方式',
      maxScore: 4,
      page,
      passed: (facts) => facts.hasChinaPhone || facts.hasEmail || facts.hasChinaAddress,
      description: '隐私页面包含公司联系方式。',
      suggestion: '在隐私页面补充公司电话、邮箱或地址。',
      evidenceLabel: '公司联系方式',
    })
  }
  if (availability === 'absent') {
    return failedCheck({
      id: 'P-05',
      label: '隐私页面含公司联系方式',
      maxScore: 4,
      description: '隐私页面包含公司联系方式。',
      detail: '未发现隐私政策页面。',
      evidence: evidence('privacy-page', '隐私页', 'absent'),
      suggestion: '在页脚添加隐私政策页面，并在该页提供公司电话、邮箱或地址。',
      severity: 'info',
    })
  }
  return missingCheck({
    id: 'P-05',
    label: '隐私页面含公司联系方式',
    maxScore: 4,
    description: '隐私页面包含公司联系方式。',
    detail: '当前未提供该页面 HTML，无法核验。',
    suggestion: '在隐私页面补充公司电话、邮箱或地址。',
    severity: 'info',
  })
}

function pageFactCheck(input: {
  id: string
  label: string
  maxScore: number
  page: HtmlFacts | null
  passed: (facts: HtmlFacts) => boolean
  description: string
  suggestion: string
  evidenceLabel: string
}): ComplianceV23Check {
  if (input.page === null) {
    return missingCheck({ ...input, detail: '当前未提供该页面 HTML，无法核验。', severity: 'info' })
  }
  return binaryCheck({
    ...input,
    passed: input.passed(input.page),
    passDetail: `检测到${input.evidenceLabel}。`,
    failDetail: `未检测到${input.evidenceLabel}。`,
    evidence: evidence('page-html', input.evidenceLabel, input.passed(input.page) ? 'present' : 'missing'),
    severity: 'info',
  })
}

function binaryCheck(input: {
  id: string
  label: string
  maxScore: number
  passed: boolean
  description: string
  passDetail: string
  failDetail: string
  evidence: ComplianceV23Evidence
  suggestion: string
  severity: ComplianceV23Severity
}): ComplianceV23Check {
  return input.passed
    ? passedCheck({ ...input, score: input.maxScore, detail: input.passDetail })
    : failedCheck({ ...input, detail: input.failDetail })
}

function passedCheck(input: {
  id: string
  label: string
  score: number
  maxScore: number
  description: string
  detail: string
  evidence: ComplianceV23Evidence
  suggestion: string
}): ComplianceV23Check {
  return { ...input, status: 'passed', evidence: [input.evidence], severity: 'ok' }
}

function failedCheck(input: {
  id: string
  label: string
  maxScore: number
  description: string
  detail: string
  evidence: ComplianceV23Evidence
  suggestion: string
  severity: ComplianceV23Severity
}): ComplianceV23Check {
  return { ...input, status: 'failed', score: 0, evidence: [input.evidence] }
}

function missingCheck(input: {
  id: string
  label: string
  maxScore: number
  description: string
  detail: string
  suggestion: string
  severity: ComplianceV23Severity
}): ComplianceV23Check {
  return {
    ...input,
    status: 'missing_data',
    score: 0,
    evidence: [evidence('coverage', '覆盖状态', 'missing_data')],
  }
}

function factsOf(html: string): HtmlFacts {
  const source = typeof html === 'string' ? html : ''
  const text = plainText(source)
  const footer = blocks(source, 'footer').join(' ')
  const links = [...source.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>/giu)].map((match) => match[1] ?? '')
  const policyTerms = (text.match(/\b(privacy|collect|use|protect|share|personal information)\b|隐私|收集|使用|保护|共享/giu) ?? []).length

  return {
    text,
    hasCta: /<(a|button)\b[^>]*>[\s\S]*?\b(get|quote|contact|buy|order|request|start|download|submit)\b[\s\S]*?<\/\1>/iu.test(source),
    hasChinaPhone: hasChinaContactPhone(text, source),
    hasEmail: /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/iu.test(text) || /\bmailto:/iu.test(source),
    hasChinaAddress: /\b(china|中国)\b/iu.test(text) && /\b(address|road|street|avenue|district|city|province)\b|地址|路|街|区|省|市/iu.test(text),
    hasCompanyYear: hasCompanyOperatingYear(text),
    hasCountry: /\b(china|usa|united states|germany|japan|canada|australia|uk|united kingdom|france|italy|spain|india)\b|中国|美国|德国|日本|加拿大|澳大利亚|英国|法国|意大利|西班牙|印度/iu.test(text),
    hasFooterPrivacyLink: hasPrivacyLink(footer),
    hasPrivacyLink: hasPrivacyLink(source),
    hasFullPrivacyStatement: /\bprivacy policy\b|隐私政策/iu.test(text) && policyTerms >= 3,
    hasContactLink: hasPageLink(source, /contact|联系我们|联系/iu),
    hasAboutLink: hasPageLink(source, /about|关于我们|关于/iu),
    socialLinkCount: links.filter((href) => /(?:facebook|instagram|linkedin|youtube|twitter|x\.com|tiktok|weixin|weibo)/iu.test(href)).length,
    hasSearch: /<input\b[^>]*(?:type=["']search["']|name=["'][^"']*search|aria-label=["'][^"']*search)|\b(search|搜索)\b[^<]{0,40}<(?:svg|i|button)/iu.test(source),
    hasFilter: /\b(filter|filters)\b|筛选|过滤/iu.test(text),
    hasSort: /\b(sort|sorting|order by)\b|排序/iu.test(text),
  }
}

function hasCompanyOperatingYear(text: string): boolean {
  if (!text) return false
  const foundingEn =
    /\b(?:since|established|founded|est|built|started|incorporated)\b\.?[^0-9]{0,40}(?:19|20)\d{2}\b/iu
  const foundingZh = /(?:成立于|始于|始建于|创建于|创办于|建于)\s*(?:19|20)\d{2}/u
  const yearThenKeyword =
    /\b(?:19|20)\d{2}\s*(?:年)?\s*(?:founded|established|est\.?|built|成立|创办|创建|建成)/iu
  const yearsInBusiness =
    /\b(?:over|more than|nearly|almost|about)?\s*\d{1,3}\+?\s*years?(?:\s+of)?\s+(?:experience|history|excellence|operation|manufacturing|exporting)|\b\d{1,3}\+?\s*years?\s+in\s+(?:business|operation|industry)|(?:超过|近|约)?\s*\d{1,3}\s*年(?:以上)?(?:经营|历史|经验|生产)/iu
  return foundingEn.test(text) || foundingZh.test(text) || yearThenKeyword.test(text) || yearsInBusiness.test(text)
}

function hasChinaContactPhone(text: string, html: string): boolean {
  return looksLikeChinaPhone(text) || looksLikeChinaPhone(collectTelTargets(html), { allowCompact: true })
}

function looksLikeChinaPhone(value: string, options: { allowCompact?: boolean } = {}): boolean {
  if (!value) return false
  if (/(?:\+|00)86[\s\-().]*\d(?:[\s\-()./]*\d){7,12}/.test(value)) return true
  if (/\b1[3-9]\d{9}\b/.test(value)) return true
  if (!options.allowCompact) return false
  const compact = compactPhoneDigits(value)
  return /(?:\+|00)86\d{8,13}/.test(compact) || /(?<!\d)1[3-9]\d{9}(?!\d)/.test(compact)
}

function collectTelTargets(html: string): string {
  return [...html.matchAll(/\b(?:href|content)=["'][^"']*tel:([^"']+)["']/giu)]
    .map((match) => match[1] ?? '')
    .join(' ')
}

function compactPhoneDigits(value: string): string {
  return value.replace(/[\s().\-/]/gu, '')
}

function hasPrivacyLink(html: string): boolean {
  return /<a\b[^>]*\bhref=["'][^"']*(?:privacy|隐私)[^"']*["'][^>]*>/iu.test(html)
}

function hasPageLink(html: string, target: RegExp): boolean {
  return [...html.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/giu)]
    .some((match) => target.test(`${match[1] ?? ''} ${plainText(match[2] ?? '')}`))
}

function blocks(html: string, tag: string): string[] {
  return [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'giu'))].map((match) => match[0])
}

function plainText(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/giu, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/giu, ' ')
    .replace(/<[^>]*>/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
}

function normalizeIdentifier(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/gu, '')
}

function evidence(kind: string, label: string, value: string): ComplianceV23Evidence {
  return { kind, label, value }
}
