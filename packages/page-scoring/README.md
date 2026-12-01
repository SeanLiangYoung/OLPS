# `@olps/page-scoring`

托管页 Phase1 静态评分包。规则来自 landing-page-system 的 content v2.3 + compliance v2.3，在 OLPS 内对渲染后的 HTML 做本地评分，不访问站外 URL，不采 GA / Ads / Lighthouse。

## 迁入模块清单

- `analyze-content-v23-html.ts`
- `score-content-v23.ts`
- `types-content-v23.ts`
- `score-compliance-v23.ts`
- `types-compliance-v23.ts`
- `extract-declared-brand-name.ts`
- `normalize-text.ts`（从 LPS `score-content.ts` 抽出 `normalizeText`）
- `types-phase1-audit.ts`
- `types-final-score.ts`（`DIMENSION_WEIGHTS` 等常量）
- `score-phase1-audit.ts`（无 trust / Lighthouse 证据时 `trustPerf` 为 `not_applicable`，不计入加权）

## 不迁入清单

- `score-ga`
- `score-ads`
- `external-attribution`
- `build-compare-summary`
- 完整 `score-trust-perf` 外采
- `project-business-uplift`
- `score-compliance-lps` 主路径

## `rule_version`

| 常量 | 值 |
| --- | --- |
| `CONTENT_SCORE_V23_RULE_VERSION` | `content-score-v2.3` |
| `COMPLIANCE_V23_RULE_VERSION` | `lps-compliance-v2.3` |
| `PHASE1_AUDIT_RULE_VERSION` | `phase1-audit-v2.3` |

## 调用入口

```ts
import {
  scorePhase1Audit,
  analyzeContentV23Html,
  scoreContentV23,
  scoreComplianceV23,
  normalizeText,
  resolvePhase1Urgency,
  CONTENT_SCORE_V23_RULE_VERSION,
  COMPLIANCE_V23_RULE_VERSION,
  PHASE1_AUDIT_RULE_VERSION,
} from '@olps/page-scoring'

const result = scorePhase1Audit({
  html,
  searchTerm: 'mini excavator',
  finalUrl: 'https://example.com/',
})

// result.summary.phase1Score / urgency / grade
// result.dimensions: content + compliance 计入加权；ga/ads 为 development；trustPerf 为 not_applicable
```

### urgency 边界

- `< 50` → `critical`
- `< 65` → `high`
- `< 80` → `medium`
- `≥ 80` → `low`

可用 `resolvePhase1Urgency(score)` 单独解析。

## 脚本

```bash
npm test -w @olps/page-scoring
npm run typecheck -w @olps/page-scoring
npm run build -w @olps/page-scoring
```
