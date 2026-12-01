import {
  CONTENT_SCORE_V23_RULE_VERSION,
  type CompanyFactsAccuracy,
  type ContentImageFact,
  type ContentScoreV23Check,
  type ContentScoreV23Group,
  type ContentScoreV23Input,
  type ContentScoreV23Result,
  type ContentTermMatch,
  type HallucinationLevel,
  type ProductFactsAccuracy,
} from './types-content-v23.js'
import { FAILED_CONVERSION_STEP_COUNT } from './analyze-content-v23-html.js'

const MISSING_REASON = '当前数据源无法核验此项，待相关事实接入后评分。'
const ACCURACY_NOT_APPLICABLE_REASON = '未绑定 QA Profile，准确性不适用。'

export function scoreContentV23(input: ContentScoreV23Input): ContentScoreV23Result {
  const groups: ContentScoreV23Group[] = [
    group('message-match', 'Message Match', 30, [
      scoredTerm('mm-h1', '搜索词出现在 H1', '精确匹配 8 / 语义匹配 5 / 未出现 0。', input.messageMatch.h1, 8, 5),
      scoredTerm('mm-first100', '搜索词出现在前 100 字', '精确匹配 7 / 语义匹配 4 / 未出现 0。', input.messageMatch.first100, 7, 4),
      scoredBoolean('mm-title', '搜索词出现在 Meta Title', '出现 5 / 未出现 0。', input.messageMatch.metaTitleMatches, 5),
      scoredBoolean('mm-description', '搜索词出现在 Meta Description', '出现 4 / 未出现 0。', input.messageMatch.metaDescriptionMatches, 4),
      scoredMap('mm-intent', '页面内容解决了搜索意图', '完全解决 6 / 部分解决 3 / 未解决 0。', input.messageMatch.intent, {
        complete: 6,
        partial: 3,
        none: 0,
      }, 6),
    ]),
    group('core-web-vitals', 'CWV 预检', 25, [
      scoredLcp(input.cwv.heroImage),
      scoredMap('cwv-cls', 'CLS（累积布局偏移）', '所有 img 有 width/height 为 8；部分为 4；全无为 0。', input.cwv.imageDimensionCoverage, {
        all: 8,
        partial: 4,
        none: 0,
      }, 8),
      scoredNumber('cwv-tbt', 'TBT（总阻塞时间）', '内联 JS <50KB 为 7；50–100KB 为 3；>100KB 为 0。', input.cwv.inlineScriptBytes, 7, (bytes) => {
        if (bytes < 50_000) return 7
        if (bytes <= 100_000) return 3
        return 0
      }),
    ]),
    group('content-relevance', '内容相关性', 25, [
      scoredMap('cr-value-proposition', '核心价值主张清晰（首屏）', '首屏 ≥20px 主张为 7；需滚动为 3；无为 0。', input.relevance.valueProposition, {
        first_viewport: 7,
        below_fold: 3,
        none: 0,
      }, 7),
      scoredMap('cr-social-proof', '社会证明（案例/评价/Logo）', '完整案例为 6；仅 Logo 为 3；无为 0。', input.relevance.socialProof, {
        case_study: 6,
        logo_only: 3,
        none: 0,
      }, 6),
      scoredNumber('cr-content-depth', '内容深度', '核心内容 ≥300 字为 5；不足为 0。', input.relevance.coreContentCharacterCount, 5, (count) => count >= 300 ? 5 : 0),
      scoredImageQuality(input.relevance.primaryImage),
      scoredBoolean('cr-mobile-responsive', '移动端适配', 'viewport meta + 响应式 CSS 为 3；无为 0。', input.relevance.hasResponsiveMobileCss, 3),
    ]),
    group('conversion-path', '转化路径', 20, [
      scoredMap('cp-cta', 'CTA 按钮清晰可见', '首屏突出 ≥120×48px 为 6；有但不突出为 3；无为 0。', input.conversion.cta ?? 'none', {
        prominent: 6,
        present: 3,
        none: 0,
      }, 6),
      scoredNumber(
        'cp-steps',
        '转化步骤 ≤ 3 步',
        '≤3 步为 5；4–5 步为 2；>5 步为 0。',
        input.conversion.conversionSteps ?? FAILED_CONVERSION_STEP_COUNT,
        5,
        (steps) => {
          if (steps <= 3) return 5
          if (steps <= 5) return 2
          return 0
        },
      ),
      scoredNumber('cp-form-fields', '表单字段 ≤ 5 个', '≤5 个为 4；6–8 个为 2；>8 个为 0。', input.conversion.formFieldCount, 4, (fields) => {
        if (fields <= 5) return 4
        if (fields <= 8) return 2
        return 0
      }),
      scoredBoolean('cp-trust-signals', '信任标识', '含隐私声明、SSL、ISO 等为 3；无为 0。', input.conversion.hasTrustSignals, 3),
      scoredBoolean('cp-footer-contact', '联系方式易于找到', 'footer 含邮箱、电话或地址为 2；无为 0。', input.conversion.hasFooterContact, 2),
    ]),
    group('content-accuracy', '内容准确性', 40, input.accuracy === undefined
      ? [
          notApplicable('ac-product-facts', '产品参数准确性', '与 QA Profile 完全一致为 15；1–2 处偏差为 8；多处为 0。', 15),
          notApplicable('ac-company-facts', '企业信息准确性', '企业名称、地址、联系方式完全一致为 10；有偏差为 0。', 10),
          notApplicable('ac-hallucinations', '无幻觉内容', '无 QA Profile 之外信息为 15；1 处幻觉为 8；多处为 0。', 15),
        ]
      : [
          scoredMap('ac-product-facts', '产品参数准确性', '与 QA Profile 完全一致为 15；1–2 处偏差为 8；多处为 0。', input.accuracy.productFacts, productAccuracyScores, 15),
          scoredMap('ac-company-facts', '企业信息准确性', '企业名称、地址、联系方式完全一致为 10；有偏差为 0。', input.accuracy.companyFacts, companyAccuracyScores, 10),
          scoredMap('ac-hallucinations', '无幻觉内容', '无 QA Profile 之外信息为 15；1 处幻觉为 8；多处为 0。', input.accuracy.hallucinations, hallucinationScores, 15),
        ]),
  ]

  const baseGroups = groups.slice(0, 4)
  const baseChecks = baseGroups.flatMap((item) => item.checks)
  const accuracyChecks = groups[4].checks
  const scoredSubtotal = sumKnown(baseChecks)
  const scoredBaseMaximum = sumMaximumForScored(baseChecks)
  const baseScore = isComplete(baseChecks) ? scoredSubtotal : null
  const accuracyScore = isComplete(accuracyChecks) ? sumKnown(accuracyChecks) : null
  const accuracyBonus = accuracyScore === null
    ? null
    : accuracyScore < 15
      ? 0
      : (accuracyScore - 15) / 25 * 10
  const totalScore = baseScore === null || accuracyScore === null
    ? null
    : accuracyScore < 15
      ? accuracyScore * 100 / 15
      : Math.min(100, baseScore + accuracyBonus!)

  return {
    ruleVersion: CONTENT_SCORE_V23_RULE_VERSION,
    groups,
    scoredSubtotal,
    scoredBaseMaximum,
    baseScore,
    accuracyScore,
    accuracyBonus,
    totalScore,
  }
}

const productAccuracyScores: Record<ProductFactsAccuracy, number> = {
  exact: 15,
  minor_deviation: 8,
  multiple_deviations: 0,
}

const companyAccuracyScores: Record<CompanyFactsAccuracy, number> = {
  exact: 10,
  mismatch: 0,
}

const hallucinationScores: Record<HallucinationLevel, number> = {
  none: 15,
  one: 8,
  multiple: 0,
}

function scoredLcp(image: ContentImageFact | undefined): ContentScoreV23Check {
  if (!image || !isFiniteNonNegative(image.bytes)) {
    return missing('cwv-lcp', 'LCP（最大内容渲染）', '首屏图 <200KB WebP 为 10；200–500KB 为 5；>500KB 为 0。', 10)
  }

  const score = image.format === 'webp' && image.bytes < 200_000
    ? 10
    : image.bytes <= 500_000
      ? 5
      : 0
  return scored('cwv-lcp', 'LCP（最大内容渲染）', '首屏图 <200KB WebP 为 10；200–500KB 为 5；>500KB 为 0。', 10, score)
}

function scoredImageQuality(image: ContentImageFact | undefined): ContentScoreV23Check {
  if (!image || !isFiniteNonNegative(image.width) || !isFiniteNonNegative(image.height)) {
    return missing('cr-image-quality', '视觉质量（图片）', 'WebP/AVIF + ≥800×600 为 4；中为 2；低为 0。', 4)
  }

  const isModern = image.format === 'webp' || image.format === 'avif'
  const highQuality = isModern && image.width >= 800 && image.height >= 600
  const mediumQuality = isModern || (image.width >= 640 && image.height >= 480)
  return scored(
    'cr-image-quality',
    '视觉质量（图片）',
    'WebP/AVIF + ≥800×600 为 4；中为 2；低为 0。',
    4,
    highQuality ? 4 : mediumQuality ? 2 : 0,
  )
}

function scoredTerm(
  id: string,
  label: string,
  description: string,
  value: ContentTermMatch | undefined,
  exactScore: number,
  semanticScore: number,
): ContentScoreV23Check {
  return scoredMap(id, label, description, value, {
    exact: exactScore,
    semantic: semanticScore,
    none: 0,
  }, exactScore)
}

function scoredBoolean(
  id: string,
  label: string,
  description: string,
  value: boolean | undefined,
  maxScore: number,
): ContentScoreV23Check {
  return value === undefined
    ? missing(id, label, description, maxScore)
    : scored(id, label, description, maxScore, value ? maxScore : 0)
}

function scoredNumber(
  id: string,
  label: string,
  description: string,
  value: number | undefined,
  maxScore: number,
  resolveScore: (value: number) => number,
): ContentScoreV23Check {
  return !isFiniteNonNegative(value)
    ? missing(id, label, description, maxScore)
    : scored(id, label, description, maxScore, resolveScore(value))
}

function scoredMap<T extends string>(
  id: string,
  label: string,
  description: string,
  value: T | undefined,
  scores: Record<T, number>,
  maxScore: number,
): ContentScoreV23Check {
  return value === undefined
    ? missing(id, label, description, maxScore)
    : scored(id, label, description, maxScore, scores[value])
}

function group(
  id: ContentScoreV23Group['id'],
  label: string,
  maxScore: number,
  checks: ContentScoreV23Check[],
): ContentScoreV23Group {
  return {
    id,
    label,
    maxScore,
    score: isComplete(checks) ? sumKnown(checks) : null,
    checks,
  }
}

function scored(
  id: string,
  label: string,
  description: string,
  maxScore: number,
  score: number,
): ContentScoreV23Check {
  return { id, label, description, maxScore, score, status: 'scored' }
}

function missing(
  id: string,
  label: string,
  description: string,
  maxScore: number,
): ContentScoreV23Check {
  return { id, label, description, maxScore, score: null, status: 'missing_data', missingReason: MISSING_REASON }
}

function notApplicable(
  id: string,
  label: string,
  description: string,
  maxScore: number,
): ContentScoreV23Check {
  return {
    id,
    label,
    description,
    maxScore,
    score: null,
    status: 'not_applicable',
    missingReason: ACCURACY_NOT_APPLICABLE_REASON,
  }
}

function isComplete(checks: ContentScoreV23Check[]): boolean {
  return checks.every((check) => check.score !== null)
}

function sumKnown(checks: ContentScoreV23Check[]): number {
  return checks.reduce((sum, check) => sum + (check.score ?? 0), 0)
}

function sumMaximumForScored(checks: ContentScoreV23Check[]): number {
  return checks.reduce((sum, check) => sum + (check.score === null ? 0 : check.maxScore), 0)
}

function isFiniteNonNegative(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}
