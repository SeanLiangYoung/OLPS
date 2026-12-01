import { normalizeText } from './normalize-text.js'
import { analyzeContentV23Html } from './analyze-content-v23-html.js'
import { scoreComplianceV23 } from './score-compliance-v23.js'
import { scoreContentV23 } from './score-content-v23.js'
import type { ComplianceV23Result } from './types-compliance-v23.js'
import type { ContentIntentMatch, ContentScoreV23Result, KeywordIntentResult } from './types-content-v23.js'
import { DIMENSION_WEIGHTS, type DimensionKey } from './types-final-score.js'
import {
  PHASE1_AUDIT_RULE_VERSION,
  type Phase1AuditCheck,
  type Phase1AuditCheckSeverity,
  type Phase1AuditCheckStatus,
  type Phase1AuditCounts,
  type Phase1AuditDimension,
  type Phase1AuditDimensionKey,
  type Phase1AuditDimensionStatus,
  type Phase1AuditEvidence,
  type Phase1AuditGroup,
  type Phase1AuditImprovement,
  type Phase1AuditInput,
  type Phase1AuditResult,
  type Phase1AuditStrength,
  type Phase1AuditUrgency,
  type Phase1ProjectedUplift,
} from './types-phase1-audit.js'

const CONTENT_WEIGHT = 25
const COMPLIANCE_WEIGHT = 15
const PLANNED_WEIGHT_TOTAL = 100

type CheckDraft = {
  id: string
  label: string
  description: string
  status: Phase1AuditCheckStatus
  score: number | null
  maxScore: number
  detail: string
  evidence: Phase1AuditEvidence[]
  suggestion: string
  severity: Phase1AuditCheckSeverity
}

type GroupDraft = {
  id: string
  label: string
  checks: CheckDraft[]
}

type ExtractedPage = {
  html: string
  title: string
  metaDescription: string
  h1Texts: string[]
  bodyText: string
  first100: string
  hasViewport: boolean
  imageTags: string[]
  formFieldCount: number
  hasForm: boolean
  hasCta: boolean
  hasPrivacyLink: boolean
  hasPrivacyNoticeNearForm: boolean
  hasPhone: boolean
  hasEmail: boolean
  hasAddress: boolean
  hasCompanyName: boolean
  hasYearsInBusiness: boolean
  hasCountry: boolean
  hasFaq: boolean
  hasParamsOrSpecs: boolean
  hasCaseOrProof: boolean
  hasValueProposition: boolean
  hasProductServiceInfo: boolean
  hasTrustSignal: boolean
  hasContactPath: boolean
  externalLinkCount: number
  duplicateIdCount: number
  hasBlockingScript: boolean
  documentBytes: number
  hasRiskyAbsoluteCopy: boolean
  hasGuaranteeCopy: boolean
  hasCompetitorCopy: boolean
}

export function scorePhase1Audit(input: Phase1AuditInput): Phase1AuditResult {
  const html = typeof input.html === 'string' ? input.html : ''
  const searchTerms = uniqueSearchTerms(input.searchTerms ?? (input.searchTerm ? [input.searchTerm] : []))
  const searchTerm = searchTerms[0] ? normalizeSearchTerm(searchTerms[0]) : normalizeSearchTerm(input.searchTerm)
  const page = extractPage(html)

  const contentAssessment = buildContentAssessment(page.html, searchTerms, input.contentFacts)
  const contentGroups = contentAssessment.groups
  const complianceFinalUrl = input.compliancePages?.finalUrl ?? input.finalUrl
  const complianceAssessment = scoreComplianceV23({
    landingHtml: page.html,
    ...(input.compliancePages?.homeHtml ? { homeHtml: input.compliancePages.homeHtml } : {}),
    ...(input.compliancePages?.contactHtml ? { contactHtml: input.compliancePages.contactHtml } : {}),
    ...(input.compliancePages?.aboutHtml ? { aboutHtml: input.compliancePages.aboutHtml } : {}),
    ...(input.compliancePages?.privacyHtml ? { privacyHtml: input.compliancePages.privacyHtml } : {}),
    ...(input.compliancePages?.privacyPageAvailability
      ? { privacyPageAvailability: input.compliancePages.privacyPageAvailability }
      : {}),
    ...(input.compliancePages?.productListHtml ? { productListHtml: input.compliancePages.productListHtml } : {}),
    ...(typeof complianceFinalUrl === 'string' && complianceFinalUrl ? { finalUrl: complianceFinalUrl } : {}),
    ...(input.compliancePages?.brandName ? { brandName: input.compliancePages.brandName } : {}),
    ...(input.compliancePages?.socialLinkAvailability ? { socialLinkAvailability: input.compliancePages.socialLinkAvailability } : {}),
  })
  const developmentDimensions = buildDevelopmentDimensions()
  const trustPerfDimension = buildNotApplicableTrustPerfDimension()

  const contentDimension = buildScoredDimension({
    key: 'content',
    label: '内容质量',
    weight: CONTENT_WEIGHT,
    groups: contentGroups,
    missingDataMeansMissing: true,
    maxScoreOverride: 100,
    scoreOverride: contentAssessment.result.totalScore ?? contentAssessment.result.scoredSubtotal,
    summaryOverride: contentDimensionSummary(contentAssessment.result),
  })

  const complianceDimension = buildComplianceDimension(complianceAssessment)

  const dimensions: Phase1AuditDimension[] = [
    contentDimension,
    developmentDimensions.ga,
    developmentDimensions.ads,
    complianceDimension,
    trustPerfDimension,
  ]

  const allChecks = dimensions.flatMap((dimension) => dimension.checks)
  const auditCounts = countChecks(allChecks)
  const includedDimensions = [contentDimension, complianceDimension, trustPerfDimension]
    .filter((dimension) => dimension.includedInPhase1Score)
  const enabledWeightTotal = includedDimensions.reduce(
    (sum, dimension) => sum + dimension.enabledWeight,
    0,
  )
  const phase1Score = enabledWeightTotal === 0
    ? 0
    : clampScore(Math.round(
      includedDimensions.reduce(
        (sum, dimension) => sum + dimension.score * dimension.weight,
        0,
      ) / enabledWeightTotal,
    ))

  const strengths = buildStrengths(allChecks)
  const improvements = buildImprovements(allChecks)
  const projectedUplift = rebuildProjectedUplift({
    currentScore: phase1Score,
    improvements,
    includedDimensions: includedDimensions.map((dimension) => dimension.key),
    includedWeightTotal: enabledWeightTotal,
  })
  const urgency = resolveUrgency(phase1Score)

  return {
    summary: {
      phase1Score,
      grade: resolveGrade(phase1Score),
      urgency: urgency.level,
      urgencyLabel: urgency.label,
      handlingSla: urgency.sla,
      contentScore: contentDimension.score,
      complianceScore: complianceDimension.score,
      enabledDimensionCount: includedDimensions.length,
      plannedDimensionCount: 5,
      auditCounts,
      coverage: {
        content: contentDimension.status,
        ga: 'development',
        ads: 'development',
        compliance: complianceDimension.status,
        trustPerf: trustPerfDimension.status,
        enabledWeightTotal,
        plannedWeightTotal: PLANNED_WEIGHT_TOTAL,
      },
      searchTerm,
      ...(searchTerms.length > 0 ? { searchTerms } : {}),
      ruleVersion: PHASE1_AUDIT_RULE_VERSION,
    },
    dimensions,
    strengths,
    improvements,
    projectedUplift,
    advice: buildAdvice(improvements, urgency.level),
  }
}

function contentDimensionSummary(result: ContentScoreV23Result): string {
  if (result.totalScore !== null) {
    return `内容得分 ${result.totalScore}/100。`
  }
  const parts = [`内容已核验 ${result.scoredSubtotal}/${result.scoredBaseMaximum} 个基础分`]
  if (result.accuracyScore === null) {
    parts.push('准确性因未绑定 QA Profile 不适用')
  }
  if (result.baseScore === null) {
    parts.push('最终分待补充语义、资产或首屏数据')
  }
  return `${parts.join('；')}。`
}

function buildContentAssessment(
  html: string,
  searchTerms: string[],
  contentFacts?: Phase1AuditInput['contentFacts'],
): { groups: GroupDraft[]; result: ContentScoreV23Result } {
  const analyzed = analyzeContentV23Html(html, searchTerms.length > 0 ? searchTerms : null)
  const intent = resolvePageIntent(contentFacts)
  const result = scoreContentV23({
    ...analyzed,
    messageMatch: {
      ...analyzed.messageMatch,
      ...(intent ? { intent } : {}),
    },
    cwv: {
      ...analyzed.cwv,
      ...(contentFacts?.heroImage ? { heroImage: contentFacts.heroImage } : {}),
    },
    relevance: {
      ...analyzed.relevance,
      ...(contentFacts?.heroImage?.width && contentFacts.heroImage.height
        ? { primaryImage: contentFacts.heroImage }
        : {}),
    },
  })

  return {
    result,
    groups: result.groups.map((group) => ({
      id: group.id,
      label: group.label,
      checks: group.checks.map((check) => {
        const status = check.status === 'missing_data'
          ? 'missing_data' as const
          : check.status === 'not_applicable'
            ? 'not_applicable' as const
            : check.score === 0
              ? 'failed' as const
              : 'passed' as const
        const sourceValue = status === 'missing_data'
          ? 'missing_data'
          : status === 'not_applicable'
            ? 'not_applicable'
            : '页面 HTML'
        return {
          id: check.id,
          label: check.label,
          description: check.description,
          status,
          score: status === 'missing_data' ? 0 : check.score,
          maxScore: check.maxScore,
          detail: status === 'missing_data' || status === 'not_applicable'
            ? check.missingReason ?? (status === 'not_applicable'
              ? '未绑定 QA Profile，准确性不适用。'
              : '缺少核验所需数据。')
            : `已经按照规则核验，得分 ${check.score}/${check.maxScore}。`,
          evidence: (check.id === 'cwv-lcp' || check.id === 'cr-image-quality') && contentFacts?.heroImage
            ? heroImageEvidence(contentFacts.heroImage)
            : [
                evidence('score-source', '数据来源', sourceValue),
                ...messageMatchTermEvidence(check.id, searchTerms, contentFacts?.keywordIntentResults),
              ],
          suggestion: status === 'missing_data' || status === 'not_applicable'
            ? ''
            : check.score === 0
              ? '按照该项规则补齐页面内容或结构。'
              : '当前项已满足可核验标准。',
          severity: status === 'missing_data' || status === 'not_applicable'
            ? 'info' as const
            : check.score === 0
              ? 'warning' as const
              : 'ok' as const,
        }
      }),
    })),
  }
}

function heroImageEvidence(
  image: NonNullable<NonNullable<Phase1AuditInput['contentFacts']>['heroImage']>,
): Phase1AuditEvidence[] {
  return [
    ...(image.url ? [evidence('hero-image', '首屏图片', image.url)] : []),
    ...(image.device ? [evidence('hero-image', '检测设备', image.device)] : []),
    evidence('hero-image', '图片格式', image.format === 'webp' ? 'WebP' : image.format.toUpperCase()),
    evidence('hero-image', '资源大小', `${image.bytes ?? 0} bytes`),
    ...(image.width && image.height
      ? [evidence('hero-image', '图片尺寸', `${image.width}×${image.height}`)]
      : []),
  ]
}

function verifiedCheckScore(
  checks: Array<{ status: Phase1AuditCheckStatus; score: number | null; maxScore: number }>,
): { earned: number; max: number; score: number } | null {
  const verified = checks.filter((check) => check.status !== 'missing_data' && check.status !== 'not_applicable')
  const max = verified.reduce((sum, check) => sum + check.maxScore, 0)
  if (max <= 0) return null
  const earned = verified.reduce((sum, check) => sum + (check.score ?? 0), 0)
  return {
    earned,
    max,
    score: Math.round(earned / max * 1000) / 10,
  }
}

function buildComplianceDimension(result: ComplianceV23Result): Phase1AuditDimension {
  const groups: GroupDraft[] = result.groups.map((group) => ({
    id: group.id,
    label: group.label,
    checks: group.checks.map((check) => ({
      id: check.id,
      label: check.label,
      description: check.description,
      status: check.status,
      score: check.status === 'missing_data' ? 0 : check.score,
      maxScore: check.maxScore,
      detail: check.detail,
      evidence: check.evidence,
      suggestion: check.suggestion,
      severity: check.severity,
    })),
  }))
  const checks = groups.flatMap((group) =>
    group.checks.map((check) => ({
      ...check,
      groupId: group.id,
      groupLabel: group.label,
      dimensionKey: 'compliance' as const,
    })),
  )
  const missingCount = checks.filter((check) => check.status === 'missing_data').length
  const verified = verifiedCheckScore(checks)
  const normalizedScore = result.isComplete
    ? (result.normalizedScore ?? verified?.score ?? 0)
    : (verified?.score ?? Math.round(result.rawScore / result.rawMaxScore * 1000) / 10)
  const included = result.isComplete || verified !== null

  return {
    key: 'compliance',
    label: '合规核验',
    status: result.isComplete ? 'available' : 'missing_data',
    score: normalizedScore,
    // score is normalized for Phase 1 weighting; the C/W/P raw 20/16/30 split is kept in groups and summary.
    maxScore: 100,
    weight: COMPLIANCE_WEIGHT,
    enabledWeight: included ? COMPLIANCE_WEIGHT : 0,
    includedInPhase1Score: included,
    summary: result.isComplete
      ? `合规原始分 ${result.rawScore}/${result.rawMaxScore}，标准化 ${normalizedScore}/100。`
      : verified
        ? `合规已核验 ${verified.earned}/${verified.max} 分，按已核验项折算 ${normalizedScore}/100 并计入综合得分；${missingCount} 项缺少数据，未按 0 分计入。`
        : `合规已核验 ${result.rawScore}/${result.rawMaxScore} 分；${missingCount} 项缺少数据，不参与本次综合得分。`,
    groups: groups.map((group) => ({
      id: group.id,
      label: group.label,
      score: group.checks.reduce((sum, check) => sum + (check.score ?? 0), 0),
      maxScore: group.checks.reduce((sum, check) => sum + check.maxScore, 0),
      checks: checks.filter((check) => check.groupId === group.id),
    })),
    checks,
  }
}

function buildContentGroups(page: ExtractedPage, searchTerm: string | null): GroupDraft[] {
  return [
    {
      id: 'message-match',
      label: 'Message Match',
      checks: buildMessageMatchChecks(page, searchTerm),
    },
    {
      id: 'content-structure',
      label: '内容与信息结构',
      checks: [
        binaryCheck({
          id: 'content-unique-h1',
          label: 'H1 唯一性',
          description: '页面应有且仅有一个主标题 H1。',
          maxScore: 5,
          passed: page.h1Texts.length === 1,
          detailPass: '页面包含唯一 H1。',
          detailFail: page.h1Texts.length === 0 ? '页面缺少 H1。' : `页面包含 ${page.h1Texts.length} 个 H1。`,
          suggestion: '保留一个清晰的主标题，并移除重复 H1。',
          evidence: evidence('h1-count', 'H1 数量', String(page.h1Texts.length)),
          severity: 'critical',
        }),
        binaryCheck({
          id: 'content-body-depth',
          label: '正文深度',
          description: '正文应具备足够信息深度。',
          maxScore: 5,
          passed: page.bodyText.length >= 300,
          detailPass: `正文字符数 ${page.bodyText.length}，满足深度要求。`,
          detailFail: `正文字符数 ${page.bodyText.length}，低于 300。`,
          suggestion: '补充产品说明、场景与参数，使正文不少于 300 字。',
          evidence: evidence('body-length', '正文字符数', String(page.bodyText.length)),
          severity: 'warning',
        }),
        binaryCheck({
          id: 'content-value-proposition',
          label: '价值主张',
          description: '首屏附近应出现可识别的价值主张。',
          maxScore: 5,
          passed: page.hasValueProposition,
          detailPass: '检测到价值主张相关文案。',
          detailFail: '未检测到清晰价值主张。',
          suggestion: '在首屏用一句话说明核心收益或差异化卖点。',
          evidence: evidence('value-proposition', '价值主张', page.hasValueProposition ? 'present' : 'missing'),
          severity: 'warning',
        }),
        binaryCheck({
          id: 'content-product-service',
          label: '产品/服务信息',
          description: '页面应包含产品或服务说明。',
          maxScore: 5,
          passed: page.hasProductServiceInfo,
          detailPass: '检测到产品/服务信息区块。',
          detailFail: '缺少产品或服务说明。',
          suggestion: '增加产品规格、服务范围或适用场景说明。',
          evidence: evidence('product-service', '产品服务信息', page.hasProductServiceInfo ? 'present' : 'missing'),
          severity: 'warning',
        }),
        binaryCheck({
          id: 'content-supporting-blocks',
          label: 'FAQ/参数/案例区块',
          description: '页面应包含 FAQ、参数或案例等可识别支撑区块。',
          maxScore: 5,
          passed: page.hasFaq || page.hasParamsOrSpecs || page.hasCaseOrProof,
          detailPass: '检测到 FAQ、参数或案例支撑区块。',
          detailFail: '未检测到 FAQ、参数或案例区块。',
          suggestion: '补充 FAQ、参数表或客户案例以增强信息完整度。',
          evidence: evidence(
            'supporting-blocks',
            '支撑区块',
            [
              page.hasFaq ? 'faq' : null,
              page.hasParamsOrSpecs ? 'params' : null,
              page.hasCaseOrProof ? 'case' : null,
            ].filter(Boolean).join(',') || 'none',
          ),
          severity: 'info',
        }),
      ],
    },
    {
      id: 'conversion-path',
      label: 'CTA 与转化路径',
      checks: [
        binaryCheck({
          id: 'cta-presence',
          label: 'CTA 清晰可见',
          description: '页面应包含转化导向的 CTA。',
          maxScore: 7,
          passed: page.hasCta,
          detailPass: '检测到转化 CTA。',
          detailFail: '未检测到转化 CTA。',
          suggestion: '添加 Get Quote / Contact / Request 等明确行动按钮。',
          evidence: evidence('cta', 'CTA', page.hasCta ? 'present' : 'missing'),
          severity: 'critical',
        }),
        binaryCheck({
          id: 'cta-form',
          label: '表单存在',
          description: '页面应提供表单或等价转化入口。',
          maxScore: 5,
          passed: page.hasForm,
          detailPass: '检测到表单。',
          detailFail: '未检测到表单。',
          suggestion: '添加询盘表单，缩短转化路径。',
          evidence: evidence('form', '表单', page.hasForm ? 'present' : 'missing'),
          severity: 'warning',
        }),
        binaryCheck({
          id: 'cta-field-count',
          label: '表单字段数量',
          description: '表单字段应控制在 5 个以内。',
          maxScore: 4,
          passed: !page.hasForm || page.formFieldCount <= 5,
          detailPass: page.hasForm
            ? `表单字段数 ${page.formFieldCount}，符合要求。`
            : '无表单时不因字段数扣分。',
          detailFail: `表单字段数 ${page.formFieldCount}，超过 5 个。`,
          suggestion: '精简表单字段，优先保留姓名、邮箱、电话与需求。',
          evidence: evidence('form-fields', '字段数', String(page.formFieldCount)),
          severity: 'info',
        }),
        binaryCheck({
          id: 'cta-contact',
          label: '联系方式可找到',
          description: '页面应展示电话、邮箱或地址等联系方式。',
          maxScore: 4,
          passed: page.hasPhone || page.hasEmail || page.hasAddress,
          detailPass: '检测到联系方式。',
          detailFail: '未检测到电话、邮箱或地址。',
          suggestion: '在页脚或表单附近展示可联系的电话、邮箱或地址。',
          evidence: evidence(
            'contact',
            '联系方式',
            [
              page.hasPhone ? 'phone' : null,
              page.hasEmail ? 'email' : null,
              page.hasAddress ? 'address' : null,
            ].filter(Boolean).join(',') || 'none',
          ),
          severity: 'warning',
        }),
        binaryCheck({
          id: 'cta-privacy-hint',
          label: '表单隐私提示',
          description: '表单附近应提示隐私政策。',
          maxScore: 3,
          passed: !page.hasForm || page.hasPrivacyNoticeNearForm || page.hasPrivacyLink,
          detailPass: '表单附近或页面中存在隐私提示。',
          detailFail: '表单缺少隐私提示。',
          suggestion: '在提交按钮附近添加隐私政策链接或同意提示。',
          evidence: evidence('privacy-hint', '隐私提示', page.hasPrivacyNoticeNearForm || page.hasPrivacyLink ? 'present' : 'missing'),
          severity: 'warning',
        }),
        binaryCheck({
          id: 'cta-trust',
          label: '基础信任元素',
          description: '页面应包含认证、案例或质保等信任元素。',
          maxScore: 2,
          passed: page.hasTrustSignal,
          detailPass: '检测到基础信任元素。',
          detailFail: '缺少基础信任元素。',
          suggestion: '补充认证、质保、客户评价或工厂资质信息。',
          evidence: evidence('trust', '信任元素', page.hasTrustSignal ? 'present' : 'missing'),
          severity: 'info',
        }),
      ],
    },
    {
      id: 'static-technical',
      label: '静态技术质量',
      checks: [
        binaryCheck({
          id: 'tech-viewport',
          label: 'Viewport Meta',
          description: '页面应声明移动端 viewport。',
          maxScore: 3,
          passed: page.hasViewport,
          detailPass: '检测到 viewport meta。',
          detailFail: '缺少 viewport meta。',
          suggestion: '添加 <meta name="viewport" content="width=device-width, initial-scale=1">。',
          evidence: evidence('viewport', 'viewport', page.hasViewport ? 'present' : 'missing'),
          severity: 'warning',
        }),
        binaryCheck({
          id: 'tech-image-alt',
          label: '图片 Alt',
          description: '图片应提供有意义的 alt 文本。',
          maxScore: 3,
          passed: page.imageTags.length === 0 || page.imageTags.every((tag) => /\balt=["'][^"']+["']/i.test(tag)),
          detailPass: '图片 alt 覆盖完整或页面无图片。',
          detailFail: '存在缺少有效 alt 的图片。',
          suggestion: '为每张图片补充描述性 alt。',
          evidence: evidence('image-alt', '图片数', String(page.imageTags.length)),
          severity: 'warning',
        }),
        binaryCheck({
          id: 'tech-image-dimensions',
          label: '图片尺寸属性',
          description: '图片应声明 width/height，降低布局偏移风险。',
          maxScore: 3,
          passed: page.imageTags.length === 0 || page.imageTags.every((tag) => /\bwidth=/i.test(tag) && /\bheight=/i.test(tag)),
          detailPass: '图片尺寸属性完整或页面无图片。',
          detailFail: '存在缺少 width/height 的图片。',
          suggestion: '为图片补充 width 与 height 属性。',
          evidence: evidence('image-dimensions', '图片数', String(page.imageTags.length)),
          severity: 'info',
        }),
        binaryCheck({
          id: 'tech-image-format',
          label: '图片格式',
          description: '优先使用 WebP/AVIF 等现代图片格式。',
          maxScore: 2,
          passed: page.imageTags.length === 0 || page.imageTags.some((tag) => /\.(webp|avif)(["'?]|$)/i.test(tag)),
          detailPass: '检测到现代图片格式或页面无图片。',
          detailFail: '未检测到 WebP/AVIF 图片。',
          suggestion: '将主图转换为 WebP 或 AVIF。',
          evidence: evidence('image-format', '现代格式', page.imageTags.some((tag) => /\.(webp|avif)/i.test(tag)) ? 'present' : 'missing'),
          severity: 'info',
        }),
        binaryCheck({
          id: 'tech-lazy-loading',
          label: '图片 Lazy Loading',
          description: '非首屏图片应启用 lazy loading。',
          maxScore: 2,
          passed: page.imageTags.length === 0 || page.imageTags.some((tag) => /\bloading=["']lazy["']/i.test(tag)),
          detailPass: '检测到 lazy loading 或页面无图片。',
          detailFail: '图片未启用 lazy loading。',
          suggestion: '为非首屏图片添加 loading="lazy"。',
          evidence: evidence('lazy', 'lazy loading', page.imageTags.some((tag) => /\bloading=["']lazy["']/i.test(tag)) ? 'present' : 'missing'),
          severity: 'info',
        }),
        binaryCheck({
          id: 'tech-html-structure',
          label: 'HTML 基础结构',
          description: '页面应包含 html/head/body 基础结构。',
          maxScore: 2,
          passed: /<html\b/i.test(page.html) && /<head\b/i.test(page.html) && /<body\b/i.test(page.html),
          detailPass: '检测到基础 HTML 结构。',
          detailFail: '缺少完整的 html/head/body 结构。',
          suggestion: '使用完整 HTML 文档结构输出页面。',
          evidence: evidence('html-structure', '结构', 'html/head/body'),
          severity: 'warning',
        }),
        binaryCheck({
          id: 'tech-duplicate-ids',
          label: '重复 ID',
          description: '页面元素 ID 不应重复。',
          maxScore: 2,
          passed: page.duplicateIdCount === 0,
          detailPass: '未发现重复 ID。',
          detailFail: `发现 ${page.duplicateIdCount} 个重复 ID。`,
          suggestion: '确保每个 id 在页面中唯一。',
          evidence: evidence('duplicate-ids', '重复 ID 数', String(page.duplicateIdCount)),
          severity: 'warning',
        }),
        binaryCheck({
          id: 'tech-blocking-scripts',
          label: '阻塞脚本预检',
          description: '应避免在 head 中使用无 defer/async 的阻塞脚本。',
          maxScore: 2,
          passed: !page.hasBlockingScript,
          detailPass: '未检测到明显阻塞脚本。',
          detailFail: '检测到可能阻塞渲染的脚本。',
          suggestion: '为脚本添加 defer/async，或移出关键渲染路径。',
          evidence: evidence('blocking-script', '阻塞脚本', page.hasBlockingScript ? 'present' : 'absent'),
          severity: 'info',
        }),
        binaryCheck({
          id: 'tech-document-size',
          label: '文档体积预检',
          description: 'HTML 文档体积应保持在合理范围。',
          maxScore: 1,
          passed: page.documentBytes <= 200_000,
          detailPass: `文档约 ${page.documentBytes} 字节。`,
          detailFail: `文档约 ${page.documentBytes} 字节，超过 200KB 预检阈值。`,
          suggestion: '精简内联资源与重复标记，控制 HTML 体积。',
          evidence: evidence('document-bytes', '文档字节', String(page.documentBytes)),
          severity: 'info',
        }),
      ],
    },
  ]
}

function buildMessageMatchChecks(page: ExtractedPage, searchTerm: string | null): CheckDraft[] {
  const placements: Array<{
    id: string
    label: string
    description: string
    maxScore: number
    value: string
    suggestion: string
  }> = [
    {
      id: 'mm-h1',
      label: 'H1 包含搜索词',
      description: '主标题应包含可追溯 Search Term。',
      maxScore: 10,
      value: page.h1Texts[0] ?? '',
      suggestion: '将 Search Term 自然写入 H1。',
    },
    {
      id: 'mm-first100',
      label: '正文开头包含搜索词',
      description: '正文开头应强化 Search Term。',
      maxScore: 8,
      value: page.first100,
      suggestion: '在首段自然提及 Search Term。',
    },
    {
      id: 'mm-title',
      label: 'Title 包含搜索词',
      description: '页面 Title 应包含 Search Term。',
      maxScore: 6,
      value: page.title,
      suggestion: '调整 Title，使其包含 Search Term。',
    },
    {
      id: 'mm-description',
      label: 'Description 包含搜索词',
      description: 'Meta Description 应包含 Search Term。',
      maxScore: 6,
      value: page.metaDescription,
      suggestion: '在 Description 中复述 Search Term 与核心卖点。',
    },
  ]

  if (!searchTerm) {
    return placements.map((item) => ({
      id: item.id,
      label: item.label,
      description: item.description,
      status: 'missing_data' as const,
      score: 0,
      maxScore: item.maxScore,
      detail: '缺少可追溯 Search Term，无法完成 Message Match 核验。',
      evidence: [evidence('search-term', 'Search Term', 'missing')],
      suggestion: item.suggestion,
      severity: 'critical' as const,
    }))
  }

  return placements.map((item) => {
    const matched = containsTerm(item.value, searchTerm)
    return {
      id: item.id,
      label: item.label,
      description: item.description,
      status: matched ? 'passed' as const : 'failed' as const,
      score: matched ? item.maxScore : 0,
      maxScore: item.maxScore,
      detail: matched
        ? `已在目标位置匹配到 Search Term「${searchTerm}」。`
        : `目标位置未包含 Search Term「${searchTerm}」。`,
      evidence: [
        evidence('search-term', 'Search Term', searchTerm),
        evidence('placement', item.label, clip(item.value, 120)),
      ],
      suggestion: item.suggestion,
      severity: matched ? 'ok' as const : 'critical' as const,
    }
  })
}

function buildComplianceGroups(page: ExtractedPage): GroupDraft[] {
  return [
    {
      id: 'privacy-disclosure',
      label: '隐私与披露',
      checks: [
        binaryCheck({
          id: 'compliance-privacy-link',
          label: '隐私政策链接',
          description: '页面应提供隐私政策链接。',
          maxScore: 12,
          passed: page.hasPrivacyLink,
          detailPass: '检测到隐私政策链接。',
          detailFail: '缺少隐私政策链接。',
          suggestion: '在页脚或表单附近添加隐私政策链接。',
          evidence: evidence('privacy-link', '隐私链接', page.hasPrivacyLink ? 'present' : 'missing'),
          severity: 'critical',
        }),
        binaryCheck({
          id: 'compliance-form-privacy',
          label: '表单隐私提示',
          description: '若存在表单，应附带隐私提示。',
          maxScore: 8,
          passed: !page.hasForm || page.hasPrivacyNoticeNearForm || page.hasPrivacyLink,
          detailPass: '表单隐私提示满足要求。',
          detailFail: '表单缺少隐私提示。',
          suggestion: '在表单提交区补充隐私政策同意提示。',
          evidence: evidence('form-privacy', '表单隐私提示', page.hasPrivacyNoticeNearForm ? 'present' : 'missing'),
          severity: 'warning',
        }),
        binaryCheck({
          id: 'compliance-privacy-text',
          label: '隐私披露文本',
          description: '页面应出现隐私相关披露文本或链接文案。',
          maxScore: 5,
          passed: page.hasPrivacyLink || /\bprivacy\b|\b隐私\b/i.test(page.bodyText),
          detailPass: '检测到隐私披露文本。',
          detailFail: '缺少隐私披露文本。',
          suggestion: '补充隐私政策说明或链接文案。',
          evidence: evidence('privacy-text', '隐私文本', /\bprivacy\b|\b隐私\b/i.test(page.bodyText) ? 'present' : 'missing'),
          severity: 'warning',
        }),
      ],
    },
    {
      id: 'business-identity',
      label: '主体信息与联系',
      checks: [
        binaryCheck({
          id: 'compliance-company-name',
          label: '公司名称',
          description: '页面应披露公司或品牌主体名称。',
          maxScore: 5,
          passed: page.hasCompanyName,
          detailPass: '检测到公司/品牌名称。',
          detailFail: '缺少公司名称。',
          suggestion: '在页脚披露完整公司名称。',
          evidence: evidence('company', '公司名称', page.hasCompanyName ? 'present' : 'missing'),
          severity: 'warning',
        }),
        binaryCheck({
          id: 'compliance-phone',
          label: '联系电话',
          description: '页面应提供可识别电话。',
          maxScore: 5,
          passed: page.hasPhone,
          detailPass: '检测到联系电话。',
          detailFail: '缺少联系电话。',
          suggestion: '补充可拨打的联系电话。',
          evidence: evidence('phone', '电话', page.hasPhone ? 'present' : 'missing'),
          severity: 'warning',
        }),
        binaryCheck({
          id: 'compliance-email',
          label: '联系邮箱',
          description: '页面应提供联系邮箱。',
          maxScore: 5,
          passed: page.hasEmail,
          detailPass: '检测到联系邮箱。',
          detailFail: '缺少联系邮箱。',
          suggestion: '补充企业联系邮箱。',
          evidence: evidence('email', '邮箱', page.hasEmail ? 'present' : 'missing'),
          severity: 'warning',
        }),
        binaryCheck({
          id: 'compliance-address',
          label: '联系地址',
          description: '页面应提供地址信息。',
          maxScore: 5,
          passed: page.hasAddress,
          detailPass: '检测到地址信息。',
          detailFail: '缺少地址信息。',
          suggestion: '在页脚补充办公或工厂地址。',
          evidence: evidence('address', '地址', page.hasAddress ? 'present' : 'missing'),
          severity: 'info',
        }),
        binaryCheck({
          id: 'compliance-identity-meta',
          label: '经营年限/国家',
          description: '页面宜披露经营年限或所在国家。',
          maxScore: 5,
          passed: page.hasYearsInBusiness || page.hasCountry,
          detailPass: '检测到经营年限或国家信息。',
          detailFail: '缺少经营年限与国家信息。',
          suggestion: '补充 Since/Founded 年份或运营国家。',
          evidence: evidence(
            'identity-meta',
            '主体补充信息',
            [
              page.hasYearsInBusiness ? 'years' : null,
              page.hasCountry ? 'country' : null,
            ].filter(Boolean).join(',') || 'none',
          ),
          severity: 'info',
        }),
      ],
    },
    {
      id: 'required-metadata',
      label: '必要元数据与披露',
      checks: [
        binaryCheck({
          id: 'compliance-title',
          label: 'Title 披露',
          description: '页面应有非空 Title。',
          maxScore: 7,
          passed: page.title.trim().length > 0,
          detailPass: '检测到 Title。',
          detailFail: '缺少 Title。',
          suggestion: '添加描述页面主题的 Title。',
          evidence: evidence('title', 'Title', clip(page.title, 80) || 'missing'),
          severity: 'critical',
        }),
        binaryCheck({
          id: 'compliance-description',
          label: 'Description 披露',
          description: '页面应有 Meta Description。',
          maxScore: 7,
          passed: page.metaDescription.trim().length > 0,
          detailPass: '检测到 Meta Description。',
          detailFail: '缺少 Meta Description。',
          suggestion: '添加简洁的 Meta Description。',
          evidence: evidence('description', 'Description', clip(page.metaDescription, 80) || 'missing'),
          severity: 'warning',
        }),
        binaryCheck({
          id: 'compliance-h1',
          label: 'H1 披露',
          description: '页面应有 H1 作为主披露标题。',
          maxScore: 6,
          passed: page.h1Texts.length > 0,
          detailPass: '检测到 H1。',
          detailFail: '缺少 H1。',
          suggestion: '添加一个清晰的 H1。',
          evidence: evidence('h1', 'H1', clip(page.h1Texts[0] ?? '', 80) || 'missing'),
          severity: 'critical',
        }),
      ],
    },
    {
      id: 'risky-copy',
      label: '风险/绝对化/保证用语预检',
      checks: [
        binaryCheck({
          id: 'compliance-absolute-copy',
          label: '绝对化用语预检',
          description: '避免使用绝对化宣传词。',
          maxScore: 8,
          passed: !page.hasRiskyAbsoluteCopy,
          detailPass: '未发现明显绝对化用语。',
          detailFail: '检测到绝对化宣传词。',
          suggestion: '删除或改写“100%”“绝对”“最低价”等绝对化表述。',
          evidence: evidence('absolute-copy', '绝对化用语', page.hasRiskyAbsoluteCopy ? 'detected' : 'none'),
          severity: 'critical',
        }),
        binaryCheck({
          id: 'compliance-guarantee-copy',
          label: '保证承诺预检',
          description: '避免使用虚假或过强保证用语。',
          maxScore: 7,
          passed: !page.hasGuaranteeCopy,
          detailPass: '未发现过强保证用语。',
          detailFail: '检测到保证类风险用语。',
          suggestion: '改写保证承诺，改为可核验的服务承诺。',
          evidence: evidence('guarantee-copy', '保证用语', page.hasGuaranteeCopy ? 'detected' : 'none'),
          severity: 'warning',
        }),
        binaryCheck({
          id: 'compliance-competitor-copy',
          label: '竞品风险用语预检',
          description: '避免未授权竞品比较宣传。',
          maxScore: 5,
          passed: !page.hasCompetitorCopy,
          detailPass: '未发现明显竞品风险用语。',
          detailFail: '检测到竞品比较风险用语。',
          suggestion: '移除未授权竞品名称与对比宣传。',
          evidence: evidence('competitor-copy', '竞品用语', page.hasCompetitorCopy ? 'detected' : 'none'),
          severity: 'warning',
        }),
      ],
    },
    {
      id: 'link-contact-structure',
      label: '链接与联系结构',
      checks: [
        binaryCheck({
          id: 'compliance-contact-path',
          label: '联系路径',
          description: '页面应提供联系入口。',
          maxScore: 4,
          passed: page.hasContactPath || page.hasPhone || page.hasEmail || page.hasForm,
          detailPass: '检测到联系路径。',
          detailFail: '缺少联系路径。',
          suggestion: '添加 Contact 链接、表单或直接联系方式。',
          evidence: evidence('contact-path', '联系路径', page.hasContactPath ? 'present' : 'missing'),
          severity: 'warning',
        }),
        binaryCheck({
          id: 'compliance-privacy-structure',
          label: '隐私链接结构',
          description: '隐私链接应指向可识别隐私路径。',
          maxScore: 3,
          passed: page.hasPrivacyLink,
          detailPass: '隐私链接结构可用。',
          detailFail: '隐私链接结构缺失。',
          suggestion: '添加指向 /privacy 或等价路径的链接。',
          evidence: evidence('privacy-structure', '隐私链接', page.hasPrivacyLink ? 'present' : 'missing'),
          severity: 'warning',
        }),
        binaryCheck({
          id: 'compliance-external-links',
          label: '外部链接基础结构',
          description: '外部链接应使用可解析的 href。',
          maxScore: 3,
          passed: true,
          detailPass: `外部链接数 ${page.externalLinkCount}，结构可解析。`,
          detailFail: '外部链接结构异常。',
          suggestion: '确保外链使用完整可解析 URL。',
          evidence: evidence('external-links', '外链数', String(page.externalLinkCount)),
          severity: 'info',
        }),
      ],
    },
  ]
}

function buildNotApplicableTrustPerfDimension(): Phase1AuditDimension {
  const checks: Phase1AuditCheck[] = [
    {
      id: 'trust-pagespeed',
      label: '线上性能',
      description: '需要 PageSpeed/CWV 实测，当前静态评分不适用。',
      status: 'not_applicable',
      score: null,
      maxScore: 0,
      detail: '未提供 Lighthouse 或线上性能证据，本维不适用。',
      evidence: [evidence('coverage', '覆盖状态', 'not_applicable')],
      suggestion: '接入可信性能证据后再启用本维。',
      severity: 'info',
      groupId: 'online-performance',
      groupLabel: '线上性能',
      dimensionKey: 'trustPerf',
    },
  ]

  return {
    key: 'trustPerf',
    label: '信任与性能',
    status: 'not_applicable',
    score: 0,
    maxScore: 0,
    weight: 15,
    enabledWeight: 0,
    includedInPhase1Score: false,
    summary: '信任与性能暂无可用证据，不参与本次综合得分。',
    groups: groupChecks(checks),
    checks,
  }
}

function buildDevelopmentDimensions(): Record<'ga' | 'ads', Phase1AuditDimension> {
  return {
    ga: developmentDimension({
      key: 'ga',
      label: 'GA 行为',
      weight: 25,
      checks: [
        developmentCheck('ga-bounce', '跳出率', '需要 GA 归因数据，Phase 1 未启用。', 'ga-behavior', 'GA 行为'),
        developmentCheck('ga-engagement', '互动时长', '需要 GA 归因数据，Phase 1 未启用。', 'ga-behavior', 'GA 行为'),
        developmentCheck('ga-conversions', '转化数', '需要 GA 归因数据，Phase 1 未启用。', 'ga-behavior', 'GA 行为'),
      ],
    }),
    ads: developmentDimension({
      key: 'ads',
      label: '广告效果',
      weight: 20,
      checks: [
        developmentCheck('ads-cvr', '转化率', '需要 Ads 效果数据，Phase 1 未启用。', 'ads-performance', '广告效果'),
        developmentCheck('ads-volume', '转化量', '需要 Ads 效果数据，Phase 1 未启用。', 'ads-performance', '广告效果'),
        developmentCheck('ads-cpa', '成本优势', '需要 Ads 效果数据，Phase 1 未启用。', 'ads-performance', '广告效果'),
      ],
    }),
  }
}

function developmentDimension(input: {
  key: Phase1AuditDimensionKey
  label: string
  weight: number
  checks: Phase1AuditCheck[]
}): Phase1AuditDimension {
  const groups = groupChecks(input.checks)
  return {
    key: input.key,
    label: input.label,
    status: 'development',
    score: 0,
    maxScore: 0,
    weight: input.weight,
    enabledWeight: 0,
    includedInPhase1Score: false,
    summary: `${input.label}模块开发中，不参与本次综合得分。`,
    groups,
    checks: input.checks,
  }
}

function developmentCheck(
  id: string,
  label: string,
  detail: string,
  groupId: string,
  groupLabel: string,
): Phase1AuditCheck {
  const dimensionKey = id.startsWith('ga-')
    ? 'ga'
    : id.startsWith('ads-')
      ? 'ads'
      : 'trustPerf'

  return {
    id,
    label,
    description: detail,
    status: 'development',
    score: 0,
    maxScore: 0,
    detail,
    evidence: [evidence('coverage', '覆盖状态', 'development')],
    suggestion: '待相关数据源接入后启用。',
    severity: 'info',
    groupId,
    groupLabel,
    dimensionKey,
  }
}

function buildScoredDimension(input: {
  key: Phase1AuditDimensionKey
  label: string
  weight: number
  groups: GroupDraft[]
  missingDataMeansMissing: boolean
  maxScoreOverride?: number
  scoreOverride?: number
  summaryOverride?: string
}): Phase1AuditDimension {
  const checks = input.groups.flatMap((group) =>
    group.checks.map((check) => ({
      ...check,
      groupId: group.id,
      groupLabel: group.label,
      dimensionKey: input.key,
    })),
  )

  const score = input.scoreOverride ?? clampScore(checks.reduce((sum, check) => sum + (check.score ?? 0), 0))
  const maxScore = input.maxScoreOverride ?? checks.reduce((sum, check) => sum + check.maxScore, 0)
  const status = resolveDimensionStatus(checks, input.missingDataMeansMissing)

  return {
    key: input.key,
    label: input.label,
    status,
    score,
    maxScore,
    weight: input.weight,
    enabledWeight: input.weight,
    includedInPhase1Score: true,
    summary: input.summaryOverride ?? `${input.label}得分 ${score}/${maxScore}。`,
    groups: input.groups.map((group) => ({
      id: group.id,
      label: group.label,
      score: group.checks.reduce((sum, check) => sum + (check.score ?? 0), 0),
      maxScore: group.checks.reduce((sum, check) => sum + check.maxScore, 0),
      checks: checks.filter((check) => check.groupId === group.id),
    })),
    checks,
  }
}

function resolveDimensionStatus(
  checks: Phase1AuditCheck[],
  missingDataMeansMissing: boolean,
): Phase1AuditDimensionStatus {
  if (checks.some((check) => check.status === 'error')) {
    return 'failed'
  }

  if (missingDataMeansMissing && checks.some((check) => check.status === 'missing_data')) {
    return 'missing_data'
  }

  if (checks.every((check) => check.status === 'development')) {
    return 'development'
  }

  return 'available'
}

function binaryCheck(input: {
  id: string
  label: string
  description: string
  maxScore: number
  passed: boolean
  detailPass: string
  detailFail: string
  suggestion: string
  evidence: Phase1AuditEvidence
  severity: Phase1AuditCheckSeverity
}): CheckDraft {
  return {
    id: input.id,
    label: input.label,
    description: input.description,
    status: input.passed ? 'passed' : 'failed',
    score: input.passed ? input.maxScore : 0,
    maxScore: input.maxScore,
    detail: input.passed ? input.detailPass : input.detailFail,
    evidence: [input.evidence],
    suggestion: input.suggestion,
    severity: input.passed ? 'ok' : input.severity,
  }
}

function evidence(kind: string, label: string, value: string, excerpt?: string): Phase1AuditEvidence {
  return excerpt ? { kind, label, value, excerpt } : { kind, label, value }
}

function countChecks(checks: Phase1AuditCheck[]): Phase1AuditCounts {
  return {
    total: checks.length,
    passed: checks.filter((check) => check.status === 'passed').length,
    failed: checks.filter((check) => check.status === 'failed').length,
    missingData: checks.filter((check) => check.status === 'missing_data').length,
    error: checks.filter((check) => check.status === 'error').length,
    development: checks.filter((check) => check.status === 'development').length,
    notApplicable: checks.filter((check) => check.status === 'not_applicable').length,
  }
}

function buildStrengths(checks: Phase1AuditCheck[]): Phase1AuditStrength[] {
  return checks
    .filter((check) => check.status === 'passed' && check.maxScore > 0)
    .slice(0, 8)
    .map((check) => ({
      id: `strength-${check.id}`,
      label: check.label,
      detail: check.detail,
      checkId: check.id,
      dimensionKey: check.dimensionKey,
    }))
}

function buildImprovements(checks: Phase1AuditCheck[]): Phase1AuditImprovement[] {
  return checks
    .filter((check) =>
      (check.status === 'failed' || check.status === 'error')
      && check.maxScore > 0
      && (check.dimensionKey === 'content' || check.dimensionKey === 'compliance'),
    )
    .map((check) => ({
      id: `improvement-${check.id}`,
      label: check.label,
      detail: check.detail,
      suggestion: check.suggestion,
      checkId: check.id,
      dimensionKey: check.dimensionKey,
      severity: check.severity,
      recoverablePoints: Math.max(0, check.maxScore - (check.score ?? 0)),
    }))
    .sort((a, b) => b.recoverablePoints - a.recoverablePoints)
}

export function rebuildProjectedUplift(input: {
  currentScore: number
  improvements: readonly Pick<Phase1AuditImprovement, 'dimensionKey' | 'recoverablePoints'>[]
  includedDimensions: readonly Phase1AuditDimensionKey[]
  includedWeightTotal: number
}): Phase1ProjectedUplift {
  const included = new Set(input.includedDimensions)
  const includedImprovements = input.improvements.filter((item) => included.has(item.dimensionKey))
  const normalizedRecoverable = includedImprovements.reduce((sum, item) => {
    const weight = DIMENSION_WEIGHTS[item.dimensionKey as DimensionKey] ?? 0
    return input.includedWeightTotal === 0
      ? sum
      : sum + item.recoverablePoints * weight / input.includedWeightTotal
  }, 0)
  const projectedScore = clampScore(Math.round(input.currentScore + normalizedRecoverable))

  return {
    mode: 'static',
    currentScore: input.currentScore,
    projectedScore,
    recoverablePoints: projectedScore - input.currentScore,
    recoverableCheckCount: includedImprovements.length,
    businessMetrics: {
      bounceRate: 'development',
      cpa: 'development',
      conversionRate: 'development',
    },
  }
}

function buildAdvice(improvements: Phase1AuditImprovement[], urgency: Phase1AuditUrgency): string[] {
  const top = improvements
    .map((item) => item.suggestion.trim())
    .filter(Boolean)
    .slice(0, 3)
  if (top.length === 0) {
    return ['当前阶段启用维度表现稳定，可持续监测并等待更多数据源接入。']
  }

  if (urgency === 'critical' || urgency === 'high') {
    return [`优先修复高影响项：${improvements[0]?.label ?? ''}。`, ...top]
  }

  return top
}

export function resolvePhase1Urgency(score: number): { level: Phase1AuditUrgency; label: string; sla: string } {
  if (score < 50) {
    return { level: 'critical', label: '紧急优化', sla: '建议 24 小时内处理' }
  }
  if (score < 65) {
    return { level: 'high', label: '优先优化', sla: '建议 72 小时内处理' }
  }
  if (score < 80) {
    return { level: 'medium', label: '建议优化', sla: '建议 7 天内处理' }
  }
  return { level: 'low', label: '持续观察', sla: '可按迭代计划处理' }
}

function resolveUrgency(score: number): { level: Phase1AuditUrgency; label: string; sla: string } {
  return resolvePhase1Urgency(score)
}

function resolveGrade(score: number): string {
  if (score >= 90) return 'A'
  if (score >= 80) return 'B'
  if (score >= 65) return 'C'
  if (score >= 50) return 'D'
  return 'F'
}

function groupChecks(checks: Phase1AuditCheck[]): Phase1AuditGroup[] {
  const order: string[] = []
  const map = new Map<string, Phase1AuditGroup>()

  for (const check of checks) {
    let group = map.get(check.groupId)
    if (!group) {
      group = {
        id: check.groupId,
        label: check.groupLabel,
        score: 0,
        maxScore: 0,
        checks: [],
      }
      map.set(check.groupId, group)
      order.push(check.groupId)
    }
    group.checks.push(check)
    group.score += check.score ?? 0
    group.maxScore += check.maxScore
  }

  return order.map((id) => map.get(id)!)
}

function uniqueSearchTerms(values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>()
  const terms: string[] = []
  for (const value of values) {
    if (typeof value !== 'string') continue
    const trimmed = value.trim()
    if (!trimmed) continue
    const key = trimmed.toLocaleLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    terms.push(trimmed)
  }
  return terms
}

function resolvePageIntent(
  contentFacts?: Phase1AuditInput['contentFacts'],
): ContentIntentMatch | undefined {
  const ranked: Record<ContentIntentMatch, number> = {
    complete: 3,
    partial: 2,
    none: 1,
  }
  let best: ContentIntentMatch | undefined
  for (const item of contentFacts?.keywordIntentResults ?? []) {
    if (!best || ranked[item.intent] > ranked[best]) {
      best = item.intent
    }
  }
  return best ?? contentFacts?.intent
}

function messageMatchTermEvidence(
  checkId: string,
  searchTerms: string[],
  keywordIntentResults?: KeywordIntentResult[],
): Phase1AuditEvidence[] {
  if (searchTerms.length === 0) return []
  if (checkId === 'mm-intent' && keywordIntentResults?.length) {
    return keywordIntentResults.map((item) =>
      evidence('search-term-intent', item.searchTerm, item.intent),
    )
  }
  if (checkId.startsWith('mm-')) {
    return [evidence('search-term', 'Search Terms', searchTerms.join(', '))]
  }
  return []
}

function normalizeSearchTerm(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null
  }

  const normalized = normalizeText(value)
  return normalized.length > 0 ? normalized : null
}

function containsTerm(value: string, normalizedTerm: string): boolean {
  if (!normalizedTerm) {
    return false
  }

  return normalizeText(value).includes(normalizedTerm)
}

function extractPage(html: string): ExtractedPage {
  const safeHtml = typeof html === 'string' ? html : ''
  const title = firstMatchText(safeHtml, /<title\b[^>]*>([\s\S]*?)<\/title>/i)
  const metaDescription = extractMetaContent(safeHtml, 'description')
  const h1Texts = [...safeHtml.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((match) => stripTags(match[1] ?? ''))
  const bodyHtml = firstMatchText(safeHtml, /<body\b[^>]*>([\s\S]*?)<\/body>/i) || safeHtml
  const bodyText = normalizeText(
    bodyHtml
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' '),
  )
  const first100 = extractFirst100BodyTextWithoutHeadings(safeHtml)
  const imageTags = safeHtml.match(/<img\b[^>]*>/gi) ?? []
  const formFieldCount = (safeHtml.match(/<(input|select|textarea)\b/gi) ?? []).length
  const hasForm = /<form\b/i.test(safeHtml)
  const ids = [...safeHtml.matchAll(/\bid=["']([^"']+)["']/gi)].map((match) => match[1] ?? '')
  const idCounts = new Map<string, number>()
  for (const id of ids) {
    idCounts.set(id, (idCounts.get(id) ?? 0) + 1)
  }
  const duplicateIdCount = [...idCounts.values()].filter((count) => count > 1).length

  return {
    html: safeHtml,
    title: stripTags(title),
    metaDescription,
    h1Texts,
    bodyText,
    first100,
    hasViewport: /<meta\b(?=[^>]*\bname=["']viewport["'])[^>]*>/i.test(safeHtml),
    imageTags,
    formFieldCount,
    hasForm,
    hasCta: hasCta(safeHtml, bodyText),
    hasPrivacyLink: /<a\b[^>]*href=["'][^"']*(privacy|隐私)[^"']*["'][^>]*>/i.test(safeHtml)
      || /\bprivacy policy\b|\b隐私政策\b/i.test(bodyText),
    hasPrivacyNoticeNearForm: hasPrivacyNoticeNearForm(safeHtml),
    hasPhone: /(?:\+?\d[\d\s\-()]{7,}\d)/.test(bodyText) || /tel:/i.test(safeHtml),
    hasEmail: /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(bodyText) || /mailto:/i.test(safeHtml),
    hasAddress: /\b(road|street|avenue|district|city|province|china|地址|路|街|区)\b/i.test(bodyText),
    hasCompanyName: /\b(co\.?,?\s*ltd\.?|inc\.?|llc|gmbh|公司|有限公司|corporation)\b/i.test(bodyText),
    hasYearsInBusiness: /\b(since|founded|established|成立于|始于)\b/i.test(bodyText),
    hasCountry: /\b(china|usa|united states|germany|japan|canada|australia|中国|美国|德国|日本)\b/i.test(bodyText),
    hasFaq: /<details\b/i.test(safeHtml) || /\bfaq\b|\bfrequently asked\b|\b常见问题\b/i.test(bodyText),
    hasParamsOrSpecs: /\b(specification|parameter|spec|规格|参数|digging depth|bucket capacity|engine)\b/i.test(bodyText),
    hasCaseOrProof: /\b(case study|customer|testimonial|review|项目案例|客户案例)\b/i.test(bodyText),
    hasValueProposition: bodyText.length >= 40 && /\b(offer|provide|help|reliable|fast|certified|warranty|quality|solution|为您|提供|助力)\b/i.test(bodyText),
    hasProductServiceInfo: /\b(product|service|model|equipment|solution|产品|服务|型号|设备)\b/i.test(bodyText) || h1Texts.length > 0,
    hasTrustSignal: /\b(certified|warranty|iso|ce|factory|manufacturer|testimonial|review|认证|质保|工厂)\b/i.test(bodyText),
    hasContactPath: /<a\b[^>]*href=["'][^"']*(contact|联系)[^"']*["'][^>]*>/i.test(safeHtml)
      || /\bcontact us\b|\b联系我们\b/i.test(bodyText),
    externalLinkCount: (safeHtml.match(/<a\b[^>]*href=["']https?:\/\//gi) ?? []).length,
    duplicateIdCount,
    hasBlockingScript: /<head\b[\s\S]*?<script\b(?![^>]*(defer|async))[^>]*>/i.test(safeHtml),
    documentBytes: byteLength(safeHtml),
    hasRiskyAbsoluteCopy: /\b(100%\s*guaranteed|最低价|绝对|永远最低|lowest price forever)\b/i.test(bodyText)
      || /\babsolute(ly)?\b/i.test(bodyText),
    hasGuaranteeCopy: /\b(guarantee[sd]?|保证|包赚|稳赚)\b/i.test(bodyText),
    hasCompetitorCopy: /\b(beat every competitor|competitor brand|竞品|同行最低)\b/i.test(bodyText),
  }
}

function hasCta(html: string, bodyText: string): boolean {
  const hasActionNode = /(<a\b[^>]*>|<button\b[^>]*>)/i.test(html)
  const hasActionCopy = /\b(get|quote|contact|buy|order|request|start|learn|download|submit|咨询|询价|立即)\b/i.test(bodyText)
  return hasActionNode && hasActionCopy
}

function hasPrivacyNoticeNearForm(html: string): boolean {
  const forms = html.match(/<form\b[\s\S]*?<\/form>/gi) ?? []
  return forms.some((form) => /\bprivacy\b|\b隐私\b/i.test(form))
}

function extractFirst100BodyTextWithoutHeadings(html: string): string {
  const body = firstMatchText(html, /<body\b[^>]*>([\s\S]*?)<\/body>/i) || html
  const withoutHidden = body
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<h[1-6]\b[\s\S]*?<\/h[1-6]>/gi, ' ')

  return normalizeText(withoutHidden).slice(0, 100)
}

function firstMatchText(html: string, pattern: RegExp): string {
  return html.match(pattern)?.[1] ?? ''
}

function extractMetaContent(html: string, name: string): string {
  const metaTag = html.match(new RegExp(`<meta\\b(?=[^>]*\\bname=["']${escapeRegExp(name)}["'])[^>]*>`, 'i'))?.[0]
  if (!metaTag) {
    return ''
  }

  return metaTag.match(/\bcontent=["']([^"']*)["']/i)?.[1] ?? ''
}

function stripTags(value: string): string {
  return value.replace(/<[^>]*>/g, ' ')
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function clip(value: string, max: number): string {
  const normalized = value.replace(/\s+/g, ' ').trim()
  if (normalized.length <= max) {
    return normalized
  }

  return `${normalized.slice(0, max - 1)}…`
}

function byteLength(value: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(value).length
  }

  return value.length
}

function clampScore(score: number): number {
  if (!Number.isFinite(score)) {
    return 0
  }

  return Math.max(0, Math.min(100, score))
}
