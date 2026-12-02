# 托管页评分报告

保存本系统托管内容节点的评分报告。只评草稿内已托管内容，不评站外 URL。

## 1. 用途

- 针对草稿中的内容节点（`ref` + `content_id` + `locale`）产出一份可查询的评分报告。
- 报告与草稿绑定；删除草稿时级联删除其报告。
- 同一内容节点可有多条历史报告；列表与详情按 `created_at DESC` 取最新。

## 2. 触发方式

| `trigger` | 说明 |
|-----------|------|
| `content_save` | 内容保存成功后自动入队评分 |
| `manual_rescore` | 用户在后台手动重新评分 |

两种触发都写入同一张表 `page_score_reports`，字段形状一致。

## 3. `status`

| 值 | 说明 |
|----|------|
| `queued` | 已入队，尚未开始 |
| `running` | 评分进行中 |
| `completed` | 评分完成，`score` / `urgency` / `grade` / `summary` / `breakdown` 可用 |
| `failed` | 评分失败，`error` 记录原因 |

## 4. 色档规则

### 4.1 `urgency`（问题紧急度）

由总分 `score`（0–100）映射：

| 条件 | `urgency` | 界面色 |
|------|-----------|--------|
| `< 50` | `critical` | 红 |
| `< 65` | `high` | 红 |
| `< 80` | `medium` | 黄 |
| `≥ 80` | `low` | 绿 |

### 4.2 score badge（分数徽章）

| 条件 | 徽章色 |
|------|--------|
| `≥ 80` | 绿 |
| `≥ 65` | 蓝 |
| `≥ 50` | 黄 |
| `< 50` | 红 |

`urgency` 与 score badge 可同时展示：前者表达问题紧急度，后者表达分数区间。

## 5. 表 `page_score_reports`

表定义在 `services/api/src/db-schema.ts` 的 `collaborationSchemaStatements` 中，由独立升级命令 `upgradeCms` 通过 `migrateWithClient` 创建。引入本表时 `cmsUpgradeVersion` 提升为 `3`，已完成旧版本升级的数据库会再次执行结构初始化（`CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`）。

| 字段 | 类型 | 说明 |
|------|------|------|
| `report_id` | `TEXT` PK | 报告 ID |
| `draft_id` | `TEXT NOT NULL` | 所属草稿，引用 `site_drafts(draft_id)`，`ON DELETE CASCADE` |
| `ref` | `TEXT NOT NULL` | 内容引用类型，例如 `page` |
| `content_id` | `TEXT NOT NULL` | 内容节点 ID |
| `locale` | `TEXT NOT NULL` | 语言 |
| `revision` | `TEXT NOT NULL` | 评分时对应的内容 revision |
| `status` | `TEXT NOT NULL` | `queued` \| `running` \| `completed` \| `failed` |
| `score` | `DOUBLE PRECISION NULL` | 总分；未完成时为空 |
| `urgency` | `TEXT NULL` | `critical` \| `high` \| `medium` \| `low` |
| `grade` | `TEXT NULL` | 等级文案，由规则包给出 |
| `summary` | `JSONB NULL` | 摘要结构 |
| `breakdown` | `JSONB NULL` | 分项明细 |
| `rule_version` | `TEXT NULL` | 规则包版本 |
| `trigger` | `TEXT NOT NULL` | `content_save` \| `manual_rescore` |
| `error` | `TEXT NULL` | 失败原因 |
| `created_at` | `TIMESTAMPTZ NOT NULL` | 创建时间 |
| `completed_at` | `TIMESTAMPTZ NULL` | 完成时间（`completed` / `failed`） |

索引：

```sql
CREATE INDEX IF NOT EXISTS idx_page_score_reports_latest
  ON page_score_reports(draft_id, ref, content_id, locale, created_at DESC)
```

## 6. 存储层

实现位置：`services/api/src/page-scoring/store.ts`。

`report_id` 格式：`psr_` + UUID。

| 方法 | 行为 |
|------|------|
| `insertQueued({ draftId, ref, contentId, locale, revision, trigger })` | 插入 `status=queued`，`created_at=now`，评分字段为空；返回 `reportId` |
| `markRunning(reportId)` | 置为 `running` |
| `markCompleted(reportId, { score, urgency, grade, summary, breakdown, ruleVersion })` | 置为 `completed`，写入评分字段，`completed_at=now`，清空 `error` |
| `markFailed(reportId, error)` | 置为 `failed`，写入 `error`，`completed_at=now` |
| `latestByContent(draftId, ref, contentId, locale)` | 该节点最新一条完整报告；无记录返回 `null` |
| `listLatestForDraft(draftId, locale)` | 每个 `(ref, content_id)` 最新一条摘要（不含 `summary` / `breakdown` / `ruleVersion` / `draftId`；含 `error`） |

## 7. 适配层

API 进程侧把渲染 HTML 与站点上下文组装为 `@olps/page-scoring` 的 `Phase1AuditInput`，再把 `Phase1AuditResult` 映射为报告字段。实现位于 `services/api/src/page-scoring/adapt-phase1-input.ts`。

### 7.1 输入 `OlpsPhase1AdaptInput`

| 字段 | 说明 |
|------|------|
| `html` | 必填；`renderTarget` 得到的页面 HTML |
| `title` / `metaDescription` | 写入 HTML 的 `<title>` 与 `meta name="description"` |
| `companyName` | 可选；写入 `compliancePages.brandName` |
| `siteUrl` | 可选；写入 `finalUrl` |
| `locale` | 内容语言（适配层本身不改评分规则） |
| `compliancePages` | 可选同站补充页 HTML，与 `brandName` 合并后传给评分包 |

适配层不伪造 `searchTerm` / `searchTerms`；无搜索词时由评分包走缺词路径。

### 7.2 输出报告字段 `PageScoreReportFields`

| 字段 | 来源 |
|------|------|
| `score` | `summary.phase1Score` |
| `urgency` | `summary.urgency` |
| `grade` | `summary.grade` |
| `ruleVersion` | `summary.ruleVersion` |
| `summary` | 完整 `Phase1AuditResult.summary` |
| `breakdown` | `{ dimensions, strengths, improvements, projectedUplift, advice }` |

调用顺序：`buildPhase1AuditInput` → `scorePhase1Audit` → `reportFieldsFromPhase1Result`，再写入 `page_score_reports`。

## 8. 执行器

实现位置：`services/api/src/page-scoring/run-page-score.ts`。

入口：`runPageScore(context, input)`，`context` 为 `ContentContext`（含草稿 workspace 与数据库）。

### 8.0 内容保存自动触发

实现位置：`services/api/src/page-scoring/enqueue.ts`（`enqueuePageScoreAfterContentSave`）。

挂点：`services/api/src/content-sandbox.ts` 中 `writeContent`（覆盖 `createContent` / `saveContent`）与 `saveContentBatch`。两者都在**事务提交成功之后**，对本次写入的每个 content（`ref` + `contentId` + `locale` + 新 `revision`）调用入队封装。

调度方式：`queueMicrotask` 异步调用 `runPageScore({ ..., trigger: 'content_save' })`。评分失败只体现在报告 `failed`，**不会**回滚已提交的内容写入。

`writeContentInTransaction` 本身仍只负责事务内写入；自动评分挂在其成功返回并完成外层 `COMMIT` 之后，避免评分读到未提交数据。

### 8.1 输入 `RunPageScoreInput`

| 字段 | 说明 |
|------|------|
| `draftId` / `userId` | 草稿与操作者 |
| `ref` / `contentId` / `locale` / `revision` | 评分目标节点与对应内容 revision |
| `trigger` | `content_save` \| `manual_rescore` |
| `reportId` | 可选；已有 `queued` 行时传入，否则内部 `insertQueued` |

返回：`{ reportId, status: 'completed' \| 'failed' \| 'skipped' }`。执行过程中的异常由执行器捕获并写成 `failed`，不向调用方抛出。

### 8.2 触发语义

| `trigger` | 行为 |
|-----------|------|
| `content_save` | 若同一 `draftId+ref+contentId+locale+revision` 已有 `completed` 报告，返回 `skipped`（`reportId` 为已有完成报告），不新建、不重跑 |
| `manual_rescore` | 始终新建（或使用传入的 `reportId`）并跑完整条流水线 |

### 8.3 流水线

1. `markRunning(reportId)`
2. `loadWorkspace(sandbox)` 读取站点模型
3. 将 `ref` + `contentId` 解析为 `RenderTargetRef`（`page` / `collection` / `group` / `item`）
4. `renderTarget(..., mode: 'preview')` 得到 HTML
5. 读取内容节点的 `title` / `seo`，以及站点 settings 的 `company.name`、`siteUrl`
6. `buildPhase1AuditInput` → `scorePhase1Audit` → `reportFieldsFromPhase1Result`
7. `markCompleted(reportId, fields)`

任一步失败：`markFailed(reportId, errorMessage)`，返回 `{ status: 'failed' }`。

## 9. API

权限与普通内容编辑相同：`requireAuth` + `draft_owners`（草稿所有者）。路由挂载于 `services/api/src/page-scoring/routes.ts`。

### 9.1 草稿内容评分列表

`GET /api/drafts/:draftId/content-scores?locale=`

- `locale` 必填；缺省或空字符串返回 `400`（`VALIDATION_FAILED`）。
- 返回该草稿在指定语言下，各内容节点的**最新一条**报告摘要。
- 列表项含：`reportId`、`ref`、`contentId`、`locale`、`revision`、`status`、`score`、`urgency`、`grade`、`trigger`、`error`、`createdAt`、`completedAt`。
- `error`：`failed` 时为失败原因；其他状态为 `null`。
- 列表不返回完整 `summary` / `breakdown`。

响应示例：

```json
{
  "items": [
    {
      "reportId": "psr_01HXYZ",
      "ref": "page",
      "contentId": "home",
      "locale": "zh-CN",
      "revision": "rev_9f2a",
      "status": "completed",
      "score": 72.5,
      "urgency": "medium",
      "grade": "B",
      "trigger": "content_save",
      "error": null,
      "createdAt": "2026-03-01T08:00:00.000Z",
      "completedAt": "2026-03-01T08:00:12.000Z"
    }
  ]
}
```

### 9.2 单节点评分报告详情

`GET /api/drafts/:draftId/content/:ref/:id/score-report?locale=`

- `locale` 必填；缺省或空字符串返回 `400`（`VALIDATION_FAILED`）。
- 返回该节点最新一条完整报告，含 `summary`、`breakdown`、`ruleVersion`、`error`。
- 尚无报告时返回 `404`（`NOT_FOUND`）。

响应示例：

```json
{
  "reportId": "psr_01HXYZ",
  "draftId": "draft_abc",
  "ref": "page",
  "contentId": "home",
  "locale": "zh-CN",
  "revision": "rev_9f2a",
  "status": "completed",
  "score": 72.5,
  "urgency": "medium",
  "grade": "B",
  "summary": {
    "headline": "结构可用，转化引导不足",
    "topIssues": ["cta_missing", "heading_hierarchy"]
  },
  "breakdown": {
    "structure": 80,
    "conversion": 58,
    "seo": 74
  },
  "ruleVersion": "page-score@1.0.0",
  "trigger": "manual_rescore",
  "error": null,
  "createdAt": "2026-03-01T08:00:00.000Z",
  "completedAt": "2026-03-01T08:00:12.000Z"
}
```

### 9.3 手动重评 Job：`score_nodes`

`POST /api/jobs/score_nodes`

请求沿用 `generate_nodes` 的 `GenerationNodeRequest` 树：`draftId` + `locale` + `nodes`（按 `nodeId` / `ref` 展开，可含 `children`）。`nodes` 为空时校验失败。

请求体示例：

```json
{
  "draftId": "draft_abc",
  "locale": "zh-CN",
  "nodes": [
    {
      "nodeId": "11111111-1111-4111-8111-111111111101",
      "ref": "page",
      "title": "Home",
      "requirements": ""
    }
  ]
}
```

执行：

1. flatten `nodes` 树得到待评节点列表。
2. 对每个节点发 SSE `node_started`。
3. `readContent` 取当前 revision；内容不存在（`NOT_FOUND`）时发 `node_failed`，父 Job 最终为 `failed`。
4. 调用 `runPageScore({..., trigger: 'manual_rescore'})`，强制新建报告并跑完整评分。
5. 成功发 `node_completed`（payload 含 `reportId`）；`runPageScore` 返回 `failed` 时发 `node_failed`，`error` 为报告中的真实失败原因（与 `page_score_reports.error` 一致）。
6. 任一节点失败则父 Job `failed`，`details.failures` 为 `{ nodeId, error }[]`，`details.error` / 顶层失败文案为各节点错误拼接；全部成功则 `completed`。

`content_save` 自动评分不走本 Job，由 §8.0 的 `enqueuePageScoreAfterContentSave` 在保存成功后调度 `runPageScore`。

## 9.4 Admin 自动驾驶

自动驾驶页（`CmsAiPage`）在处理内容下拉中提供 `score_nodes`（文案：生成评分报告）。

- 该操作属于结构操作：与「规划网站结构」「生成所选内容」一样展示网站内容结构表。
- 运营在结构表勾选节点后，通过顶部「开始处理」发起 `POST /api/jobs/score_nodes`；请求体为勾选后的 `GenerationNode` 树（`filterSelectedGenerationNodes`），字段为 `{ draftId, locale, nodes }`。
- 未勾选任何节点时，「开始处理」禁用，不发出请求。
- 「生成评分报告」模式下结构区不展示「添加内容」「保存」「生成所选内容」；仅通过顶部「开始处理」发起。
- 「生成评分报告」下结构表为只读：名称、类型、所属列表、内容要求显示为文本，不展示「操作」列；仍可勾选节点。
- 点击「开始处理」后，网站内容结构表隐藏，整页只显示评分进度条；任务进入终态后结构表重新出现。
- 结构表增加「迫切程度」列：按节点 `contentId`（与结构 `nodeId` 一致）展示 `urgency` 色点。无报告为灰 `#c0c4cc`；`critical` / `high` 为红 `#f56c6c`；`medium` 为黄 `#e6a23c`；`low` 为绿 `#67c23a`。`queued` / `running` 使用脉冲灰点。`status=failed` 或本轮任务 `node_failed` 叠加强制 `critical` 红点；悬停优先展示 `error`（评分失败为真实渲染原因；生成任务无详情时为「生成失败」），优先于已有评分色。
- 页面在当前草稿与语言下请求 `GET /api/drafts/:draftId/content-scores?locale=`，建成 `Record<nodeId, summary>`（含 `error`）传给结构表；存在 `queued` / `running` 时短轮询；`score_nodes` Job 结束后立即刷新。

## 10. Admin 页面管理

实现位置：`apps/admin` 的 `CmsContentsPage` + `CmsPageScoreReportDrawer`；色档映射见 `page-score-display.ts`（与 §4 一致）。

### 10.1 列表「评分」列

- 页面管理（`/pages`，含 `listingAllPages`）及其他内容列表，均按 `ref` + `contentId`（行 `id`）匹配 `GET /api/drafts/:draftId/content-scores?locale=` 返回的最新摘要。
- `queued` / `running`：单元格显示 loading。
- `completed`：urgency 色点 + score 数字徽章（badge 色按 §4.2）。
- `failed`：显示失败提示；点击可打开抽屉查看 `error`。
- 无报告：灰色色点与「—」。
- 点击评分单元格或「查看报告」打开详情抽屉。

### 10.2 轮询

- `draftId` / `locale` 变化时拉取 content-scores。
- 列表中存在 `queued` / `running` 时按约 2–3 秒间隔轮询；全部进入终态（`completed` / `failed`）后停止。

### 10.3 报告详情抽屉

打开时请求 `GET /api/drafts/:draftId/content/:ref/:id/score-report?locale=`。

| 状态 | 展示 |
|------|------|
| `queued` / `running` | 抽屉内 loading；可自轮询直至终态 |
| `completed` | `score`、`urgency`、`grade`、`summary`（`headline` / `topIssues`，若有）、`breakdown` 各维度、`ruleVersion` |
| `failed` | `error` |
| `404` | 明确「当前内容无评分报告」文案 |

## 11. 示例 JSON（表行形状）

```json
{
  "report_id": "psr_01HXYZ",
  "draft_id": "draft_abc",
  "ref": "page",
  "content_id": "home",
  "locale": "zh-CN",
  "revision": "rev_9f2a",
  "status": "completed",
  "score": 72.5,
  "urgency": "medium",
  "grade": "B",
  "summary": {
    "headline": "结构可用，转化引导不足",
    "topIssues": ["cta_missing", "heading_hierarchy"]
  },
  "breakdown": {
    "structure": 80,
    "conversion": 58,
    "seo": 74
  },
  "rule_version": "page-score@1.0.0",
  "trigger": "content_save",
  "error": null,
  "created_at": "2026-03-01T08:00:00.000Z",
  "completed_at": "2026-03-01T08:00:12.000Z"
}
```
