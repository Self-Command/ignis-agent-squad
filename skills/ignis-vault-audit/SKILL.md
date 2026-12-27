---
name: ignis-vault-audit
description: 对 Ignis/Obsidian vault 执行只读健康巡检——能力预检、vault 概况、断链检查、回收站检查、可选链接图统计——并输出结构化报告。适用于周期巡检（autopilot）、按需健康检查或清理前盘点。
---

# Vault 健康巡检（ignis-vault-audit）

只读巡检：汇总 vault 概况、断链、回收站与链接图健康度，输出一份带证据的报告。**本 skill 不修改 vault**——不删除、不恢复、不清空、不改配置；发现的问题只列为建议。

## 输入

- 目标 vault：由 MCP 配置固定，或从 issue 或对话上下文读取；多 vault 且未指定时，先 `vaults_list` 列出候选，然后在报告里说明无法确定并停止（不要猜）。
- 可选过滤：`pathPrefix`（只查某个目录前缀）。

## 步骤

1. **能力预检**（O13-E `capabilities_list`）：读取 `policy`、`adapters`、`extensions`。请求失败（如 `40101`、`50300`、`40401`）时，在报告中记录 `errorCode` + `message` + `requestId`，把整个巡检标为 FAILED 并停止——**不要把失败当成「0 个问题」**。
2. **Vault 概况**（O1-R `vault_info`）：记录 `name`、`enabled`、`stats`（`files`、`markdownFiles`、`attachments`、`folders`、`totalBytes`）。
3. **断链检查**（O7-E `link_broken`）：分页拉取（`limit` ≤ 5000，`offset` 递增直到 `hasMore:false`；可传 `pathPrefix`）。记录 `total` 与前若干条 `{source, target}`；被截断时注明。
4. **回收站检查**（O15-R `trash_list`；O15-E `trash_export`）：
   - `trash_list` 分页（`limit` ≤ 500）取条目数 `total`、总字节、最早与最新的 `mtime`，列出体积最大的若干条（`trashPath`、`originalPath`、`type`、`size`、`mtime`）。
   - 需要完整清单时用 `trash_export`；超过 5,000 条会返回 `41310`，此时改由 `trash_list` 分页汇总并注明。
   - 巡检不恢复、不清空；只在建议里提示调用方按需处理。
5. **链接图统计（可选，O7-Q `graph_query`）**：`mode: "statistics"` → `notes`、`links`、`unresolvedLinks`、`orphanNotes`、`topBacklinked`。该 op 服务端计算，离线也可用；失败时按第 1 步的方式记录错误。
6. **标签概况（可选，O6-R `tag_list`）**：仅在报告需要时调用，记录标签总数与顶层标签计数；默认返回前 1000 个标签，超过时用 REST `GET /tags/?limit=&offset=` 继续翻页（MCP `tag_list` 的 `limit`/`offset` 运行时接受，但上游工具 schema 未声明，见 `ignis-operations` 的「MCP 参数边界」）。
7. **生成报告**：按下面的模板输出；每个小节标注状态（OK / WARN / FAILED）、计数与证据。

## 报告模板

```markdown
# Ignis vault 巡检报告

- 状态：OK | WARN | FAILED
- Vault：<vault id>
- 时间：<UTC RFC3339>
- 策略：readOnly=<bool>, allowVaultDelete=<bool>, adminEnabled=<bool>

## 概况（O1-R）
- 文件：<n>（Markdown <n>，附件 <n>，文件夹 <n>，总字节 <n>）

## 断链（O7-E）
- 状态：OK | WARN | FAILED
- 总数：<n>
- 示例：`<source>` → `<target>`（最多 20 条）

## 回收站（O15-R / O15-E）
- 状态：OK | WARN | FAILED
- 条目数：<n>，总字节：<n>，最早：<mtime>，最新：<mtime>
- 最大条目：`<trashPath>`（原路径 `<originalPath>`，<type>，<size>）

## 链接图（O7-Q，可选）
- 状态：OK | WARN | FAILED
- 笔记：<n>，链接：<n>，未解析：<n>，孤立笔记：<n>

## 错误
| 步骤 | errorCode | message | requestId |
|---|---|---|---|

## 建议
- 只列可执行建议（例如：检查断链、评估回收站是否需要恢复或清理）；不要自动执行。
```

## 失败与降级

- 任一步骤报错：在「错误」表记一行（`errorCode`、`message`、`requestId`），该小节标 `FAILED`，其余小节继续；预检失败则整体 FAILED 并停止。
- 概况、断链、回收站、图统计都是服务端 op，不依赖浏览器桥；若仍返回 `50301` 等错误，如实记录。
- 同一个失败调用最多重试一次；不编造计数——失败小节写「未取得」，不要写 0。

## 依据与验证状态

- 依据：`docs/api/plugin-api-contract.md`（main `7fa336a`，含 PR #10 的 R1–R6 校订）引用格 O1-R、O6-R、O7-Q、O7-E、O13-E、O15-R、O15-E；触发入口 E6。
- 已对照实现（静态 + 本地 harness）：`capabilities_list`、`vault_info`、`link_broken`、`trash_list`/`trash_export`、`graph_query`（`statistics`）、`tag_list` 的字段与错误码与 PR #10（`1459d58`）一致；`tests-v1` 42/42 通过（Node v24.22.2）。
- 状态：**blocked（真实环境）**——尚未通过真实 autopilot 在运行中的 Ignis 上执行巡检（AC-E6 实测待部署环境与 DEV-153）。
