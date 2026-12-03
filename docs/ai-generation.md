# AI 生成

AI 在固定流程里生成和修改内容，结果写入当前草稿，并在可视化编辑器或结构树上显示。模型配置见 [model-defaults.md](model-defaults.md)。

## 1. 生成操作

每种操作通过 `POST /api/jobs/<Job 类型>` 发起，请求带 `draftId`。

| 操作 | Job 类型 | 输入 | 结果 |
|------|----------|------|------|
| 整站结构提议 | `propose_site_structure` | 需求描述、语言；服务端默认注入该站知识库 | 结构树：必备页面、其他页面、各内容类型的分组和条目，每个节点带标题和内容要点 |
| 按结构批量生成 | `generate_nodes` | 已确认且草稿中已存在的结构树节点（后台勾选；通常先保存结构） | 逐节点覆盖区块树与搜索引擎信息；每节点成功后立即写入 |
| 生成单个页面或条目 | `generate_node` | 对象类型、标题、需求描述；服务端默认注入该站知识库 | 新建或覆盖对象并写入区块树 |
| 按指令修改 | `revise_node` | 对象、修改指令 | 修改后的区块树；指令没有涉及的区块保持原样 |
| 重写单个区块 | `rewrite_block` | 对象、区块 ID、修改指令 | 只替换这个区块的 `props` |
| 法律页面 | `generate_legal_pages` | 公司信息、已启用的连接器和插件、语言 | 隐私政策、服务条款、Cookie 政策的区块树 |
| 单页翻译 | `translate_node` | 对象、目标语言 | 先按需补全目标语言固定文字，再写入该对象目标语言文件与 `sourceHash` |
| 整站翻译 | `translate_site` | 目标语言、范围（全部或只处理需要更新的） | 先按需补全目标语言固定文字，再逐节点写入目标语言文件；每节点成功后立即写入 |
| 搜索引擎信息 | `generate_seo` | 与 `score_nodes` 相同：勾选的已有内容节点树（`nodes` + `draftId` + `locale`），可选统一要求 | 逐节点更新搜索结果标题与摘要；每节点成功后立即写入；缺失内容或生成失败为 `node_failed`，有失败则父 Job `failed` |
| 生成评分报告 | `score_nodes` | 与 `generate_nodes` 相同的节点树（`nodes` + `draftId` + `locale`） | 对每个已有内容节点强制写入 `manual_rescore` 评分报告；缺失内容为 `node_failed`，有失败则父 Job `failed` |

## 2. 区块输出

- AI 收到的区块目录来自当前主题和已启用插件：每个区块的类型名、名称、说明、字段定义。
- 模型分工：区块大纲调用使用 `AI_OUTLINE_MODEL`（未设置时回退 `AI_MODEL`）；单个区块的 `props` 与其余生成调用使用 `AI_MODEL`。配置见 [model-defaults.md](model-defaults.md)。
- 新建内容（`generate_node` 且草稿中尚无该对象）先生成语言空壳：模型只返回 `{locale:...}`，禁止回传 `ref` / `meta`；形状不对时带 reminder 再生成一次。
- 翻译（`translate_node` / `translate_site`）开始后先检查目标语言固定文字：主题/插件已有原生译文且键齐全则跳过；否则调用模型写入 `source/i18n/<targetLocale>.json`，并发出 `fixed_strings_checked`（`result` 为 `translated` 或 `skipped`）。随后翻译内容节点，要求顶层 `{locale:...}`（值为完整目标语言文件）；提示词只注入源语言文件。若模型直接返回语言文件本体，服务端先归一成 `{locale:...}`；仍不通过时带 reminder 再生成一次。校验区块树 id/type/children 与源语言一致后，按源语言文件骨架合并译文：只保留区块字段定义内的 props，媒体与链接沿用源语言；`translate_site` 单个节点失败时继续处理后续节点，已成功节点立即写入草稿。
- 生成页面区块分两步：
  1. 第一步输出区块大纲（区块类型和每个区块的内容要点），使用 `AI_OUTLINE_MODEL`。
  2. 第二步按大纲逐个生成区块的 `props`（使用 `AI_MODEL`）。每生成完一个区块就推送给前端，所以区块在画布上逐个出现。
- 每个区块的 `props` 在校验前先规范化与解析链接：
  1. `normalizeGeneratedProps`：`richtext` 字符串转为 TipTap `doc`；`link` 字符串按规则规范为 `external`（`http(s):` / `mailto:` / `tel:` / 以 `/` 开头的路径等）。
  2. `resolveGeneratedLinks`：可解析的以 `/` 开头的路径，按站点当前 locale 的公开路径索引转为 `internal`。
  3. 用 `ajv` 按区块字段定义校验；失败时把 `issues`（或等价错误详情）带回提示词再生成一次；第二次仍失败则该节点失败。
- 图片与视频字段可以引用草稿媒体库中的 `{ mediaId }`，也可以在生成中间态引用知识库素材 `{ assetId }`（见下节）。
- 站内链接只能引用已存在的对象，或者同一次结构提议里的节点。
- 每个网站只有一个独立知识库。生成时先根据节点要求与站点现状摘要规划检索词，再调用知识库服务 `/search`，只装入命中文档与关联素材。也可通过 `knowledgeDocumentIds` 显式限定范围（写入 Job 快照后原样使用，执行期不再检索；测试或程序调用可用，产品路径不依赖该字段）。资料需要供其他网站使用时先复制到目标网站。
- 检索：模型规划至多 6 条 query（可含 `role` / `pathPrefix`），按命中分数排序取 top-N（默认 8）。`/search` 在扫盘前提下做关键词打分；零命中返回空资料，禁止回退为全库。

### 2.1 知识库素材注入与提升

检索命中或显式选定的文档会附带关联 `knowledgeAssets`（来自投影 `knowledge_documents.asset_refs`，若为空则按文档与素材的 `source_path` 产品目录邻近关系补全，并写回 `asset_refs`）与 `assetOwnership`（文档→素材）。字段包括 `assetId`、`role`、`sourcePath`、`mimeType`、`caption`、`width`、`height`。无命中时不装入资料。按节点生成时只把该节点检索结果注入提示词。

系统提示与 `mediaGuidance`：事实以知识库为准；媒体只能引用清单中的 `assetId` 或草稿已有 `mediaId`；`knowledgeAssets` 为空时禁止编造 id，并去掉含必填媒体的大纲区块；`fieldShapes` 中带 `<>` 的字符串只作形状示例。按角色选用（例如禁止把 `qr_code` 当作产品主图）。

生成结果写入草稿前，`promoteKnowledgeAssets`：

1. 遍历内容中的 `{ assetId }`。
2. 若 `knowledge_assets.promoted_media[draftId]` 已有 `mediaId`，直接复用。
3. 否则从 knowledge 服务读取素材二进制，经现有 `uploadMedia` 写入当前草稿，更新 `promoted_media`，再把 props 改为 `{ mediaId }`。

保存后的页面 JSON 只含 `mediaId`；公开路径仍由渲染层解析。详见 [design/knowledge-service.md](design/knowledge-service.md) §7。

## 3. 整站生成流程

```mermaid
sequenceDiagram
  participant U as 运营
  participant Admin as 后台
  participant API as 管理 API
  participant AI as 模型接口

  U->>Admin: 填写需求
  Admin->>API: POST /api/jobs/propose_site_structure
  API->>AI: 结构提议（按需求检索知识库资料与关联素材）
  AI-->>API: 结构树
  API-->>Admin: 树形图
  U->>Admin: 增加、删除、修改、拖动节点后确认
  Admin->>API: POST /api/jobs/generate_nodes
  loop 每个节点
    API->>AI: 区块大纲与区块内容
    API->>API: promoteKnowledgeAssets（assetId → mediaId）
    API->>API: 立即写入该节点草稿
    API-->>Admin: SSE node_completed（该节点已落盘）
  end
  U->>Admin: 点开节点，在编辑器里继续修改
```

批量生成时每个节点有自己的状态：等待、生成中、完成、跳过、失败。失败的节点显示错误原文，可以单独重新生成。`generate_nodes` 的目标须已在草稿磁盘上存在（通常先「保存结构」）；本 Job 内不为缺失节点新建空壳。

## 4. Job 与进度推送

- Job 在 API 进程内的后台任务中执行，记录在 `jobs` 表，进度事件记录在 `job_events` 表。
- 前端通过 `GET /api/jobs/:jobId/events`（Hono `streamSSE`）接收进度。连接断开后重新连接，从最后收到的事件继续。
- `job_started` 的 payload 含 `nodeTotal`（本 Job 待处理节点数）。事件类型含 `node_skipped`（payload：`nodeId`、`reason`）。
- `generate_nodes` / `translate_site`：每个节点在生成或翻译与校验成功后立即写入草稿并发出 `node_completed`，不等待整批结束；进程中断时已发出 `node_completed` 的节点保留在磁盘。生成、翻译、提升素材或写入失败记为 `node_failed` 并继续后续节点。若存在失败节点，父 Job 仍为 `failed`；成功节点保持已写入。前端在「有成功或跳过、同时有失败」时显示部分完成。
- `score_nodes`：按节点树 flatten 后逐个 `runPageScore(trigger=manual_rescore)`；SSE 含 `node_started` / `node_completed` / `node_failed`。内容 `NOT_FOUND` 或评分失败记为节点失败，`node_failed.error` 为真实原因；有失败则父 Job `failed`（`details.failures` 含各节点错误），已完成节点的报告保留。
- `generate_seo`：按勾选节点树 flatten 后逐个生成并写入 `seo`；SSE 与 `score_nodes` 相同。单节点成功后立即写入草稿；有失败则父 Job `failed`，已成功节点保留。
- 生成、修改、翻译任务写入时持有草稿写入锁的规则与页面编辑相同，见 [site-collaboration.md](site-collaboration.md)。`generate_nodes` / `translate_site` 按节点短锁写入（每次 persist 取锁），模型调用期间不持锁。
- Job 与 SSE 的状态和事件类型见 [design/state-models.md](design/state-models.md)，请求响应见 [design/api-conventions.md](design/api-conventions.md)。

## 5. 写作规则

提示词要求 AI 按下面的规则写作，使内容便于搜索引擎和 AI 搜索理解与引用：

- 每个页面开头直接给出定义和结论。
- 规格、对比、价格信息用表格区块。
- 常见问题用常见问题区块。
- 数据写明来源；内容以知识库资料为准，不编造资料以外的事实。
- 每个页面只有一个主标题，标题层级连续。
- 模板已用对象 `title` 渲染 H1 的 `page` / `item` / `group` / `collection`：禁止再输出 `core/heading` 的 level 1；`contact-info.heading` 可空或与 `title` 不同。
- `pageRole` 为 `home`，或使用 `no-chrome` 一类无模板 H1 的页面：允许可见主标题（含 `theme/hero`）。
- 搜索结果标题不超过 60 个字符，摘要不超过 160 个字符。
- 所有文字使用目标语言。

## 6. 法律页面

隐私政策、服务条款、Cookie 政策根据「设置 → 常规」的公司信息，以及已启用的连接器和插件生成。例如启用了 Google Analytics 时写明统计数据的收集方式，启用了 Meta Pixel 时写明广告数据的使用方式。连接器或插件变化后，后台提示重新生成法律页面。

## 7. 失败处理

模型调用失败、输出被截断、输出不是 JSON 对象、缺少字段或者二次校验仍不通过时，直接报错。单节点 Job 标为 `failed`，草稿内容保持原样，不使用模板顶替。`generate_nodes` / `translate_site` 下单个节点的生成、翻译、提升素材或写入失败时，已发出 `node_completed` 的其他节点保留，父 Job 为 `failed`。`generate_nodes` 目标在磁盘上不存在时，Job 失败（`NOT_FOUND`），不在本 Job 内新建。
