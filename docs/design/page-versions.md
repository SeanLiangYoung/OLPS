# 页面变更副本

每次页面变更在 PostgreSQL 存一份完整页面内容副本，供查看历史与回退到当前编辑版本。本文档描述已确定的设计；代码尚未实施。

权威内容文件仍在 sandbox：`source/pages/<pageId>/`。副本只服务于历史与回退，不替代 sandbox。

## 1. 范围

- 只记录页面（`ref === 'page'`）。内容类型、分组、条目不进入本机制。
- 每次变更保存该页面目录下全部受管文件的完整快照（`page.json` + 各语言 `{locale}.json`），类似 git 每次提交保留完整树。
- 来源：`manual`（手动修改）、`ai`（AI 生成写入）、`publish`（发布成功）、`restore`（回退写回后产生的新副本）。
- 回退只写回当前编辑版本（`site_drafts` 对应 sandbox），不自动发布。线上要一致时，用户再执行「发布更改」。

## 2. 表 `page_versions`

| 字段 | 说明 |
|------|------|
| `version_id` | 主键，UUID |
| `draft_id` | 所属编辑版本，引用 `site_drafts` |
| `page_id` | 页面 ID |
| `user_id` | 触发本次变更的用户，引用 `users` |
| `source` | `manual` \| `ai` \| `publish` \| `restore` |
| `action` | `create` \| `update` \| `delete` \| `publish` \| `restore` |
| `revision` | 对应内容对象 revision；删除时为删除前 revision |
| `snapshot` | JSONB，形状见下节 |
| `job_id` | AI 写入时可选，关联 `jobs` |
| `publish_record_id` | 发布写入时可选，关联 `publish_records` |
| `restored_from_version_id` | 回退写入时可选，指向被恢复的 `version_id` |
| `created_at` | 记录时间 |

索引：`(draft_id, page_id, created_at DESC)`。

草稿删除时级联删除其 `page_versions`。

## 3. `snapshot` 形状

```ts
type PageVersionSnapshot = {
  meta: Record<string, unknown> // page.json
  locales: Record<string, Record<string, unknown>> // locale code → {locale}.json
}
```

- `create` / `update` / `publish` / `restore`：保存写入完成后的页面全文。
- `delete`：保存删除前的页面全文，便于从删除记录恢复。

## 4. 写入时机

```mermaid
flowchart LR
  ManualSave["手动 create / save / delete"] --> WriteSandbox["写入或删除 sandbox 页面文件"]
  AiJob["AI Job saveContentBatch"] --> WriteSandbox
  WriteSandbox --> InsertVersion["INSERT page_versions"]
  PublishOk["发布成功"] --> ReadPages["读取草稿全部页面"]
  ReadPages --> InsertVersion
  RestoreApi["回退 API"] --> WriteSandbox
```

- 页面 `createContent` / `saveContent` / `deleteContent` / `saveContentBatch` 在同一数据库事务内、文件写入成功后插入副本；默认 `source=manual`，AI 路径传入 `source=ai` 与 `jobId`。
- 网站发布成功后，遍历该草稿中每个页面，各插入一条 `source=publish`、`action=publish` 的副本，并写入 `publish_record_id`。
- 回退成功后插入一条 `source=restore`、`action=restore` 的副本，并写入 `restored_from_version_id`。
- 网站初始化 bootstrap 默认页面不强制写入历史；用户或 AI 首次改动该页面后再开始记录。

## 5. API

权限与普通内容编辑相同：草稿所有者，且草稿允许普通编辑。

### 5.1 历史列表

`GET /api/drafts/:draftId/pages/:pageId/versions`

- 游标分页，`created_at DESC`。
- 列表项含：`versionId`、`source`、`action`、`revision`、`createdAt`、`userId`、用于展示的标题（从 `snapshot.locales` 取请求语言，缺省取网站默认语言）。
- 列表不返回完整 `snapshot`。

### 5.2 版本详情

`GET /api/drafts/:draftId/pages/:pageId/versions/:versionId`

- 返回完整记录，含 `snapshot`。

### 5.3 回退

`POST /api/drafts/:draftId/pages/:pageId/versions/:versionId/restore`

- 将该 `snapshot` 写回当前草稿 sandbox（恢复 `meta` 与全部 `locales`；页面已删除则重建）。
- 使用现有内容写入路径与 revision 并发规则。
- 写回后插入 `source=restore` 副本。
- 不调用发布流程。
- 响应返回当前内容与新 `revision`。

## 6. 管理后台

- 页面管理列表：页面行提供「历史」入口。
- 内容编辑页：工具栏提供「变更历史」入口。
- 共用历史面板：按时间列出副本，展示来源（手动修改 / AI 生成 / 发布 / 回退）、时间、操作人；确认后恢复到当前编辑版本，并刷新编辑器内容。

## 7. 与现有机制的关系

| 机制 | 作用 |
|------|------|
| 内容 `revision`（`sha256:…`） | 单次读写的乐观并发，不保存历史 |
| sandbox Git commit | 发布 / 同步时的整站版本 |
| `publish_records` | 发布尝试与产物记录 |
| `cms_public_snapshots` | 已发布站点对外读取模型 |
| `page_versions` | 编辑版本内按页面的变更副本与回退 |

回退不会修改 `sites.published_commit_id`，也不会改写 `cms_public_snapshots`。
