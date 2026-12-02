# 草稿内容为空与 Contact 生成核对

日期：2026-11-30。

核对对象：生产沙箱草稿  
`sandboxId = 1d9c3bf2-6014-4f3c-be6c-8fe939da3596`  
路径：`.intermediate/production/sandboxes/1d9c3bf2-6014-4f3c-be6c-8fe939da3596/source`

## 结论

1. 编辑器能正常打开页面并渲染站点壳（页头、面包屑、页脚、模板标题）。中间主体空白或几乎空白，来自内容数据本身，不是编辑器加载失败。
2. 并非全部页面没有区块。空的是全部产品分组与全部产品条目；独立页面与列表页均有区块。
3. Home 有 1 个占位区块（站点初始化文案），视觉上接近空页。
4. Contact 英文页有过一次生成写入，相关主题/插件区块用到了，但标题与地址重复，观感不正确。页面生成路径不调用外部 skill。

## 按类型统计（该草稿全部语言文件）

| 类型 | 份数 | 有区块 | `blocks: []` |
|------|------|--------|--------------|
| 独立页面 | 16 | 16 | 0 |
| 列表页（产品 / 新闻 / 解决方案） | 6 | 6 | 0 |
| 产品分组 | 2 | 0 | 2 |
| 产品条目 | 17 | 0 | 17 |

## 各类型现状

### 产品分组与产品条目

- 代表页面：`Weichai Generator Sets`（分组）、`Weichai 50kW 50Hz Diesel Generator Set (WP4.1D66E200)`（条目）。
- 语言文件时间均为 `2026-11-30T09:11:27` 同一批写入。
- `blocks` 为空数组；摘要为空；封面未选；条目字段如 `specifications`、`gallery` 为空；部分条目分组未设置。
- 画布上可见的页面标题来自模板/`title` 元数据；条目页的 Next / Related 来自主题导航（同批兄弟条目），不是本页正文区块。
- 成因：`POST .../save-structure` 按结构树写入空壳（`shellContentFromNode`，注释写明 draft 且 blocks 为空、待生成）。正文需要再跑 `generate_nodes`（或编辑器手动加区块）。若已点过「生成所选内容」，该批产品节点仍为空，说明未写入成功（未选中、节点失败被跳过等）。

### 独立页面

- 多数仍为站点初始化默认内容，`updatedAt = 2026-11-20T00:00:00.000Z`。
- Home 英文：`core/html`，文案为 `Welcome to your new site.`（占位，不是业务首页）。
- Contact 中文：初始化默认组合——说明 HTML + 询盘表单 + 地图 + WhatsApp。
- Contact 英文：`updatedAt = 2026-11-30T09:54:55.808Z`，已覆盖为生成结果，区块为：
  1. `core/heading`（Contact Us）
  2. `theme/contact-info`（含地址、电话、邮箱，自带标题 Contact Us）
  3. `plugin/google-maps/map`
  4. `plugin/whatsapp/button`
  5. `plugin/inquiry-form/form`
- 默认模板 `page.liquid` 已用 `{{ page.title }}` 渲染一级标题，因此 Contact 英文页画面上出现模板标题 + heading 区块 + contact-info 标题，共三层标题；地址在联系信息与地图中重复。

### 列表页

- 各内容类型 index 语言文件含 `core/collection-list`，时间为 `2026-11-30T05:47:49` 一带，来自建站/集合初始化，不是产品条目正文。

## 与 AI 生成路径的关系

依据 [ai-generation.md](../ai-generation.md) 与 `services/api/src/jobs/runner.ts`：

| 步骤 | Job / 接口 | 对内容的影响 |
|------|-------------|--------------|
| 规划结构 | `propose_site_structure` | 只产出结构树，不写页面正文 |
| 保存结构 | `POST /api/drafts/:draftId/save-structure` | 新建节点为 draft 空壳，`blocks: []` |
| 生成所选内容 | `generate_nodes` | 大纲 → 逐区块生成 `props`，写入草稿 |
| 单页生成 / 修改 | `generate_node` / `revise_node` 等 | 针对单个对象 |

页面生成时模型收到的是当前主题与已启用插件的**区块目录**，按大纲选用区块类型。当前实现**不调用**外部 Agent skill（文档中的 skills 指旧 LPS 复用能力，与本路径分离；知识库操作见 [knowledge-agent-skill.md](../knowledge-agent-skill.md)）。

系统提示要求「每页只有一个主标题」，Contact 英文生成结果未遵守；联系类相关区块（`theme/contact-info`、地图、WhatsApp、询盘）有选用。

## 证据文件（相对该 sandbox `source/`）

- 空分组：`collections/...202/groups/...401/en.json`（Weichai Generator Sets）
- 空条目：`collections/...202/items/...401/en.json`（Weichai 50kW…）
- Home 占位：`pages/11111111-1111-4111-8111-111111111101/en.json`
- Contact 英文生成结果：`pages/11111111-1111-4111-8111-111111111103/en.json`
- Contact 中文默认：`pages/11111111-1111-4111-8111-111111111103/zh-CN.json`

空壳创建逻辑：`services/api/src/save-structure.ts`、`services/api/src/jobs/shell-content.ts`。  
区块生成逻辑：`services/api/src/jobs/runner.ts`（大纲后逐块生成）。  
Contact 默认区块组合：`packages/domain/src/site-defaults.ts` 的 `createPageBlocks('contact', …)`。

## 现行生成规则

与 [ai-generation.md](../ai-generation.md)、[model-defaults.md](../model-defaults.md) 一致，当前行为如下：

- 覆盖所选节点的区块树与搜索引擎信息。
- 区块生成顺序：`normalizeGeneratedProps`（`richtext` 字符串 → TipTap `doc`；`link` 字符串按规则规范）→ 可解析的 `/` 路径转 `internal` → `ajv` 失败时带 `issues` 再生成一次。
- 大纲用 `AI_OUTLINE_MODEL`（未设回退 `AI_MODEL`）；区块 `props` 用 `AI_MODEL`。
- 知识库按规划检索取 top-N=8；0 命中返回空资料，禁止回退为快照/全库。
- 进度：`job_started.nodeTotal`；事件含 `node_skipped`。`generate_nodes` 每个节点校验成功后立即写入并发 `node_completed`；有失败节点时父 Job 为 `failed`，已成功写入的节点保留；前端显示部分完成。目标须已在磁盘存在（通常先 `save-structure`）。
- 模板已用 `title` 渲染 H1 的 `page` / `item` / `group` / `collection`：禁止 `core/heading` level 1。`home` 与 `no-chrome` 一类无模板 H1 的页面允许可见主标题。
