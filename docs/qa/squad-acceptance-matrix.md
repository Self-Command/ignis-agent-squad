# 小队全量验收矩阵：ignis-agent-squad × 79 个 MCP 工具

> **来源**：DEV-171「小队全量验收：ignis-agent-squad 经 MCP 实调全部 79 个工具并逐项留证」。
> **规格依据**：`docs/api/plugin-api-contract.md` §5 Operation Catalog / §8 覆盖矩阵；`docs/qa/acceptance-matrix.md`（AC 1:1 矩阵，矩阵格 `O*` ↔ `AC-O*`）。
> **状态与证据**：逐项 PASS/FAIL 与证据见 `docs/qa/squad-acceptance-report.md`。
> **固定基线**：插件 `local-rest-api` 1.1.0 · 79 个固定 MCP 工具（18 个上游工具 + 61 个新增工具；扩展动态工具 `ext_*` 不计入 79）· Ignis `http://localhost:8080` · vault `ignis-qa-vault`（第二已启用 vault `ignis-qa-second`）。

## 1. 验收口径

- **Operator 口径（2026-12-28）**：验收 = 由 Multica `ignis-agent-squad` 小队的**真实 agent**（leader 分诊 → 成员执行）经 `ignis` MCP 调用插件的全部 79 个工具并逐项留证。QA 脚本 / 直连结果**只作交叉对照，不计入小队证据**。
- **证据定义**：每个工具的 PASS 需要同时满足——
  1. 请求 issue 上的成员 agent 回报了该工具的真实调用与关键返回（成功值或预期 `errorCode`）；
  2. 对应 run 的 transcript（`multica issue run-messages <run-id>`）中确有 `mcp__ignis__<tool>` 的 `tool_use`，且调用者/结果与回报一致。
- **DEV-170 证据候选**：DEV-170（首个真实小队闭环，`ignis-lead → ignis-vault-ops → ignis-analyst`）已真实调用的工具先核对 run transcript，再计入 B0；未覆盖的工具由本矩阵的请求批次补齐。
- **请求 issue 规则**：以 `Todo` 创建并指派 `ignis-agent-squad`（`squad 8b0942a3-e44c-4754-af87-b200f4f5c72f`），不 @ 成员；每批步骤自足、可判 PASS/FAIL；失败项只记 FAIL + 证据回报 DEV-171，由 @trigger 转 @valve，不在验收中改插件代码。
- **环境约束**：只用 QA 专用前缀路径（本轮的夹具与清理路径为 `QA-79T-OPS/**`、临时 vault `ignis-qa-squad79-tmp*`）；不 permanent 删除；不改已有笔记（`README.md`）；不打印密钥；部署保持运行。需在线浏览器标签页的工具（`dataview_*`、`base_query`、`base_export`、`plugin_list`、`command_*`、`extension_list`、`active_file_get_path`、`ui_render`、`open_file`）由 @filter 按 `.ignis-qa` 的 `online.ps1 -Name main` 拉起在线 tab 后执行（B4）。
- **默认策略（8080 主实例，verified via `capabilities_list` / `config.json`）**：`readOnly=false`、`allowVaultDelete=false`、`confirmDestructive=true`、`adminEnabled=true`、`commandAllowlist=[]`。因此 `vault_remove` 的期望断言是拒绝 `40303`、`command_execute` 是拒绝 `40304`、`trash_purge` 与 `permanent:true` 删除只做 confirm 门拒绝探针（`40092` / `40093`），成功路径由 QA 直连/变体实例记录作交叉对照。

## 2. 成员分工与批次

| 成员 | agent ID | 角色分工 |
|---|---|---|
| ignis-lead | `b6b81eca-319b-4c03-8d65-b37707ff6413` | 分诊、委派成员、核对并汇总最终回报 |
| ignis-vault-ops | `95763fa2-d22d-4484-87ab-a967abdcf356` | 写 / 移动 / 复制 / 删除（进 `.trash`）/ 属性 / 标签 / 画布 / Base 夹具 / 回收站恢复与清理 |
| ignis-analyst | `1e29bfcf-c16c-47b7-be16-9cac7741ccac` | 只读 / 查询 / 导出 / 文档地图 / 图查询 / Bases & Dataview 查询 / UI 只读 |
| ignis-admin | `7308f712-6253-426f-ba71-ee9531cc41fd` | 插件 / 服务器设置 / 命令 / 扩展 / vault 生命周期 |

| 批次 | 请求 issue | 执行成员 | 工具数 | 范围 / 前置 |
|---|---|---|---|---|
| **B0** | DEV-170（已归档证据） | ignis-vault-ops + ignis-analyst + ignis-lead | 14 | 首轮真实闭环：`folder_create`/`vault_write`/`vault_read`/`search_simple`/`vault_delete`/`folder_delete` 等 14 个工具；run transcript 已核对 |
| **B1** | DEV-172 | ignis-vault-ops | 15 | 离线：`QA-79T-OPS/` 夹具创建 + 移动/复制/属性/标签/画布/Base/二进制（后续 B2/B4 的数据源） |
| **B2** | DEV-174 | ignis-analyst | 20 | 离线只读 / 查询 / 导出：读取 B1 夹具 |
| **B3** | DEV-173 | ignis-admin | 17 | 离线：vault 生命周期、插件配置/备份、服务器设置/服务器插件（修改后恢复原值） |
| **B4** | DEV-175 | ignis-admin + ignis-vault-ops + ignis-analyst | 11 | 在线桥：`plugin_list`/`command_*`/`extension_list` + `open_file`/`active_file_get_path`/`ui_render` + `dataview_*`/`base_query`/`base_export`（首次尝试受 Docker 引擎停止中断，恢复后重派通过） |
| **B5** | DEV-176 | ignis-vault-ops | 2 新工具 + 清理 | 回收站恢复、`trash_purge` / `vault_delete` 确认门拒绝探针、恢复 `types.json`、清理 `QA-79T-OPS` |

> 逐项结果与证据（run、关键返回、requestId）见 `docs/qa/squad-acceptance-report.md`。

## 3. 79 工具逐项矩阵

> 「期望断言」是 PASS 的判定条件。`成功` 表示返回预期成功值；`预期拒绝 <errorCode>` 表示该工具在当前默认策略下必须返回指定错误码才算 PASS。`B0` 表示 DEV-170 transcript 已核对的证据；其余编号为请求批次；`B1/B5` 等斜杠表示两个批次各有一次调用（如恢复原值）。

| # | MCP 工具 | 契约 op | 矩阵格 / AC | 期望断言（PASS 条件） | 执行成员 | 批次 |
|---|---|---|---|---|---|---|
| 1 | `vaults_list` | `vault.list` | O1-R / AC-O1R | 成功：`{vaults, defaultVault}` 含 `ignis-qa-vault`、`ignis-qa-second`，`defaultVault="ignis-qa-vault"` | ignis-analyst（B0 实际执行：ignis-vault-ops） | B0 |
| 2 | `vault_info` | `vault.info` | O1-R / AC-O1R | 成功：`vault:"ignis-qa-vault"` → `id:"ignis-qa-vault"`、`enabled:true`、`stats.files>=1`、`capabilities` 对象 | ignis-analyst | B2 |
| 3 | `vault_create` | `vault.create` | O1-W / AC-O1W | 成功：`name:"ignis-qa-squad79-tmp"` → `ok:true`、`id` 一致；`vaults_list` 出现新 vault（可加测非法名 → `40096`） | ignis-admin | B3 |
| 4 | `vault_rename` | `vault.rename` | O1-M / AC-O1M | 成功：`ignis-qa-squad79-tmp` → `ignis-qa-squad79-tmp-r` → `ok:true`、`renamed:true`；列表旧名消失、新名出现 | ignis-admin | B3 |
| 5 | `vault_remove` | `vault.delete` | O1-D / AC-O1D | 预期拒绝 `40303`（`allowVaultDelete=false`，即使 `confirm`=vault 名）；vault 仍在 | ignis-admin | B3 |
| 6 | `vault_refresh` | `vault.refresh` | O1-X / AC-O1X | 成功：`{ok:true, reconciled:bool, drifted:bool}` | ignis-admin | B3 |
| 7 | `vault_export` | `vault.export` | O1-E, O4-E / AC-O1E, AC-O4E | 成功：`{encoding:"base64", mimeType:zip, size>0, content}`（≤1 MiB；超限应 `41310`） | ignis-analyst | B2 |
| 8 | `vault_list` | `folder.list` | O2-R / AC-O2R | 成功：`{files:[...]}` 列出目录条目（含 `inner.md` / `squad-probe.md`） | ignis-analyst（B0 实际执行：ignis-analyst） | B0 |
| 9 | `folder_tree` | `folder.tree` | O2-R / AC-O2R | 成功：`{items,total,truncated}` 反映目录树（1 项 → 删除后 0 项） | ignis-analyst（B0 实际执行：ignis-vault-ops） | B0 |
| 10 | `folder_stat` | `folder.stat` | O2-R / AC-O2R | 成功：`{path,type:"folder"}`；不存在 → `40400`（B0 已覆盖两分支） | ignis-analyst（B0 实际执行：ignis-vault-ops / ignis-analyst） | B0 |
| 11 | `search_simple` | `search.simple` | O3-Q, O2-Q / AC-O3Q, AC-O2Q | 成功：唯一标记命中 1 条（含 `matches.context`、未截断）；删除后 0 命中 | ignis-analyst（B0 实际执行：ignis-analyst / ignis-lead） | B0 |
| 12 | `folder_create` | `folder.create` | O2-W / AC-O2W | 成功：`{ok:true, path, created:true}` | ignis-vault-ops | B0 |
| 13 | `folder_move` | `folder.move` | O2-M, O7-M, O7-W / AC-O2M, AC-O7M, AC-O7W | 成功：`{ok:true, oldPath, newPath, warnings}`；旧路径消失、新路径可列举 | ignis-vault-ops | B1 |
| 14 | `folder_copy` | `folder.copy` | O2-M / AC-O2M | 成功：`{ok:true, sourcePath, newPath, filesCopied>=1}`；副本含 `inner.md` | ignis-vault-ops | B1 |
| 15 | `folder_delete` | `folder.delete` | O2-D / AC-O2D | 成功：默认进 `.trash`（`deleted:"trash"`, `trashedTo`）；非空无 `recursive` → `40921`；`recursive:true` → 成功 | ignis-vault-ops | B0 / B5 |
| 16 | `folder_export` | `folder.export` | O2-E, O4-E / AC-O2E, AC-O4E | 成功：`{encoding:"base64", mimeType:zip, size>0}`（`QA-79T-OPS`） | ignis-analyst | B2 |
| 17 | `vault_read` | `note.read` | O3-R, O3-E, O5-R, O6-R, O7-R / AC-O3R, AC-O3E, AC-O5R, AC-O6R, AC-O7R | 成功：返回 frontmatter / content / stat / tags；缺失 → `40400`（B0 两分支已验证） | ignis-analyst（B0 实际执行：ignis-vault-ops） | B0 |
| 18 | `vault_get_document_map` | `note.document_map` | O3-R, O5-R, O7-R / AC-O3R, AC-O5R, AC-O7R | 成功：`version` 存在；`headings` 标题树含 `Main`（其下 `Section A`/`Section B`）；`frontmatterFields` 含 `title`/`tags`/`status`/`owner`；`blocks` 为数组 | ignis-analyst | B2 |
| 19 | `vault_write` | `note.write` | O3-W, O3-E, O5-E, O9-W / AC-O3W, AC-O3E, AC-O5E, AC-O9W | 成功：`{"message":"OK"}`；读回内容/frontmatter 一致 | ignis-vault-ops | B0 |
| 20 | `vault_append` | `note.append` | O3-W / AC-O3W | 成功：`{"message":"OK"}`（B1 步骤 3 追加内容随后被步骤 4 的 Section B 替换覆盖，调用本身成功） | ignis-vault-ops | B1 |
| 21 | `vault_patch` | `note.patch` | O3-W, O3-E, O5-E, O7-W, O7-D / AC-O3W, AC-O3E, AC-O5E, AC-O7W, AC-O7D | 成功：`{"message":"OK"}`；`Section B` 正文替换为 `beta line patched-by-79t`（嵌套标题目标按文档树路径 `["Main","Section B"]`；单段 `["Section B"]` 按契约返回 `40402`） | ignis-vault-ops | B1 |
| 22 | `vault_move` | `file.move` | O3-M, O4-M, O8-M, O9-M, O7-M, O7-W / AC-O3M, AC-O4M, AC-O8M, AC-O9M, AC-O7M, AC-O7W | 成功：`{message:"OK", oldPath, newPath}` | ignis-vault-ops | B1 |
| 23 | `vault_copy` | `file.copy` | O3-M, O4-M, O8-M, O9-M / AC-O3M, AC-O4M, AC-O8M, AC-O9M | 成功：`{message:"OK", sourcePath, newPath}` | ignis-vault-ops | B1 |
| 24 | `vault_delete` | `file.delete` | O3-D, O4-D, O8-D, O9-D, O7-D / AC-O3D, AC-O4D, AC-O8D, AC-O9D, AC-O7D | 成功：默认删除 `{"message":"OK"}` 进 `.trash` 可查（B0）；`permanent:true` 缺 `confirm` → `40092`、错 `confirm` → `40093`（B5，不执行永久成功路径） | ignis-vault-ops | B0 / B5 |
| 25 | `search_query` | `search.structured` | O3-Q, O5-Q, O6-Q, O7-Q / AC-O3Q, AC-O5Q, AC-O6Q, AC-O7Q | 成功：JsonLogic `frontmatter.status=="open"`（`pathPrefix:"QA-79T-OPS"`）命中 `QA-79T-OPS/notes/main.md` | ignis-analyst | B2 |
| 26 | `vault_read_binary` | `attachment.read` | O4-R, O4-E / AC-O4R, AC-O4E | 成功：`{mimeType:"image/png", size:70, encoding:"base64", content}` | ignis-analyst | B2 |
| 27 | `attachment_search` | `attachment.search` | O4-Q / AC-O4Q | 成功：`query:"probe"`、`extensions:["png"]` 命中 `QA-79T-OPS/attach/probe.png` | ignis-analyst | B2 |
| 28 | `vault_write_binary` | `attachment.write` | O4-W / AC-O4W | 成功：`{message:"OK", size:70}` | ignis-vault-ops | B1 |
| 29 | `command_list` | `command.list` | O12-R / AC-O12R | 成功（在线桥）：`commands` 非空，含 `editor:toggle-bold`；记录 `total` | ignis-admin | B4 |
| 30 | `command_execute` | `command.execute` | O12-X / AC-O12X | 预期拒绝 `40304`（`commandAllowlist=[]`） | ignis-admin | B4 |
| 31 | `trash_list` | `trash.list` | O15-R / AC-O15R | 成功：`items` 含 `trashPath` / `originalPath` / `type` / `size` | ignis-analyst（B0 实际执行：ignis-vault-ops） | B0 |
| 32 | `trash_find` | `trash.find` | O15-Q / AC-O15Q | 成功：按原路径命中 `trashPath`（如 `.trash/QA-SQUAD-20261228/squad-probe.md`） | ignis-analyst（B0 实际执行：ignis-vault-ops / ignis-lead） | B0 |
| 33 | `trash_restore` | `trash.restore` | O15-D / AC-O15D | 成功：`{ok:true, restoredTo:"QA-79T-OPS/cleanup/perm-probe.md"}`；读回内容一致 | ignis-vault-ops | B5 |
| 34 | `trash_purge` | `trash.purge` | O15-D / AC-O15D | 预期拒绝：空 `confirm` → `40092`；错 `confirm` → `40093`（QA 环境约定不执行永久删除；成功路径见 QA 直连记录，仅交叉对照） | ignis-vault-ops | B5 |
| 35 | `trash_export` | `trash.export` | O15-E / AC-O15E | 成功：`{format:"json", total>=1, items:[...]}` | ignis-analyst | B2 |
| 36 | `active_file_get_path` | `ui.active_file` | O16-R / AC-O16R | 成功（在线桥）：`open_file` 打开夹具后返回 `path:"QA-79T-OPS/notes/main.md"` | ignis-analyst | B4 |
| 37 | `ui_render` | `ui.render` | O16-R / AC-O16R | 成功（在线桥）：`html` 非空且含 `patched-by-79t`，`renderer:"obsidian"` | ignis-analyst | B4 |
| 38 | `open_file` | `ui.open` | O16-X / AC-O16X | 成功（在线桥）：`{"message":"OK"}` | ignis-vault-ops | B4 |
| 39 | `audit_list` | `audit.read` | 横切 / AC-G4 | 成功：`items` 含写操作 `result` 记录（`op`/`outcome`/`requestId` 可查） | ignis-analyst（B0 实际执行：ignis-vault-ops / ignis-analyst） | B0 |
| 40 | `property_list` | `property.list` | O5-R / AC-O5R | 成功：`properties` 含 `title`/`tags`/`status`/`owner`，`keys` 不含 `priority`，`types` 含 `qa_79t` | ignis-analyst | B2 |
| 41 | `property_set` | `property.set` | O5-W, O5-E / AC-O5W, AC-O5E | 成功：`{ok:true, key:"priority", value:3, version}` | ignis-vault-ops | B1 |
| 42 | `property_add` | `property.add` | O5-W / AC-O5W | 成功：新键 `owner` → `ok:true`；重复键 → `40900` | ignis-vault-ops | B1 |
| 43 | `property_delete` | `property.delete` | O5-D / AC-O5D | 成功：`{ok:true, deleted:true, key:"priority"}` | ignis-vault-ops | B1 |
| 44 | `property_types_get` | `property.types.get` | O5-X / AC-O5X | 成功：`types` 含 `status:"text"`、`n_key:"number"`、`b_key:"checkbox"`、`qa_79t:"text"` | ignis-analyst | B2 |
| 45 | `property_types_set` | `property.types.set` | O5-X / AC-O5X | 成功：`{ok:true, needsReload:true, backup}`（B1 加 `qa_79t`）；B5 以原始 3 键恢复 | ignis-vault-ops | B1 / B5 |
| 46 | `tag_list` | `tag.list` | O6-R / AC-O6R | 成功：标签含 `qa-79t`、`qa-79t-base` | ignis-analyst | B2 |
| 47 | `tag_add` | `tag.add` | O6-W / AC-O6W | 成功：`{ok:true, changed:["qa-79t-added"], tags}` | ignis-vault-ops | B1 |
| 48 | `tag_remove` | `tag.remove` | O6-D, O6-W / AC-O6D, AC-O6W | 成功：`{ok:true, changed:["qa-79t-added"]}`；`tags` 不再含该标签 | ignis-vault-ops | B1 |
| 49 | `tag_export` | `tag.export` | O6-E / AC-O6E | 成功：`format:"json"` 返回 `tags` 数组；`format:"csv"` 返回 `content`（首行 `name,count`）与 `rowCount>=1` | ignis-analyst | B2 |
| 50 | `link_list` | `link.list` | O7-R / AC-O7R | 成功：`note-b.backlinks` 含 `note-a.md`、`note-c.md`；`note-a.links` 含 `note-b.md` | ignis-analyst | B2 |
| 51 | `graph_query` | `graph.query` | O7-Q / AC-O7Q | 成功：`neighbors` 节点含 a/b/c 且边 `note-a→note-b`；`statistics` `notes>=5`、`links>=2` | ignis-analyst | B2 |
| 52 | `link_broken` | `link.broken` | O7-E / AC-O7E | 成功：`items` 含 `{source:"QA-79T-OPS/links/note-broken.md", target 含 "NoSuch-79T"}` | ignis-analyst | B2 |
| 53 | `canvas_read` | `canvas.read` | O8-R / AC-O8R | 成功：`content` 解析后 `nodes[0].text=="hello 79t"`，`stat.size>0` | ignis-analyst | B2 |
| 54 | `canvas_write` | `canvas.write` | O8-W / AC-O8W | 成功：`{ok:true, bytes>0, version}` | ignis-vault-ops | B1 |
| 55 | `canvas_validate` | `canvas.validate` | O8-E / AC-O8E | 成功：`{valid:true, nodeCount:1, edgeCount:0}` | ignis-analyst | B2 |
| 56 | `base_list` | `base.list` | O9-R / AC-O9R | 成功：`items` 含 `QA-79T-OPS/base/rows.base`（`views:[{name:"Table",type:"table"}]`，`valid:true`） | ignis-analyst | B2 |
| 57 | `base_read` | `base.read` | O9-R / AC-O9R | 成功：`valid:true`、`views` 含 `Table`、`raw` 含 `file.hasTag("qa-79t-base")` | ignis-analyst | B2 |
| 58 | `base_query` | `base.query` | O9-Q / AC-O9Q | 成功（在线桥）：`rows` 3 行，行名 `row-1`/`row-2`/`row-3`，status 值 `open`/`closed`/`open` | ignis-analyst | B4 |
| 59 | `base_create` | `base.create` | O9-W / AC-O9W | 成功：`{ok:true, created:true, views:[{name:"Table",type:"table"}]}` | ignis-vault-ops | B1 |
| 60 | `base_export` | `base.export` | O9-E / AC-O9E | 成功（在线桥）：`format:"json"`、`rowCount:3`、`rows` 3 行 | ignis-analyst | B4 |
| 61 | `base_validate` | `base.validate` | O9-E / AC-O9E | 成功：`{valid:true, views:[{name:"Table",type:"table"}], errors:[]}` | ignis-analyst | B2 |
| 62 | `dataview_detect` | `dataview.detect` | O10-R, O13-X / AC-O10R, AC-O13X | 成功（在线桥）：`{plugin:"dataview", installed:true, enabled:true, hasApi:true}` | ignis-analyst | B4 |
| 63 | `dataview_query` | `dataview.query` | O10-Q, O10-E, O13-X / AC-O10Q, AC-O10E, AC-O13X | 成功（在线桥）：`LIST FROM "QA-79T-OPS/notes"`（`format:"json"`）`rowCount>=1`、`values` 含 `QA-79T-OPS/notes/main.md` | ignis-analyst | B4 |
| 64 | `plugin_list` | `plugin.list` | O11-R, O13-R / AC-O11R, AC-O13R | 成功（在线桥）：`items` 含 `dataview`、`qa-test-ext`（`enabled:true`）且 `qa-test-ext.hasApi:true` | ignis-admin | B4 |
| 65 | `plugin_enable` | `plugin.enable` | O11-W / AC-O11W | 成功：`id:"qa-test-ext"` → `{ok:true, enabled:true}`；`community-plugins.json` 含该插件 | ignis-admin | B3 |
| 66 | `plugin_disable` | `plugin.disable` | O11-W / AC-O11W | 成功：`id:"qa-test-ext"` → `{ok:true, enabled:false}`；`community-plugins.json` 移除该插件 | ignis-admin | B3 |
| 67 | `plugin_settings_get` | `plugin.settings.get` | O11-W / AC-O11W | 成功：返回 `{id, exists, valid, settings}`（初始 `exists:false`；写入后可读回） | ignis-admin | B3 |
| 68 | `plugin_settings_set` | `plugin.settings.set` | O11-W / AC-O11W | 成功：`{ok:true, path:".obsidian/plugins/qa-test-ext/data.json", needsReload:true}`；merge 写入并可读回；清除键后不含 `qaProbe` | ignis-admin | B3 |
| 69 | `plugin_config_get` | `plugin.config.get` | O11-W / AC-O11W | 成功：读取 `appearance.json`（`exists:true`, `config` 含 `theme`/`showRibbon`）与 `community-plugins.json` | ignis-admin | B3 |
| 70 | `plugin_config_set` | `plugin.config.set` | O11-W / AC-O11W | 成功：`{ok:true, needsReload:true, backup}`；merge 写入 `qaProbe` 且保留原键 | ignis-admin | B3 |
| 71 | `plugin_backup_list` | `plugin.backup.list` | O11-E / AC-O11E | 成功：`target:"appearance.json"` → `items` 含上一步 `backupId` | ignis-admin | B3 |
| 72 | `plugin_backup_restore` | `plugin.backup.restore` | O11-E / AC-O11E | 成功：`{ok:true, restoredFrom:<backupId>, needsReload:true}`；`appearance.json` 还原且无 `qaProbe` | ignis-admin | B3 |
| 73 | `extension_list` | `extension.list` | O13-R, O13-Q / AC-O13R, AC-O13Q | 成功（在线桥）：`extensions` 含 `qa-test-ext`，`mcpTools` 含 `ext_qa_echo`、`ext_qa_mutate` | ignis-admin | B4 |
| 74 | `capabilities_list` | `capability.list` | O13-E, O13-Q / AC-O13E, AC-O13Q | 成功：返回 `policy`（`readOnly:false`, `allowVaultDelete:false`, `confirmDestructive:true`, `adminEnabled:true`）、`adapters`、`coreOps`（79 项） | ignis-analyst（B0 实际执行：ignis-vault-ops / ignis-analyst） | B0 |
| 75 | `server_settings_get` | `server.settings.get` | O14-R / AC-O14R | 成功：`settings` 含 `tabTitle:"note-vault"`、`writeCoalesceMs:0`（白名单键） | ignis-admin | B3 |
| 76 | `server_plugins_list` | `server.plugins.list` | O14-R / AC-O14R | 成功：`items` 含 `local-rest-api`（enabledVaults 含 `ignis-qa-vault`、临时 vault）与 `headless-sync`（`enabledVaults:[]`） | ignis-admin | B3 |
| 77 | `server_settings_update` | `server.settings.update` | O14-W, O14-E / AC-O14W, AC-O14E | 成功：`tabTitle:"vault"` → `ok:true` 并可恢复 `note-vault`；负向 `writeCoalesceMs:-1` → `40091` | ignis-admin | B3 |
| 78 | `server_plugin_enable` | `server.plugins.enable` | O14-W / AC-O14W | 成功：`{id:"headless-sync", vault:"ignis-qa-second"}` → `{ok:true, enabled:true}`；列表反映 | ignis-admin | B3 |
| 79 | `server_plugin_disable` | `server.plugins.disable` | O14-W / AC-O14W | 成功：`{id:"headless-sync", vault:"ignis-qa-second"}` → `{ok:true, enabled:false}`；列表恢复 `enabledVaults:[]` | ignis-admin | B3 |

## 4. 计数核对

| 项 | 数量 | 期望 |
|---|---|---|
| 固定 MCP 工具（18 上游 + 61 新增） | 79 | 79 |
| 矩阵行 | 79 | 79 |
| B0（DEV-170 transcript 证据候选） | 14 | — |
| B1（写入/夹具） | 15 | — |
| B2（离线只读/查询/导出） | 20 | — |
| B3（admin 离线） | 17 | — |
| B4（在线桥） | 11 | — |
| B5（回收站/确认门探针/清理） | 2 | — |
| 合计（B0 + B1…B5 去重） | 79 | 79 |

> 注：`property_types_set`（B1 写入 / B5 恢复）、`vault_delete`（B0 默认 / B5 拒绝探针）、`folder_delete`（B0 默认 / B5 递归+拒绝）在多个批次出现，去重后计入 79。

## 5. 运行方式

- 请求 issue：`multica issue create --status todo --assignee-id 8b0942a3-e44c-4754-af87-b200f4f5c72f ...`（不 @ 成员）。
- 在线轮：由 @filter 运行 `.ignis-qa/scripts/online.ps1 -Name main` 拉起无头浏览器标签页（TTL 1800s），B4 完成后 `online-stop.ps1 -Name main`。
- 证据核对：`multica issue runs <request-issue> --output json` → `multica issue run-messages <run-id> --issue <request-issue> --output json`，提取 `mcp__ignis__<tool>` 工具调用与结果。
