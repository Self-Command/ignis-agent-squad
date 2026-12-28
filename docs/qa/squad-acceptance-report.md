# 小队验收报告：ignis-agent-squad × 79 个 MCP 工具

> **来源**：DEV-171「小队全量验收：ignis-agent-squad 经 MCP 实调全部 79 个工具并逐项留证」。
> **清单**：`docs/qa/squad-acceptance-matrix.md`（79 工具逐项：格/AC、期望断言、执行成员、批次）。
> **验收口径（Operator 2026-12-28）**：验收 = 由 Multica `ignis-agent-squad` 小队的真实 agent（leader 分诊 → 成员执行）经 `ignis` MCP 调用插件的全部 79 个工具并逐项留证。QA 脚本 / 直连结果（`docs/qa/acceptance-report.md`）只作交叉对照，不计入本报告证据。
> **报告维护**：@filter · 最近更新：2026-12-28（B0–B5 全部批次完成，run transcript 已核对）。

**Status: 79/79 PASS（0 FAIL / 0 BLOCKED）** — 79 个固定 MCP 工具均有 `ignis-agent-squad` 成员 agent 的真实 `mcp__ignis__<tool>` 调用记录与断言结果；4 个成员按角色参与（ignis-lead 分诊/汇总，ignis-vault-ops、ignis-analyst、ignis-admin 执行）。

## 1. 结论摘要

| 项 | 数值 |
|---|---|
| 固定 MCP 工具（18 上游 + 61 新增） | 79 |
| PASS | **79** |
| FAIL | 0 |
| BLOCKED | 0 |
| 证据批次 | B0（DEV-170 候选证据）+ B1–B5（5 个请求 issue） |
| 证据 run | 31 个（B0 7 + B1 3 + B2 3 + B3 3 + B4 12 + B5 3） |
| `mcp__ignis__*` tool_use 记录 | 202 次（B0 31 + B1–B5 171；含辅助读与连接失败重试） |
| 预期拒绝断言命中 | 12 次（40303 / 40304 / 40091 / 40092 / 40093 / 40921 / 40400 / 40900 / 40402） |
| 未命中 / 意外错误 | 0（唯一 FAIL 判定为验收断言笔误，见 §5） |
| 产物 | 本报告 + `docs/qa/squad-acceptance-matrix.md` + 5 个请求 issue（DEV-172…DEV-176） |

**成员参与**：

| 成员 | 参与批次 | 实际调用成功工具（去重） |
|---|---|---|
| ignis-lead（`b6b81eca…`） | B0–B5：分诊、委派、独立只读复核与汇总 | 复核用只读工具（`capabilities_list`、`vault_read`、`property_list` 等） |
| ignis-vault-ops（`95763fa2…`） | B0、B1、B4（步骤 5）、B5 | 写入/移动/属性/标签/画布/Base/二进制/回收站/UI 打开等 24 个 |
| ignis-analyst（`1e29bfcf…`） | B0、B2、B4（步骤 6–12） | 离线只读/查询/导出 21 个 + 在线桥查询 7 个 |
| ignis-admin（`7308f712…`） | B3、B4（步骤 1–4） | 插件/服务器/vault 生命周期 18 个 + 在线命令/插件/扩展 4 个 |

## 2. 验收环境与时间线（verified）

- **实例**：Ignis `http://localhost:8080`（容器 `ignis-qa`，`nobbe/ignis:latest`）· 插件 `local-rest-api` 1.1.0 · `tools/list` = 79 · vault `ignis-qa-vault`（default）+ `ignis-qa-second`。
- **默认策略**：`readOnly:false`、`allowVaultDelete:false`、`confirmDestructive:true`、`adminEnabled:true`、`commandAllowlist:[]`（`capabilities_list` 与 `data/plugins/local-rest-api/config.json` 核对）。
- **在线桥**：B4 期间由 @filter 运行 `.ignis-qa/scripts/online.ps1 -Name main` 拉起无头浏览器标签页（`loaded plugins: dataview, qa-test-ext, obsidian-local-rest-api; companion routes=2 tools=2`）；B4 结束后 `online-stop.ps1 -Name main` 停止。
- **时间线（UTC）**：
  - 04:29–04:32 · DEV-170 首轮真实闭环（B0 证据候选）：`ignis-lead → ignis-vault-ops → ignis-analyst`，transcript 核对 14 个工具。
  - 04:40–04:42 · B1 DEV-172（ignis-vault-ops，离线写入/夹具）与 B3 DEV-173（ignis-admin，离线生命周期/插件/服务器）完成。
  - 04:42–04:44 · B2 DEV-174（ignis-analyst，离线只读/查询/导出）完成。
  - 04:44:53 · 拉起在线 tab；04:45–04:47 本机 Docker 引擎短暂停止（`ECONNREFUSED`，无调用到达 Ignis），B4 首次尝试置 `blocked`；Docker Desktop 与 `ignis-qa` 恢复、在线桥复核（`/extensions` 含 `qa-test-ext`，`tools/list`=81）后 04:48 恢复 B4；04:49:42 B4 完成。
  - 04:50:13 · 停止在线 tab（回到离线，`tools/list`=79）；04:50–04:51 B5 DEV-176（回收站恢复/确认门探针/清理）完成。
  - 04:52 起 · @filter 清理与复核（见 §6）。

## 3. 请求批次与证据索引

请求 issue 均以 `Todo` 创建并指派 `ignis-agent-squad`（`8b0942a3-e44c-4754-af87-b200f4f5c72f`），未 @ 成员；由 ignis-lead 分诊并委派成员执行。

| 批次 | 请求 issue | 执行成员 | 最终汇总评论 | 结果 |
|---|---|---|---|---|
| B0 | DEV-170（已有 issue） | vault-ops + analyst + lead | `01a2baeb-896d-701c-9b40-dca84ceac29a` | 14 工具 PASS（DEV-170 闭环，transcript 已核对） |
| B1 | DEV-172（`01a2baf2-d9c7-77df-92ce-45317296f217`） | ignis-vault-ops | `01a2baf4-8070-7971-9e9d-a4b974cb7db1` | 12/12 步 PASS；15 个缺口工具（+8 个辅助/复核） |
| B2 | DEV-174（`01a2baf5-0bbf-76ba-b0ca-e7cb1fac4318`） | ignis-analyst | `01a2baf6-c8ec-7bb8-8975-99e9bebf70ce` | 20 工具 PASS；1 步断言笔误（§5.2，已修正，非插件缺陷） |
| B3 | DEV-173（`01a2baf2-ebfd-725a-a681-30e674169af4`） | ignis-admin | `01a2baf4-7185-75b5-a789-9285bdc61d74` | 19/19 步 PASS；17 个工具（2 项预期拒绝命中） |
| B4 | DEV-175（`01a2baf7-4c64-7ab4-abd8-815a8af071b7`） | admin + vault-ops + analyst | `01a2bafb-a10c-7c89-b615-7f8ebdffc60f` | 首次尝试因 Docker 引擎停止受阻；恢复后 12/12 步 PASS；11 个工具 |
| B5 | DEV-176（`01a2bafc-0ab8-740f-a06d-15514bc8782e`） | ignis-vault-ops | `01a2bafd-41bc-7d8b-a6f3-e3000b898969` | 11/11 步 PASS；2 个新工具 + 确认门探针 + 清理 |

### Run 别名表（用于 §4 证据列）

| 别名 | run ID | 成员 | 批次 |
|---|---|---|---|
| B0-OPS1 | `01a2bae9-9a47-7dca-8801-a09a5f5b287c` | ignis-vault-ops（步骤 1） | B0 |
| B0-AN | `01a2baea-6405-7aad-85e5-66d150be0cf3` | ignis-analyst（步骤 2） | B0 |
| B0-OPS2 | `01a2baea-dde7-759e-aec9-a3550e8ca68a` | ignis-vault-ops（步骤 3） | B0 |
| B0-LEAD | `01a2baeb-5073-790a-ad1b-bb327d069a67`（终检） | ignis-lead | B0 |
| B1-OPS | `01a2baf3-1dce-735d-ae43-4a6d956ec346` | ignis-vault-ops | B1 |
| B2-AN | `01a2baf5-45fc-791c-a65a-c1fed6f2a366` | ignis-analyst | B2 |
| B3-ADMIN | `01a2baf3-371c-73d2-9d48-d979a6f011cb` | ignis-admin | B3 |
| B4-ADMIN | `01a2bafa-76bb-78b8-8797-051ed0bfb040` | ignis-admin | B4 |
| B4-OPS | `01a2bafa-76d5-73c3-b247-70507dd5a149` | ignis-vault-ops | B4 |
| B4-AN | `01a2bafa-cd46-7114-99ea-25bdc7726b5e` | ignis-analyst | B4 |
| B4-LEAD | `01a2bafb-5047-7a84-a4db-1219efcd10e9` | ignis-lead（汇总） | B4 |
| B5-OPS | `01a2bafc-42a3-786d-8cd1-f69546d746fc` | ignis-vault-ops | B5 |

> 每个批次另含 ignis-lead 的分诊/汇总 run（B1：`01a2baf2-d9f8…`/`01a2baf4-29fd…`；B2：`01a2baf5-0bed…`/`01a2baf6-29b7…`；B3：`01a2baf2-ec28…`/`01a2baf4-0252…`；B5：`01a2bafc-0ad9…`/`01a2bafc-f4cf…`；B4 首次尝试 5 个 run 见 `multica issue runs 01a2baf7-…`）。完整 run 列表：`multica issue runs <request-issue> --output json`；逐 run 消息：`multica issue run-messages <run-id> --issue <request-issue> --output json`。

## 4. 逐项结果（79/79 PASS）

> 证据列：`批次 · issue · 执行成员（run 别名）· 关键返回`。requestId：错误/拒绝返回体自带；成功写操作可用 `audit_list` 核对；成功只读不入审计且 MCP 返回体未带 requestId，记「未返回」。B0 项的证据来自 DEV-170 的 run transcript（已核对 `mcp__ignis__<tool>` tool_use 与结果）。

| # | MCP 工具 | 状态 | 证据（批次 · issue · 成员 run · 关键返回） | requestId |
|---|---|---|---|---|
| 1 | `vaults_list` | PASS | B0 · DEV-170 · vault-ops（B0-OPS1）：`{vaults:["ignis-qa-vault","ignis-qa-second"], defaultVault:"ignis-qa-vault"}` | 未返回 |
| 2 | `vault_info` | PASS | B2 · DEV-174 · analyst（B2-AN）：`id:"ignis-qa-vault"`、`enabled:true`、`stats.files:16`、`capabilities` 存在 | 未返回 |
| 3 | `vault_create` | PASS | B3 · DEV-173 · admin（B3-ADMIN）：`{ok:true, id:"ignis-qa-squad79-tmp", path}`；`vaults_list` 含新 vault | 未返回 |
| 4 | `vault_rename` | PASS | B3 · DEV-173 · admin（B3-ADMIN）：`{ok:true, id:"ignis-qa-squad79-tmp-r", renamed:true}`；旧名消失、新名出现 | 未返回 |
| 5 | `vault_remove` | PASS | B3 · DEV-173 · admin（B3-ADMIN）：预期拒绝 `40303`（`VAULT_DELETE_DISABLED`），vault 仍在 | `18c9bd77-a0c7-4e00-b1d8-6b5fb3891c39` |
| 6 | `vault_refresh` | PASS | B3 · DEV-173 · admin（B3-ADMIN）：`{ok:true, reconciled:true, drifted:true}` | 未返回 |
| 7 | `vault_export` | PASS | B2 · DEV-174 · analyst（B2-AN）：`{encoding:"base64", mimeType:"application/zip", size:502445, content}`（≤1 MiB；PK 魔数已核） | 未返回 |
| 8 | `vault_list` | PASS | B0 · DEV-170 · analyst（B0-AN）：`{files:["squad-probe.md"]}` | 未返回 |
| 9 | `folder_tree` | PASS | B0 · DEV-170 · vault-ops（B0-OPS2）：`{items,total:1}` → 删除后 `total:0` | 未返回 |
| 10 | `folder_stat` | PASS | B0 · DEV-170 · vault-ops（B0-OPS1/OPS2）：`40400`（写前）→ `type:"folder"` → `40400`（删后） | `3188a141-80af-4172-859d-a384d02addf1` / `92cedfaa-203f-42dc-841b-e9e12b3c56bd` |
| 11 | `search_simple` | PASS | B0 · DEV-170 · analyst（B0-AN）：唯一标记命中 1 条 `QA-SQUAD-20261228/squad-probe.md`（score 9.2826）；删除后 0 命中（B0-LEAD） | 未返回 |
| 12 | `folder_create` | PASS | B0 · DEV-170 · vault-ops（B0-OPS1）：`{ok:true, path:"QA-SQUAD-20261228", created:true}`；B1 复调 `QA-79T-OPS` `created:true` | `a8f14c0f-02a6-457e-bee5-d081a34f343f` |
| 13 | `folder_move` | PASS | B1 · DEV-172 · vault-ops（B1-OPS）：`{ok:true, oldPath:"QA-79T-OPS/f-old", newPath:"QA-79T-OPS/f-new", linksRewritten:0, warnings:[]}` | 未返回 |
| 14 | `folder_copy` | PASS | B1 · DEV-172 · vault-ops（B1-OPS）：`{ok:true, sourcePath:"QA-79T-OPS/f-new", newPath:"QA-79T-OPS/f-copy", filesCopied:1}` | 未返回 |
| 15 | `folder_delete` | PASS | B0/B5 · DEV-170/176 · vault-ops：默认 `{ok:true, deleted:"trash", trashedTo:".trash/QA-SQUAD-20261228 1"}`；B5 非空无 `recursive`→`40921`、`recursive:true`→`trashedTo:".trash/QA-79T-OPS 1"` | `3b3467ad-65eb-4137-8d71-d09c28449d30` / `3e8d285e-06c4-46de-9dd6-224ce9369fb3` |
| 16 | `folder_export` | PASS | B2 · DEV-174 · analyst（B2-AN）：`{encoding:"base64", mimeType:"application/zip", size:3734}` | 未返回 |
| 17 | `vault_read` | PASS | B0/B2 · DEV-170/174 · vault-ops（B0-OPS1）/analyst：读回 frontmatter+content+tags；缺失→`40400`；B2 读回 `beta line patched-by-79t`、`owner:"squad79"` | `82013592-e9b7-4458-80ef-c5688f591f39`（缺失分支） |
| 18 | `vault_get_document_map` | PASS | B2 · DEV-174 · analyst（B2-AN）：`version:"11591d"`、`headings:{Main:{Section A,Section B}}`、`frontmatterFields:["title","tags","status","owner"]`、`blocks:[]` | 未返回 |
| 19 | `vault_write` | PASS | B0 · DEV-170 · vault-ops（B0-OPS1）：`{"message":"OK"}`，读回 frontmatter/content 一致（B1 写入 8 夹具均 OK） | `783373ca-c722-44f0-906c-8e1341d576ec` |
| 20 | `vault_append` | PASS | B1 · DEV-172 · vault-ops（B1-OPS）：`{"message":"OK"}`（追加内容随后被步骤 4 的 Section B 替换覆盖，调用本身成功） | 未返回 |
| 21 | `vault_patch` | PASS | B1 · DEV-172 · vault-ops（B1-OPS）：`target:["Main","Section B"]`（ifMatch `e2b0a0`）→`{"message":"OK"}`，读回 Section B=`beta line patched-by-79t`；首次路径写法 `["Section B"]`→`40402`（见 §5.1） | `1181788b-44aa-42f5-9358-0e2afe1245d8`（40402 分支） |
| 22 | `vault_move` | PASS | B1 · DEV-172 · vault-ops（B1-OPS）：`{message:"OK", oldPath:"QA-79T-OPS/notes/move-src.md", newPath:"QA-79T-OPS/notes/move-dst.md"}` | 未返回 |
| 23 | `vault_copy` | PASS | B1 · DEV-172 · vault-ops（B1-OPS）：`{message:"OK", sourcePath:".../move-dst.md", newPath:".../copy-dst.md"}` | 未返回 |
| 24 | `vault_delete` | PASS | B0/B5 · DEV-170/176 · vault-ops：默认 `{"message":"OK"}` 进 `.trash`（audit `65d1f17a…`）；B5 `permanent:true` 缺 confirm→`40092`、错 confirm→`40093`（未执行永久成功路径） | `65d1f17a-4624-48df-854a-d9dd0aa3b5f0` / `22836170-08b2-4b50-9d92-e4164eb43528` / `437892c2-902c-428a-8925-f2961b85621d` |
| 25 | `search_query` | PASS | B2 · DEV-174 · analyst（B2-AN）：`frontmatter.status=="open"`（pathPrefix `QA-79T-OPS`）命中 3 条：row-1 / row-3 / notes/main.md | 未返回 |
| 26 | `vault_read_binary` | PASS | B2 · DEV-174 · analyst（B2-AN）：`{mimeType:"image/png", size:70, encoding:"base64", content:"iVBOR…"}` | 未返回 |
| 27 | `attachment_search` | PASS | B2 · DEV-174 · analyst（B2-AN）：`items:[{path:"QA-79T-OPS/attach/probe.png", ext:"png", size:70}], total:1` | 未返回 |
| 28 | `vault_write_binary` | PASS | B1 · DEV-172 · vault-ops（B1-OPS）：`{message:"OK", size:70}` | 未返回 |
| 29 | `command_list` | PASS | B4 · DEV-175 · admin（B4-ADMIN）：209 条，含 `editor:toggle-bold`（`total` 209） | 未返回 |
| 30 | `command_execute` | PASS | B4 · DEV-175 · admin（B4-ADMIN）：预期拒绝 `40304`（`COMMAND_NOT_ALLOWED`，allowlist 空） | `3d2eddbd-7cbb-413b-b5a3-71445f6e8c2f` |
| 31 | `trash_list` | PASS | B0 · DEV-170 · vault-ops（B0-OPS2）：`items` 8 条（`trashPath`/`originalPath`/`type`/`size`） | 未返回 |
| 32 | `trash_find` | PASS | B0/B5 · DEV-170/176 · vault-ops：`trashPath:".trash/QA-SQUAD-20261228/squad-probe.md"`；B5 命中 `.trash/QA-79T-OPS/cleanup/perm-probe.md` | 未返回 |
| 33 | `trash_restore` | PASS | B5 · DEV-176 · vault-ops（B5-OPS）：`{ok:true, restoredTo:"QA-79T-OPS/cleanup/perm-probe.md", trashPath:".trash/QA-79T-OPS/cleanup/perm-probe.md"}` | 未返回 |
| 34 | `trash_purge` | PASS | B5 · DEV-176 · vault-ops（B5-OPS）：预期拒绝——空 confirm→`40092`、错 confirm→`40093`（条目未被删除） | `24263957-c006-4718-9334-c4b06c712e15` / `3ee5cd89-b6c6-4f32-a262-56a95d07b1d1` |
| 35 | `trash_export` | PASS | B2 · DEV-174 · analyst（B2-AN）：`{format:"json", total:8, items:[8]}` | 未返回 |
| 36 | `active_file_get_path` | PASS | B4 · DEV-175 · analyst（B4-AN）：`{path:"QA-79T-OPS/notes/main.md"}`（`open_file` 后；步骤 12 复测一致） | 未返回 |
| 37 | `ui_render` | PASS | B4 · DEV-175 · analyst（B4-AN）：`renderer:"obsidian"`，`html` 非空且含 `patched-by-79t` | 未返回 |
| 38 | `open_file` | PASS | B4 · DEV-175 · vault-ops（B4-OPS）：`{"message":"OK"}`；`audit_list(op=ui.open)` 结果 `ok` | `a9398ba7-87c4-4f93-9103-791b26ade6c4`（audit 查得） |
| 39 | `audit_list` | PASS | B0 · DEV-170 · vault-ops/analyst（B0-OPS1/AN）：`items` 含 `note.write` result `ok`（requestId `783373ca…`）、`file.delete`/`folder.delete` `ok` | 未返回（自读） |
| 40 | `property_list` | PASS | B2 · DEV-174 · analyst（B2-AN）：`properties:{title,tags,status,owner}`；`keys` 无 `priority`；`types.qa_79t:"text"` | 未返回 |
| 41 | `property_set` | PASS | B1 · DEV-172 · vault-ops（B1-OPS）：`{ok:true, key:"priority", value:3, version:"bedd4b"}` | 未返回 |
| 42 | `property_add` | PASS | B1 · DEV-172 · vault-ops（B1-OPS）：新键 `owner="squad79"` ok（version `195c24`）；重复键→`40900` | `e9701555-90d3-4c0d-bc4a-108e44bf658c`（40900 分支） |
| 43 | `property_delete` | PASS | B1 · DEV-172 · vault-ops（B1-OPS）：`{ok:true, deleted:true, version:"11591d"}` | 未返回 |
| 44 | `property_types_get` | PASS | B2 · DEV-174 · analyst（B2-AN）：`types:{status:"text", n_key:"number", b_key:"checkbox", qa_79t:"text"}` | 未返回 |
| 45 | `property_types_set` | PASS | B1/B5 · DEV-172/176 · vault-ops：B1 加 `qa_79t`→`{ok:true, needsReload:true, backup:"20261228T044111683Z-205f"}`；B5 恢复原 3 键→`{ok:true, backup:"20261228T045051659Z-d72e"}` | 未返回 |
| 46 | `tag_list` | PASS | B2 · DEV-174 · analyst（B2-AN）：`[{name:"qa-79t",count:4},{name:"qa-79t-base",count:3}]` | 未返回 |
| 47 | `tag_add` | PASS | B1 · DEV-172 · vault-ops（B1-OPS）：`{ok:true, changed:["qa-79t-added"], tags:["qa-79t","qa-79t-added"]}` | 未返回 |
| 48 | `tag_remove` | PASS | B1 · DEV-172 · vault-ops（B1-OPS）：`{ok:true, changed:["qa-79t-added"], tags:["qa-79t"]}` | 未返回 |
| 49 | `tag_export` | PASS | B2 · DEV-174 · analyst（B2-AN）：json `tags` 2 项；csv `content` 首行 `name,count`、`rowCount:2` | 未返回 |
| 50 | `link_list` | PASS | B2 · DEV-174 · analyst（B2-AN）：note-b `backlinks:[note-a.md, note-c.md]`；note-a `links:[note-b.md]` | 未返回 |
| 51 | `graph_query` | PASS | B2 · DEV-174 · analyst（B2-AN）：neighbors 3 nodes/2 edges（note-a→note-b）；statistics `notes:13, links:2, unresolvedLinks:1` | 未返回 |
| 52 | `link_broken` | PASS | B2 · DEV-174 · analyst（B2-AN）：`items:[{source:"QA-79T-OPS/links/note-broken.md", target:"NoSuch-79T"}], total:1` | 未返回 |
| 53 | `canvas_read` | PASS | B2 · DEV-174 · analyst（B2-AN）：`nodes[0].text:"hello 79t"`，`stat.size:183` | 未返回 |
| 54 | `canvas_write` | PASS | B1 · DEV-172 · vault-ops（B1-OPS）：`{ok:true, bytes:183, version:"fdbb15"}` | 未返回 |
| 55 | `canvas_validate` | PASS | B2 · DEV-174 · analyst（B2-AN）：`{valid:true, nodeCount:1, edgeCount:0, errors:[]}` | 未返回 |
| 56 | `base_list` | PASS | B2 · DEV-174 · analyst（B2-AN）：`items:[{path:"QA-79T-OPS/base/rows.base", valid:true, views:[Table]}]` | 未返回 |
| 57 | `base_read` | PASS | B2 · DEV-174 · analyst（B2-AN）：`valid:true`、`views:[Table]`、`raw` 含 `file.hasTag("qa-79t-base")` | 未返回 |
| 58 | `base_query` | PASS | B4 · DEV-175 · analyst（B4-AN）：rows 3 行——`row-1/open`、`row-2/closed`、`row-3/open`；`columns:[名称,status]` | 未返回 |
| 59 | `base_create` | PASS | B1 · DEV-172 · vault-ops（B1-OPS）：`{ok:true, created:true, views:[{name:"Table",type:"table"}], warnings:[]}` | 未返回 |
| 60 | `base_export` | PASS | B4 · DEV-175 · analyst（B4-AN）：`{format:"json", rowCount:3, rows:3}` | 未返回 |
| 61 | `base_validate` | PASS | B2 · DEV-174 · analyst（B2-AN）：`{valid:true, views:[Table], errors:[], warnings:[]}` | 未返回 |
| 62 | `dataview_detect` | PASS | B4 · DEV-175 · analyst（B4-AN）：`{plugin:"dataview", installed:true, enabled:true, hasApi:true, version:"0.5.68"}` | 未返回 |
| 63 | `dataview_query` | PASS | B4 · DEV-175 · analyst（B4-AN）：`LIST FROM "QA-79T-OPS/notes"` → `rowCount:3`，`values` 含 `main.md`/`copy-dst.md`/`move-dst.md` | 未返回 |
| 64 | `plugin_list` | PASS | B4 · DEV-175 · admin（B4-ADMIN）：`total:32`；含 `dataview`（enabled/hasApi true）与 `qa-test-ext`（enabled/hasApi true） | 未返回 |
| 65 | `plugin_enable` | PASS | B3 · DEV-173 · admin（B3-ADMIN）：`qa-test-ext` → `{ok:true, enabled:true, needsReload:true}`；`community-plugins.json` 恢复 `["dataview","qa-test-ext"]` | 未返回 |
| 66 | `plugin_disable` | PASS | B3 · DEV-173 · admin（B3-ADMIN）：`qa-test-ext` → `{ok:true, enabled:false, needsReload:true}`；`community-plugins.json`=`["dataview"]` | 未返回 |
| 67 | `plugin_settings_get` | PASS | B3 · DEV-173 · admin（B3-ADMIN）：`{exists:false, settings:null}` → `{exists:true, settings:{qaProbe:"79t-b3"}}` → `{exists:true, settings:{}}` | 未返回 |
| 68 | `plugin_settings_set` | PASS | B3 · DEV-173 · admin（B3-ADMIN）：`{ok:true, path:".obsidian/plugins/qa-test-ext/data.json", needsReload:true}`（写入 + `null` 删键两次） | 未返回 |
| 69 | `plugin_config_get` | PASS | B3 · DEV-173 · admin（B3-ADMIN）：`appearance.json`=`{theme:"moonstone",showRibbon:true}`；`community-plugins.json` 读取 | 未返回 |
| 70 | `plugin_config_set` | PASS | B3 · DEV-173 · admin（B3-ADMIN）：`{ok:true, backup:"20261228T044052500Z-30e8", needsReload:true}`，`config` 含 `qaProbe` 且保留原键 | 未返回 |
| 71 | `plugin_backup_list` | PASS | B3 · DEV-173 · admin（B3-ADMIN）：`items` 含 `backupId:"20261228T044052500Z-30e8"` | 未返回 |
| 72 | `plugin_backup_restore` | PASS | B3 · DEV-173 · admin（B3-ADMIN）：`{ok:true, restoredFrom:"20261228T044052500Z-30e8", snapshot:"20261228T044054640Z-87e2", needsReload:true}`；读回无 `qaProbe` | 未返回 |
| 73 | `extension_list` | PASS | B4 · DEV-175 · admin（B4-ADMIN）：`extensions` 含 `qa-test-ext`（routes `/qa-test-ext/echo`，`mcpTools:["ext_qa_echo","ext_qa_mutate"]`） | 未返回 |
| 74 | `capabilities_list` | PASS | B0 · DEV-170 · vault-ops/analyst（B0-OPS1/AN）：`policy:{readOnly:false, allowVaultDelete:false, confirmDestructive:true, adminEnabled:true}`、`coreOps` 79 | 未返回 |
| 75 | `server_settings_get` | PASS | B3 · DEV-173 · admin（B3-ADMIN）：`tabTitle:"note-vault"`、`writeCoalesceMs:0` 等白名单键 | 未返回 |
| 76 | `server_plugins_list` | PASS | B3 · DEV-173 · admin（B3-ADMIN）：`local-rest-api` enabledVaults `[ignis-qa-vault, ignis-qa-second, ignis-qa-squad79-tmp-r]`；`headless-sync` `[]` | 未返回 |
| 77 | `server_settings_update` | PASS | B3 · DEV-173 · admin（B3-ADMIN）：`tabTitle` `vault`→`note-vault` 均 `ok:true`；负向 `writeCoalesceMs:-1`→`40091` | `f9aa85ce-0e07-445b-9516-941fdb42ef88`（拒绝分支） |
| 78 | `server_plugin_enable` | PASS | B3 · DEV-173 · admin（B3-ADMIN）：`headless-sync` @ `ignis-qa-second` → `{ok:true, enabled:true}`；列表反映 | 未返回 |
| 79 | `server_plugin_disable` | PASS | B3 · DEV-173 · admin（B3-ADMIN）：`{ok:true, enabled:false}`；`enabledVaults:[]` | 未返回 |

## 5. 偏差与观察（非插件缺陷）

1. **B1 步骤 4 `vault_patch` 标题路径（测试输入修正，非缺陷）**：按 issue 原文 `target:["Section B"]` 被拒 `40402`（`heading ["Section B"] was not found`，requestId `1181788b-44aa-42f5-9358-0e2afe1245d8`）；`vault_get_document_map` 返回的标题树为 `Main → {Section A, Section B}`，按文档树路径 `["Main","Section B"]`（ifMatch `e2b0a0`）调用成功并读回一致。结论：markdown-patch 2 的标题目标按根路径解析，嵌套标题需带父级；是验收用例参数写法问题，不是工具缺陷。矩阵已按此记录。
2. **B2 步骤 3 断言笔误（验收断言缺陷，非工具缺陷）**：请求 issue 写了「content 不含 `alpha line`」，但 B1 夹具的 Section A 本就保留 `alpha line`（§4 只替换了 Section B）。`vault_read` 调用成功、无 `errorCode`，返回内容与 B1 实际状态一致；ignis-lead 复核确认属断言笔误。已在 `docs/qa/squad-acceptance-matrix.md` 修正期望断言；`vault_read` 的 PASS 依据为 B0 读回 + B2 成功返回，不构成插件 FAIL。
3. **B4 首次尝试受环境中断（非插件缺陷）**：04:45–04:47 UTC 本机 Docker Desktop 引擎停止，8080 无监听，成员 MCP 报 `ECONNREFUSED` / `MCP server "ignis" is not connected`，**无调用到达 Ignis**（无 errorCode/requestId），ignis-lead 按规则将 DEV-175 置 `blocked`。@filter 重启 Docker Desktop + `ignis-qa`、复核在线桥（`/extensions` 含 `qa-test-ext`、`tools/list`=81）后在 DEV-175 回复恢复，重派后 12/12 步一次通过。
4. **`search_query` MCP 返回形状**：B2 观察到返回 `{items:[...]}`（而非裸数组），文本未见 `_meta.pagination`。与仓库中 open 的 PR #16（`fix(plugin): wrap MCP array results in an items record for structuredContent`）所列行为一致；核心断言（命中含 `main.md`）满足，不判 FAIL。
5. **`vault_export` 大响应**：MCP 返回 670,005 字符（base64），超出客户端单次 token 上限被 harness 落盘；analyst 解析落盘文件确认 `size:502445`（≤1 MiB，未触发 `41310`）并核对 zip 魔数。调用成功。
6. **`needsReload:true` 类写入**：`property_types_set`（B1 写/B5 还原）、`plugin_config_set`、`plugin_settings_set`、`plugin_enable/disable`、`plugin_backup_restore` 均返回 `needsReload:true`（写盘成功、待 Ignis 重载生效）；均在 B3/B5 按步骤恢复原值（`types.json`、`appearance.json`、`community-plugins.json`、`tabTitle` 已核回原始内容）。
7. **残留（QA 专用、无害）**：`.trash` 保留 QA 前缀条目（`QA-SQUAD-20261228*`、`QA-79T-OPS 1` 等，均非 permanent）；`qa-test-ext` 的 `data.json` 为 `{}`（`plugin_settings_set` 建键后删键的结果）；`community-plugins.json` 经写回后为 2 空格缩进格式（内容 `["dataview","qa-test-ext"]` 一致）。

## 6. 清理与最终状态（verified，2026-12-28 04:52 UTC 后）

| 项 | 结果 |
|---|---|
| 在线 tab | `online-stop.ps1 -Name main` 已停止；`tools/list` 回到 79 |
| 临时 vault `ignis-qa-squad79-tmp-r` | 已清理：`POST /api/plugins/local-rest-api/disable {vault}` + `DELETE /api/vault/remove?vault=…`；`GET /vaults` → `["ignis-qa-vault","ignis-qa-second"]` |
| `types.json` | `{types:{status:"text", n_key:"number", b_key:"checkbox"}}`（原值） |
| `community-plugins.json` | `["dataview","qa-test-ext"]`（原值） |
| `appearance.json` | `{"theme":"moonstone","showRibbon":true}`（原值） |
| 服务器设置 | `tabTitle:"note-vault"`、`writeCoalesceMs:0`（原值） |
| 服务器插件启用 | `local-rest-api`: `["ignis-qa-vault","ignis-qa-second"]`；`headless-sync`: `[]`（原值） |
| QA vault 根目录 | `README.md`、`.obsidian`、`.trash`（`QA-79T-OPS` 已移入 `.trash/QA-79T-OPS 1`；`README.md` 未改动） |
| 容器 | `ignis-qa` 运行中，`STATUS: ok`；未改插件代码、未改部署 |

## 7. 复核方式

- 请求 issue 与 run 列表：`multica issue runs <DEV-172|174|173|175|176> --output json`。
- 逐 run 消息（核对 `mcp__ignis__<tool>` tool_use 与结果）：`multica issue run-messages <run-id> --issue <request-issue> --output json`。
- 79 工具 ↔ 证据一致性：对全部 run transcript 提取 `mcp__ignis__*` tool_use，去重后与 `plugins/obsidian-ignis-rest-api/server-plugin/lib/ops/catalog.js` 的 79 个核心 MCP 工具名逐项比对 → 79/79 命中，0 缺失、0 多余。
- 交叉对照（不计入小队证据）：`docs/qa/acceptance-report.md`（QA 直连/脚本验收 88/88 AC、74/74 格 PASS）；本报告与其结论一致。
