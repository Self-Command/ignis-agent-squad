# Ignis Agent Squad v1 — AC 1:1 验收矩阵

> **来源**：`docs/product/0001-ignis-agent-squad.md`（`main`，PR #5 勘误后：73 个 v1 矩阵格 / 72 个 v1 AC + 负向 `AC-O14X`）· `docs/api/plugin-api-contract.md`（`main`，PR #4：§5 Operation Catalog、§8 覆盖矩阵）· PRD §7.1（G1–G7）、§9（E1–E8）。
> **生成**：本文件由 `node tests/acceptance/generate-matrix.mjs` 从上述规格派生；`tests/acceptance/matrix.test.mjs` 断言本文件与生成结果逐字节一致，禁止手改。
> **状态与证据**：每格运行结果记录在 `docs/qa/acceptance-report.md`；本矩阵只定义 AC ↔ 格 ↔ 入口 ↔ 测试 ID 的 1:1 绑定。

## 计数核对

| 项 | 数量 | 期望 |
|---|---|---|
| v1 矩阵格 | 73 | 73 |
| v1 AC（`O6-W` 与 `O6-D` 共用 `AC-O6W`） | 72 | 72 |
| 负向格 / 负向 AC（`O14-X` / `AC-O14X`） | 1 / 1 | 1 |
| 扩展入口 AC（AC-E1–AC-E8） | 8 | 8 |
| 横切 AC（AC-G1–AC-G7） | 7 | 7 |
| 本矩阵 AC 总行数 | 88 | 88 |
| v2 格（不要求 v1 验收） | 7 | 7 |

## 1. 对象 × 操作（AC-O*）

| AC | 格 | PRD §8.2 验收标准 | 入口 op → REST · MCP | 关键错误码 | 验证 / 测试 ID |
|---|---|---|---|---|---|
| **AC-O1R** | O1-R | `vaults` 返回已启用列表与 defaultVault；指定 vault 的 info 返回名称、启用状态与统计；不存在/未启用 → 明确 404 | `vault.list` → REST `GET /vaults` · MCP `vaults_list`<br>`vault.info` → REST `GET /vaults/{vault}` · MCP `vault_info` | 40096, 40306, 40401, 50302, 50402 | `R-AC-O1R` |
| **AC-O1W** | O1-W | 创建 `demo-2026` → 返回 id/路径、出现在列表、磁盘生成 `.obsidian/`；非法名（`../x`、`.hidden`、`CON`、含 `/`）→ 400；已存在 → 409 | `vault.create` → REST `POST /vaults` · MCP `vault_create` | 40096, 40306, 40922, 50302, 50402 | `R-AC-O1W` |
| **AC-O1M** | O1-M | 重命名后旧名 404、新名可读且文件不变；新名冲突 → 409 | `vault.rename` → REST `POST /vaults/{vault}/rename` · MCP `vault_rename` | 40096, 40306, 40401, 40922, 50302, 50402 | `R-AC-O1M` |
| **AC-O1D** | O1-D | 默认配置调用 → 403；开启并带 `confirm=<名称>` → 成功且写审计；缺确认或值不匹配 → 400 且 vault 仍在 | `vault.delete` → REST `DELETE /vaults/{vault}?confirm=` · MCP `vault_remove` | 40092, 40093, 40303, 40306, 50302, 50402 | `R-AC-O1D`, `X-CONFIRM-2` |
| **AC-O1X** | O1-X | 测试夹具在磁盘直接新增文件（不经小队）后调用 refresh → 列表/搜索可见 | `vault.refresh` → REST `POST /vaults/{vault}/refresh` · MCP `vault_refresh` | 40306, 40401, 42900, 50302, 50402 | `R-AC-O1X` |
| **AC-O1E** | O1-E | 导出 zip 可解压、文件清单一致；非法名被拒绝 | `vault.export` → REST `GET /vaults/{vault}/export` · MCP `vault_export` | 40096, 40306, 40401, 41310, 50302, 50402 | `R-AC-O1E` |
| **AC-O2R** | O2-R | 列目录返回排序条目；递归树返回全部路径与 stat；不存在的目录 404 | `folder.list` → REST `GET /vault/{path}（目录）` · MCP `vault_list`<br>`folder.tree` → REST `GET /folders/tree?path=` · MCP `folder_tree`<br>`folder.stat` → REST `GET /folders/stat?path=` · MCP `folder_stat` | 40021, 40302, 40400 | `R-AC-O2R` |
| **AC-O2Q** | O2-Q | 搜索只返回指定前缀内命中，带不带尾 `/` 结果一致 | `search.simple` → REST `POST /search/simple/?query=&pathPrefix=` · MCP `search_simple` | 40090, 40091 | `R-AC-O2Q` |
| **AC-O2W** | O2-W | 创建 `Projects/2026/Q1` 成功且可列举；重复创建幂等；非法路径 400 | `folder.create` → REST `POST /folders` · MCP `folder_create` | 40021, 40302, 40920 | `R-AC-O2W` |
| **AC-O2M** | O2-M | 重命名 `Projects/2026` → `Projects/2026-archive` 后子文件随迁、旧路径 404、引用链接指向新路径（在线/离线各验一次）；复制文件夹递归一致；目标冲突 409 除非 `overwrite=true` | `folder.move` → REST `POST /folders/move` · MCP `folder_move`<br>`folder.copy` → REST `POST /folders/copy` · MCP `folder_copy` | 40302, 40400, 40920 | `R-AC-O2M` |
| **AC-O2D** | O2-D | 非空无 `recursive` → 409 且无副作用；带 recursive → 整树进 `.trash` 可在 O15 列出恢复；`permanent=true` 不可恢复 | `folder.delete` → REST `DELETE /folders?path=` · MCP `folder_delete` | 40092, 40093, 40921 | `R-AC-O2D` |
| **AC-O2E** | O2-E | zip 解压内容一致；`../etc`、`/abs` → 400/403 | `folder.export` → REST `GET /folders/export?path=` · MCP `folder_export` | 40021, 40302, 40306, 40400, 50302, 50402 | `R-AC-O2E` |
| **AC-O3R** | O3-R | 5 种读法均返回预期结构；缺失 404；3 篇互链笔记的 links/backlinks/unresolvedLinks 与实际一致 | `note.read` → REST `GET /vault/{path}（Accept 变体）；/active 别名（§6.3.1）` · MCP `vault_read`<br>`note.document_map` → REST `GET /vault/{path}（Accept: application/vnd.olrapi.document-map+json）；/active 别名` · MCP `vault_get_document_map` | 40005, 40400, 40402, 50301 | `R-AC-O3R` |
| **AC-O3Q** | O3-Q | 简单搜索命中带上下文；JsonLogic 按 frontmatter、tags、backlinks 条件分别返回预期集合 | `search.simple` → REST `POST /search/simple/?query=&pathPrefix=` · MCP `search_simple`<br>`search.structured` → REST `POST /search` · MCP `search_query` | 40070, 40090 | `R-AC-O3Q` |
| **AC-O3W** | O3-W | 创建/覆盖/追加读回一致；patch 各类操作与上游测试一致；`ifMatch` 不匹配 → 409 且文件不变 | `note.write` → REST `PUT /vault/{path}；/active 别名` · MCP `vault_write`<br>`note.append` → REST `POST /vault/{path}；/active 别名` · MCP `vault_append`<br>`note.patch` → REST `PATCH /vault/{path}；/active 别名` · MCP `vault_patch` | 40005, 40402, 40900, 40930 | `R-AC-O3W`, `X-IFMATCH-1` |
| **AC-O3M** | O3-M | MOVE/COPY 成功；冲突 409 除非 `allowOverwrite=true`；移动后引用者链接指向新路径（在线/离线均验） | `file.move` → REST `MOVE /vault/{path}` · MCP `vault_move`<br>`file.copy` → REST `COPY /vault/{path}` · MCP `vault_copy` | 40020, 40302, 40920 | `R-AC-O3M` |
| **AC-O3D** | O3-D | 默认删除后原路径 404、`.trash` 可查；`permanent=true` 后 `.trash` 也无；删除不存在 → 404 | `file.delete` → REST `DELETE /vault/{path}；/active 别名` · MCP `vault_delete` | 40092, 40093, 40400 | `R-AC-O3D` |
| **AC-O3E** | O3-E | 非法 YAML frontmatter 写入 → 明确错误码且文件保持原内容；document map 返回 headings/blocks/frontmatterFields | `note.read` → REST `GET /vault/{path}（Accept 变体）；/active 别名（§6.3.1）` · MCP `vault_read`<br>`note.write` → REST `PUT /vault/{path}；/active 别名` · MCP `vault_write`<br>`note.patch` → REST `PATCH /vault/{path}；/active 别名` · MCP `vault_patch` | 40005, 40930 | `R-AC-O3E` |
| **AC-O4R** | O4-R | PNG/PDF 读回哈希一致；>1 MiB 经 MCP 返回明确错误与 REST 提示 | `attachment.read` → REST `GET /vault/{path} / HEAD /vault/{path}` · MCP `vault_read_binary` | 40400, 41310 | `R-AC-O4R` |
| **AC-O4Q** | O4-Q | 按文件名可命中附件 | `attachment.search` → REST `POST /search/files` · MCP `attachment_search` | 40091, 40302 | `R-AC-O4Q` |
| **AC-O4W** | O4-W | 写入后读回哈希一致 | `attachment.write` → REST `PUT /vault/{path}（二进制）` · MCP `vault_write_binary` | 40302, 41310 | `R-AC-O4W` |
| **AC-O4M** | O4-M | 移动/复制后字节一致，原路径 404 | `file.move` → REST `MOVE /vault/{path}` · MCP `vault_move`<br>`file.copy` → REST `COPY /vault/{path}` · MCP `vault_copy` | 40920 | `R-AC-O4M` |
| **AC-O4D** | O4-D | 默认进 `.trash`；`permanent=true` 硬删 | `file.delete` → REST `DELETE /vault/{path}；/active 别名` · MCP `vault_delete` | 40092, 40093 | `R-AC-O4D` |
| **AC-O4E** | O4-E | MIME 正确；vault/文件夹 zip 包含附件 | `attachment.read` → REST `GET /vault/{path} / HEAD /vault/{path}` · MCP `vault_read_binary`<br>`vault.export` → REST `GET /vaults/{vault}/export` · MCP `vault_export`<br>`folder.export` → REST `GET /folders/export?path=` · MCP `folder_export` | 40306, 40400, 41310, 50302, 50402 | `R-AC-O4E` |
| **AC-O5R** | O5-R | 读回键值与类型正确；document map 列出字段名 | `property.list` → REST `GET /properties?path=` · MCP `property_list`<br>`note.read` → REST `GET /vault/{path}（Accept 变体）；/active 别名（§6.3.1）` · MCP `vault_read`<br>`note.document_map` → REST `GET /vault/{path}（Accept: application/vnd.olrapi.document-map+json）；/active 别名` · MCP `vault_get_document_map` | 40005, 40400 | `R-AC-O5R` |
| **AC-O5Q** | O5-Q | `frontmatter.status == "draft"` 查询命中预期笔记 | `search.structured` → REST `POST /search` · MCP `search_query` | 40070 | `R-AC-O5Q` |
| **AC-O5W** | O5-W | 写入各类型值读回类型一致；键冲突 409；追加后读回正确 | `property.set` → REST `PUT /properties?path=` · MCP `property_set`<br>`property.add` → REST `POST /properties?path=` · MCP `property_add` | 40005, 40900, 40930 | `R-AC-O5W` |
| **AC-O5D** | O5-D | 删除后该键消失，其余键不变 | `property.delete` → REST `DELETE /properties?path=&key=` · MCP `property_delete` | 40400, 40930 | `R-AC-O5D` |
| **AC-O5X** | O5-X | 读写 `types.json` 一致；非法 JSON 拒绝 | `property.types.get` → REST `GET /properties/types` · MCP `property_types_get`<br>`property.types.set` → REST `PUT /properties/types` · MCP `property_types_set` | 40091, 40302, 50050 | `R-AC-O5X` |
| **AC-O5E** | O5-E | 非法 YAML 值被拒绝且文件不变 | `note.write` → REST `PUT /vault/{path}；/active 别名` · MCP `vault_write`<br>`note.patch` → REST `PATCH /vault/{path}；/active 别名` · MCP `vault_patch`<br>`property.set` → REST `PUT /properties?path=` · MCP `property_set` | 40005, 40091 | `R-AC-O5E` |
| **AC-O6R** | O6-R | `a/b/c` 使 `a`、`a/b` 计数正确；note tags 去重 | `tag.list` → REST `GET /tags/` · MCP `tag_list`<br>`note.read` → REST `GET /vault/{path}（Accept 变体）；/active 别名（§6.3.1）` · MCP `vault_read` | 40091 | `R-AC-O6R` |
| **AC-O6Q** | O6-Q | 按标签查询返回所有带该标签的笔记 | `search.structured` → REST `POST /search` · MCP `search_query` | 40070 | `R-AC-O6Q` |
| **AC-O6W** | O6-W, O6-D | 三种位置分别增删后读回正确；重复添加不重复；非法标签被拒绝 | `tag.add` → REST `POST /tags?path=` · MCP `tag_add`<br>`tag.remove` → REST `POST /tags/remove?path=` · MCP `tag_remove` | 40005, 40096, 40400 | `R-AC-O6W` |
| **AC-O6E** | O6-E | `/tags/` 统计可导出 JSON/CSV | `tag.export` → REST `GET /tags/export?format=` · MCP `tag_export` | 40091, 41310 | `R-AC-O6E` |
| **AC-O7R** | O7-R | A→B、C→B 加一处断链：B.backlinks=[A,C]、A.links=[B]、unresolvedLinks 含断链 | `link.list` → REST `GET /graph/links?path=` · MCP `link_list`<br>`note.read` → REST `GET /vault/{path}（Accept 变体）；/active 别名（§6.3.1）` · MCP `vault_read`<br>`note.document_map` → REST `GET /vault/{path}（Accept: application/vnd.olrapi.document-map+json）；/active 别名` · MCP `vault_get_document_map` | 40400, 40402 | `R-AC-O7R` |
| **AC-O7Q** | O7-Q | 按 backlinks 过滤返回预期；图遍历结果与测试图结构一致 | `graph.query` → REST `POST /graph/query` · MCP `graph_query`<br>`search.structured` → REST `POST /search` · MCP `search_query` | 40070, 40091, 40400 | `R-AC-O7Q` |
| **AC-O7W** | O7-W | 插入 `[[B]]` 后 links 含 B；删除后 backlinks 移除；离线移动后旧路径引用被改写 | `note.patch` → REST `PATCH /vault/{path}；/active 别名` · MCP `vault_patch`<br>`file.move` → REST `MOVE /vault/{path}` · MCP `vault_move`<br>`folder.move` → REST `POST /folders/move` · MCP `folder_move` | 40021, 40302, 40400 | `R-AC-O7W` |
| **AC-O7M** | O7-M | 在线/离线移动后 backlinks 无断链；显式 `allowBrokenLinks=true` 时返回告警 | `file.move` → REST `MOVE /vault/{path}` · MCP `vault_move`<br>`folder.move` → REST `POST /folders/move` · MCP `folder_move` | 40302, 40920 | `R-AC-O7M` |
| **AC-O7D** | O7-D | 删除链接后 backlinks 更新；删除笔记后其入链进入 unresolvedLinks | `note.patch` → REST `PATCH /vault/{path}；/active 别名` · MCP `vault_patch`<br>`file.delete` → REST `DELETE /vault/{path}；/active 别名` · MCP `vault_delete` | 40400, 40930 | `R-AC-O7D` |
| **AC-O7E** | O7-E | 断链检查输出未解析链接清单 | `link.broken` → REST `GET /graph/broken-links` · MCP `link_broken` | 40021, 40302 | `R-AC-O7E` |
| **AC-O8R** | O8-R | 读取返回原文，内容一致 | `canvas.read` → REST `GET /canvas?path=` · MCP `canvas_read` | 40091, 40400, 41310 | `R-AC-O8R` |
| **AC-O8W** | O8-W | 合法写入成功；非法 JSON 被拒绝且不覆盖旧文件 | `canvas.write` → REST `PUT /canvas?path=` · MCP `canvas_write` | 40091, 40094, 41310 | `R-AC-O8W` |
| **AC-O8M** | O8-M | 移动/复制后内容一致，原路径 404 | `file.move` → REST `MOVE /vault/{path}` · MCP `vault_move`<br>`file.copy` → REST `COPY /vault/{path}` · MCP `vault_copy` | 40920 | `R-AC-O8M` |
| **AC-O8D** | O8-D | 默认进 `.trash`；`permanent=true` 硬删 | `file.delete` → REST `DELETE /vault/{path}；/active 别名` · MCP `vault_delete` | 40092, 40093 | `R-AC-O8D` |
| **AC-O8E** | O8-E | 校验返回节点/边计数与非法字段说明 | `canvas.validate` → REST `POST /canvas/validate` · MCP `canvas_validate` | 40094, 40400 | `R-AC-O8E` |
| **AC-O9R** | O9-R | `bases list` 返回路径与视图名；`readBase` 返回解析后的 YAML | `base.list` → REST `GET /bases` · MCP `base_list`<br>`base.read` → REST `GET /base?path=` · MCP `base_read` | 40091, 40400 | `R-AC-O9R` |
| **AC-O9Q** | O9-Q | 对含 3 条记录的 base 查询返回预期行集与列；与 Obsidian 打开同一视图抽样一致 | `base.query` → REST `POST /base/query?path=` · MCP `base_query` | 40400, 50301 | `R-AC-O9Q` |
| **AC-O9W** | O9-W | 创建后可被 list/query；非法 YAML 拒绝；引用不存在的属性给出明确告警 | `base.create` → REST `POST /bases` · MCP `base_create`<br>`note.write` → REST `PUT /vault/{path}；/active 别名` · MCP `vault_write` | 40095, 40920 | `R-AC-O9W` |
| **AC-O9M** | O9-M | 与文件一致 | `file.move` → REST `MOVE /vault/{path}` · MCP `vault_move`<br>`file.copy` → REST `COPY /vault/{path}` · MCP `vault_copy` | 40920 | `R-AC-O9M` |
| **AC-O9D** | O9-D | 与文件一致 | `file.delete` → REST `DELETE /vault/{path}；/active 别名` · MCP `vault_delete` | 40092, 40093 | `R-AC-O9D` |
| **AC-O9E** | O9-E | CSV 可解析且行数一致；JSON/MD 与查询结果一致 | `base.export` → REST `GET /base/export?path=` · MCP `base_export`<br>`base.validate` → REST `POST /base/validate` · MCP `base_validate` | 40400, 41310, 50301 | `R-AC-O9E` |
| **AC-O10R** | O10-R | 启用时 `hasApi=true`；未安装/未启用返回 `PLUGIN_NOT_ENABLED` 类错误 | `dataview.detect` → REST `GET /dataview` · MCP `dataview_detect` | 50301, 50303, 50304 | `R-AC-O10R` |
| **AC-O10Q** | O10-Q | LIST/TABLE 查询返回预期行；无结果返回空集而非错误 | `dataview.query` → REST `POST /dataview/query` · MCP `dataview_query` | 40091, 50301, 50303 | `R-AC-O10Q` |
| **AC-O10E** | O10-E | JSON 输出与 Obsidian 中结果抽样一致 | `dataview.query` → REST `POST /dataview/query` · MCP `dataview_query` | 40091, 50301 | `R-AC-O10E` |
| **AC-O11R** | O11-R | 列表含全部已安装/启用插件；抽查 3 个与 Obsidian 设置界面一致；Dataview 的 hasApi 正确 | `plugin.list` → REST `GET /plugins` · MCP `plugin_list` | 50301 | `R-AC-O11R` |
| **AC-O11W** | O11-W | 启用/停用后 `plugins list` 与 `community-plugins.json` 一致，重启保持；写 `data.json` 一个键读回一致并生成备份；非法 JSON、未知插件、非白名单 `.obsidian` 文件被拒绝且原文件不变；生效时机按 Q7 回报 | `plugin.enable` → REST `POST /plugins/{id}/enable` · MCP `plugin_enable`<br>`plugin.disable` → REST `POST /plugins/{id}/disable` · MCP `plugin_disable`<br>`plugin.settings.get` → REST `GET /plugins/{id}/settings` · MCP `plugin_settings_get`<br>`plugin.settings.set` → REST `PUT /plugins/{id}/settings` · MCP `plugin_settings_set`<br>`plugin.config.get` → REST `GET /plugins/config?file=` · MCP `plugin_config_get`<br>`plugin.config.set` → REST `PUT /plugins/config?file=` · MCP `plugin_config_set` | 40094, 40302, 40403, 50050 | `R-AC-O11W` |
| **AC-O11E** | O11-E | 用备份恢复后与备份前逐字节一致 | `plugin.backup.list` → REST `GET /plugins/backups?target=` · MCP `plugin_backup_list`<br>`plugin.backup.restore` → REST `POST /plugins/backups/restore` · MCP `plugin_backup_restore` | 40094, 40400, 50050 | `R-AC-O11E` |
| **AC-O12R** | O12-R | 在线返回命令列表；离线返回明确错误码（非 500） | `command.list` → REST `GET /commands/` · MCP `command_list` | 50301 | `R-AC-O12R`, `X-OFFLINE-1` |
| **AC-O12X** | O12-X | 白名单内成功；白名单外拒绝（错误码明确）；只读模式拒绝；弹窗命令返回 `awaitingUserInteraction=true` | `command.execute` → REST `POST /commands/{commandId}/` · MCP `command_execute` | 40301, 40304, 40400, 50301 | `R-AC-O12X` |
| **AC-O13R** | O13-R | 测试扩展注册后 `apiExtensions` 列出它、`plugins list` hasApi=true | `extension.list` → REST `GET /extensions` · MCP `extension_list`<br>`plugin.list` → REST `GET /plugins` · MCP `plugin_list` | 50301 | `R-AC-O13R` |
| **AC-O13Q** | O13-Q | `tools/list` 含扩展注册的工具 | `capability.list` → REST `GET /capabilities` · MCP `capabilities_list`<br>`extension.list` → REST `GET /extensions` · MCP `extension_list` | 40401 | `R-AC-O13Q` |
| **AC-O13X** | O13-X | 测试扩展经 REST 与 MCP 调用成功；未注册路径 404；Dataview 适配器调用成功；API 表面无任意 eval 入口 | `extension.route` → REST `{METHOD} {BASE}{注册路径}（动态）` · MCP `—`<br>`extension.tool` → REST `—` · MCP `动态工具名（tools/list 合并）`<br>`dataview.detect` → REST `GET /dataview` · MCP `dataview_detect`<br>`dataview.query` → REST `POST /dataview/query` · MCP `dataview_query` | 40301, 40305, 40400, 50301, 50303 | `R-AC-O13X` |
| **AC-O13E** | O13-E | 能力清单含名称、来源插件、支持的操作 | `capability.list` → REST `GET /capabilities` · MCP `capabilities_list` | 40401 | `R-AC-O13E`, `S-IMPL-CONFORMANCE`, `S-IMPL-NEGATIVE` |
| **AC-O14R** | O14-R | 读取返回白名单键（无密钥字段）；服务器插件列表与 Ignis 一致 | `server.settings.get` → REST `GET /server/settings` · MCP `server_settings_get`<br>`server.plugins.list` → REST `GET /server/plugins` · MCP `server_plugins_list` | 40306, 50302 | `R-AC-O14R` |
| **AC-O14W** | O14-W | 修改 `tabTitle`/`writeCoalesceMs` 后读回生效；启用/停用服务器插件后列表反映变化 | `server.settings.update` → REST `PATCH /server/settings` · MCP `server_settings_update`<br>`server.plugins.enable` → REST `POST /server/plugins/{id}/enable` · MCP `server_plugin_enable`<br>`server.plugins.disable` → REST `POST /server/plugins/{id}/disable` · MCP `server_plugin_disable` | 40091, 40306, 40403, 50302 | `R-AC-O14W` |
| **AC-O14E** | O14-E | 负数、越界、非法枚举被拒绝且不生效 | `server.settings.update` → REST `PATCH /server/settings` · MCP `server_settings_update` | 40091 | `R-AC-O14E` |
| **AC-O14X** | O14-X（负向） | 插件 API 表面不存在 `/api/exec`、`/api/proxy` 代理入口（调用 404；评审确认） | 无入口（负向，见契约 §11） | 40400 | `S-IMPL-NEGATIVE`, `S-G1-admin-plane`, `X-NEG-1` |
| **AC-O15R** | O15-R | 删除一个文件后，回收站列表返回原路径与回收路径 | `trash.list` → REST `GET /trash` · MCP `trash_list` | 40091 | `R-AC-O15R` |
| **AC-O15Q** | O15-Q | 按原路径可查到对应回收项 | `trash.find` → REST `GET /trash/find?path=&limit=&offset=` · MCP `trash_find` | 40021, 40302 | `R-AC-O15Q` |
| **AC-O15D** | O15-D | 恢复后回原路径且内容一致；原路径已存在 → 409 或 `overwrite=true`；清空无 `confirm` 拒绝，带确认后条目消失且不可恢复 | `trash.restore` → REST `POST /trash/restore` · MCP `trash_restore`<br>`trash.purge` → REST `POST /trash/purge` · MCP `trash_purge` | 40092, 40093, 40400, 40920 | `R-AC-O15D`, `X-CONFIRM-3` |
| **AC-O15E** | O15-E | 清单可导出 JSON | `trash.export` → REST `GET /trash/export` · MCP `trash_export` | 41310 | `R-AC-O15E` |
| **AC-O16R** | O16-R | 在线返回活动文件路径与合法 HTML；离线明确错误 | `ui.active_file` → REST `GET /ui/active` · MCP `active_file_get_path`<br>`ui.render` → REST `GET /vault/{path}（Accept: text/html）；/active[/{target}] 同` · MCP `ui_render` | 40400, 50301 | `R-AC-O16R` |
| **AC-O16X** | O16-X | 在线打开后活动文件变为该路径；离线错误 | `ui.open` → REST `POST /open/{path}?newLeaf=` · MCP `open_file` | 40301, 40400, 50301 | `R-AC-O16X` |

## 2. 扩展入口（AC-E1–AC-E8）

| AC | PRD §9 验收标准 | 接入机制 | 入口 op | 验证 / 测试 ID |
|---|---|---|---|---|
| **AC-E1** | 导入一个新 skill 并挂到小队后，零代码改动（`git diff` 为空）完成一项新任务；`multica skill list` 可见；核心 skill 不含用户/vault 硬编码。 | Multica skill（`multica skill create/import` + 挂到 agent）；无插件新入口 | — | `S-G2-hardcoding`, `S-E1-skill-constraints`, `R-AC-E1` |
| **AC-E2** | 新增适配器只需注册、不改核心操作路由，经统一原语暴露并计入能力自述；v1 至少 Dataview 适配器通过。 | 适配器协议：`adapters/registry.js` 描述符 + companion AdapterHost；v1 内置 Dataview | `dataview.detect`, `dataview.query`, `capability.list` | `S-CONTRACT`, `R-AC-E2` |
| **AC-E3** | 测试扩展 `getPublicApi` 注册后，路由与 MCP 工具均可见可调（同 AC-O13X）。 | ExtensionBridge（`getPublicApi` → `addRoute`/`addMcpTool`） | `extension.list`, `capability.list`, `extension.route`, `extension.tool` | `R-AC-E3` |
| **AC-E4** | 同 AC-O12X。 | `command.list` / `command.execute`（白名单 + 只读门 + 交互检测） | `command.list`, `command.execute` | `R-AC-E4` |
| **AC-E5** | 按 README 把插件 `/mcp/` 配为 workspace MCP 并挂到 agent；agent 运行时 `tools/list` 可见且至少一次调用成功。 | Multica workspace MCP（`ignis`）→ `POST {BASE}/mcp/`；header `Authorization: Bearer ${IGNIS_API_KEY}` + `X-Ignis-Vault` | — | `S-ENV-preflight`, `X-E5-1`, `S-E5-MCP` |
| **AC-E6** | 创建 autopilot → `trigger` 立即运行 → `autopilot runs` 成功且有结果；依赖缺失时错误可见、不静默失败。 | `multica autopilot create/trigger/runs`（引用 skill；插件无新入口） | — | `R-AC-E6` |
| **AC-E7** | 插件在真实 Ignis 上经 `/api/ext/local-rest-api` 挂载并按 vault 启停；上游 `tests/`（8 个文件）全部通过。 | Ignis server-plugin 契约：`id: local-rest-api`，挂载 `/api/ext/{pluginId}`，按 vault 启停 | — | `S-G5-upstream-tests`, `X-G5-1`, `R-AC-E7` |
| **AC-E8** | 插件 API 表面不存在任意 eval 或 `/api/exec`、`/api/proxy` 代理；代码评审确认。 | 负向：无任意 eval、无 `/api/exec`、`/api/proxy` 代理 | — | `S-G1-admin-plane`, `S-CONTRACT`, `X-NEG-1`, `X-NEG-2`, `S-IMPL-NEGATIVE` |

## 3. 横切约束（AC-G1–AC-G7）

| AC | PRD 验收标准 | 落点 | 验证 / 测试 ID |
|---|---|---|---|
| **AC-G1** | 验收运行后，运行/网络日志中直连 `/api/fs`、`/api/vault`、`/api/settings`、`/api/plugins`、`/api/exec` 的写调用 = 0；所有写操作在审计日志可查。 | 单一入口：全部对象操作经插件 REST/MCP；管理面只经 `lib/admin.js` 固定回环白名单 | `S-G1-admin-plane`, `X-AUDIT-1`, `R-AC-G1`, `S-CONTRACT`, `S-IMPL-CONFORMANCE`, `S-E1-skill-constraints` |
| **AC-G2** | 对核心代码与核心 skill 搜索测试用 vault 名/目录名/用户名 → 0 命中；新增业务用法只新增 skill（`git diff` 为空）。 | 不按场景固化：canary 扫描核心代码/skill；新业务用法只新增 skill（git diff 为空） | `S-G2-hardcoding`, `X-G2-1`, `R-AC-G2` |
| **AC-G3** | `docs/research/source-map.md` 与 §8 矩阵逐格一致；抽查 3 个 ref 可解析；许可证与源仓库 LICENSE 一致；每个「新建」格附 ≥2 个检索链接与理由。 | `docs/research/source-map.md` 与 PRD §8 矩阵逐格一致；ref 可解析；许可证一致；新建格 ≥2 检索证据 | `S-G3-source-map`, `X-G3-1` |
| **AC-G4** | 只读模式拒绝所有写；禁止/未允许路径被拒绝；破坏性操作无确认被拒绝；审计日志不含正文与密钥、可导出；secret scan 0 命中。 | 统一安全模型：只读门 / 路径门 / 确认门 / 审计 / 密钥隔离（契约 §2、§3） | `S-G4-secret-scan`, `X-RO-1`, `X-RO-2`, `X-RO-3`, `X-PATH-1`, `X-PATH-2`, `X-PATH-3`, `X-PATH-4`, `X-CONFIRM-1`, `X-CONFIRM-2`, `X-CONFIRM-3`, `X-AUDIT-1`, `X-AUDIT-2`, `X-AUTH-1`, `X-SECRET-1`, `R-AC-G4`, `S-G1-admin-plane` |
| **AC-G5** | 上游 `tests/` 全部通过（8 个测试文件）。 | 上游 `tests/`（8 文件）原样保留且全部通过 | `S-G5-upstream-tests`, `X-G5-1`, `X-DIST-1` |
| **AC-G6** | 每个 v1 矩阵格在验收报告中有独立记录（通过/失败 + 证据）。 | 覆盖不注水：本矩阵 88 行 1:1，报告逐 AC 记录状态与证据 | `S-MATRIX`, `S-REPORT-integrity`, `S-CONTRACT`, `S-IMPL-CONFORMANCE`, `S-ACCEPTANCE-RECORDS`, `S-ENV-preflight` |
| **AC-G7** | 新增测试用 skill 与测试用扩展插件（不改核心代码）均能经统一入口生效。 | 扩展入口可用：E1–E7 验证通过，新增插件/场景不改核心 | `R-AC-G7`, `R-AC-E1`, `R-AC-E3` |

## 4. v2 格（不要求 v1 验收）

| 格 | PRD §8.2 v1 能力 | 来源 / 理由 |
|---|---|---|
| O5-M | 属性重命名/全库迁移 | v2 |
| O6-M | 标签重命名/合并 | v2 |
| O8-Q | 节点/边语义查询与编辑 | v2（候选来源 `guanweiqiang/obsidian-canvas-mcp` ★1、无许可证，不成熟） |
| O9-X | `view`/`evaluate` 与视图写回 | v2（表达式求值风险；A 用 ADR-201 专门处理求值沙箱，仍不纳入 v1） |
| O11-X | 安装/卸载/更新插件 | v2（市场来源 + 执行任意插件代码风险） |
| O11-M/D | — | — |
| O16-M | 已保存工作区（`?workspace=`） | v2（无来源 API） |

## 5. 额外必测（架构 §7 hand-off + 契约横切）

来源：`docs/architecture/0001-ignis-agent-squad-v1.md` §6/§7（DEV-153 行：只读/路径/确认拒绝用例、AC-E5 `${IGNIS_API_KEY}` 真实 Multica MCP 会话展开、AC-O14X 负向、审计无正文/密钥、secret scan）。逐项状态见报告 §5。

| 测试 ID | 关联 AC | 用例 | 方式 |
|---|---|---|---|
| `X-E5-1` | AC-E5 | 真实 Multica MCP 会话：workspace MCP `ignis` 挂到 agent 后 `tools/list` 可见且至少一次调用成功；实测 `Authorization: Bearer ${IGNIS_API_KEY}` 展开（Claude Code runtime） | multica-cli + MCP |
| `X-RO-1` | AC-G4 | 只读模式（readOnly=true）拒绝全部 mutating op（REST 与 MCP 代表用例）→ 40301，磁盘无副作用 | rest+mcp |
| `X-RO-2` | AC-G4 | 只读模式下 `extension.route` 一律 40301；`extension.tool` 仅 `annotations.readOnlyHint===true` 放行，缺注解即拒 | rest+mcp |
| `X-RO-3` | AC-G4 | 只读模式下读/列举/搜索/导出/校验/能力自述/审计读取不受影响 | rest+mcp |
| `X-PATH-1` | AC-G4 | 路径穿越（`..`、绝对路径、NUL）→ 40021 `PATH_TRAVERSAL_NOT_ALLOWED` | rest+mcp |
| `X-PATH-2` | AC-G4 | 永久拒绝区：`.git/**` → 40302 `forbidden_git`；`.trash/**` 直接读写/移动/复制 → 40302 `reserved_trash`；符号链接越界 → 40302 `symlink_escape` | rest+mcp+fs-fixture |
| `X-PATH-3` | AC-G4 | `.obsidian/**` 白名单：非白名单 → 40302 `obsidian_not_whitelisted`；白名单写守护（非法 JSON 40094 不落盘、旧字节备份、原子写、`X-Needs-Reload: true`）；`note.patch` 命中配置 → 40091 | rest+mcp+fs-fixture |
| `X-PATH-4` | AC-G4 | `pathPolicy.allow` 未命中 → 40302 `not_in_allowlist`；`pathPolicy.deny` 命中 → 40302 `deny_list`；MOVE/COPY/folder.move/folder.copy/trash.restore 源与目的双检 | rest |
| `X-CONFIRM-1` | AC-G4 | `permanent=true` 删除（file/folder）：缺 `confirm` → 40092；值不等（含大小写差异）→ 40093 且目标仍在；正确且大小写敏感 → 删除成功、审计 `confirmUsed:true`，不回显 submitted 值 | rest+mcp |
| `X-CONFIRM-2` | AC-O1D | `vault.delete`：默认 `allowVaultDelete=false` → 40303（带正确 confirm 也不删）；开启后缺 confirm → 40092、错 → 40093 且 vault 仍在、正确 → 删除并审计 | rest+mcp |
| `X-CONFIRM-3` | AC-O15D | `trash.purge`（`all=true` → confirm=vault id；`trashPath` → confirm=规范化 trashPath）：缺 → 40092、错 → 40093、正确清空；重复清空幂等 | rest+mcp |
| `X-AUDIT-1` | AC-G4 | 审计 JSONL：字段固定 `{ts,requestId,phase,op,cells,vault,target,confirmUsed,outcome,errorCode,durationMs,transport,auth}`；不含正文/请求响应体/header 原值/API key/confirm 提交值；门拒绝写 result 记录；写前 intent 失败 fail-closed 50305 | rest+mcp+fs-inspect |
| `X-AUDIT-2` | AC-G4 | `audit.read`：`GET /audit` 与 `audit_list` 过滤（op/vault/phase/outcome/requestId/from/to）、分页、JSON 与 JSONL 输出；`audit.read` 自身不写审计 | rest+mcp |
| `X-AUTH-1` | AC-G4 | 鉴权：无/错 Bearer → 40101；未鉴权 `GET /` 不泄露 vault 名与扩展摘要；timing-safe 比较；公共扩展路由默认 40305（`allowPublicRoutes=false`） | rest |
| `X-NEG-1` | AC-O14X | 负向：插件表面 `/api/exec`、`/api/proxy`、`{BASE}/exec`、`{BASE}/proxy` → 40400；MCP `tools/list` 无 exec/proxy 工具；源码评审 `lib/admin.js` 白名单无 exec/proxy 且无通用转发函数 | rest+mcp+static |
| `X-NEG-2` | AC-E8 | 负向：插件 API 表面无任意 JS eval / 模板表达式求值入口（catalog + `tools/list` + 源码评审） | static+mcp |
| `X-SECRET-1` | AC-G4 | secret scan：仓库文本 0 命中；运行时抽查日志/审计/错误体不含 API key | static+runtime |
| `X-IFMATCH-1` | AC-O3W | `ifMatch` 不匹配：REST 传输层 `409`/`40930` 且文件字节不变；MCP 同 `errorCode`；lib 层保持 412（上游测试未改） | rest+mcp |
| `X-OFFLINE-1` | AC-O12R | 桥离线：依赖桥的 op → 50301 `BRIDGE_OFFLINE`（非 500）；核心文件 op 仍可用；`capabilities.adapters[].available=false` + `unavailableReason` | rest+mcp |
| `X-G2-1` | AC-G2 | 核心代码与核心 skill 对测试 vault/目录/用户名 canary 0 命中；新增业务用法只新增 skill（`git diff` 为空） | static |
| `X-G3-1` | AC-G3 | source map 与 §8 矩阵逐格一致；抽查 3 个 ref 可解析；许可证与源仓库一致；每个「新建」格附 ≥2 检索证据 | static+gh-api |
| `X-G5-1` | AC-G5 | 上游 `tests/` 8 文件与上游 `a0e793f` 逐字节一致（未修改）且 `npm test` 退出码 0 | static+node-test |
| `X-DIST-1` | AC-G5 | companion `server-plugin/obsidian/dist/obsidian-local-rest-api.js` 与 `server-plugin/obsidian/src/companion.js` 拷贝结果逐字节一致（架构 D1；CI `scripts/ci/companion-dist.mjs`） | static |

## 6. 静态 / 契约检查

| 检查 ID | 检查项 | 关联 AC | 入口 |
|---|---|---|---|
| `S-MATRIX` | AC 1:1 矩阵完整性（PRD §8.2/§9/§10/§7.1 ↔ 矩阵文档 ↔ 报告） | AC-G6 | `tests/acceptance/matrix.test.mjs` |
| `S-CONTRACT` | 契约不变量：73/73 格覆盖、无 v2 格、op 唯一、§5 ⇄ §8 一致、上游 18 工具注解保留 | AC-G1, AC-G6 | `tests/acceptance/contract.test.mjs` |
| `S-IMPL-CONFORMANCE` | 实现 ↔ 契约一致性：实现 catalog 81 ops 与契约 §5/§8 逐 op 一致（cells、MCP、mutating、confirmGate、REST）；仅 fork 存在时运行 | AC-G1, AC-G6, AC-O13E | `tests/acceptance/impl-conformance.test.mjs` |
| `S-IMPL-NEGATIVE` | 实现负向面独立探针：进程内真实路由对 /api/exec、/api/proxy、/exec、/proxy 等 → 40400；capabilities 与 MCP tools/list 无 eval/exec/proxy | AC-O14X, AC-E8, AC-O13E | `tests/acceptance/impl/negative-surface.test.mjs` |
| `S-G1-admin-plane` | G1：插件核心与 skill 无直连管理面写调用；`lib/admin.js` 白名单无 exec/proxy 且无通用转发 | AC-G1, AC-G4, AC-O14X, AC-E8 | `tests/acceptance/static/scan-g1-admin-plane.mjs` |
| `S-G2-hardcoding` | G2：核心代码与核心 skill 无测试 vault/目录/用户名硬编码 | AC-G2 | `tests/acceptance/static/scan-g2-hardcoding.mjs` |
| `S-G3-source-map` | G3：`docs/research/source-map.md` 与 §8 矩阵逐格一致、ref 可解析、许可证一致、新建格 ≥2 检索证据 | AC-G3 | `tests/acceptance/static/check-g3-source-map.mjs` |
| `S-G4-secret-scan` | G4/G-C：仓库文本 secret scan 0 命中（未改动的上游文件按 sha256 跳过） | AC-G4 | `tests/acceptance/static/secret-scan.mjs` |
| `S-G5-upstream-tests` | G5：上游 8 测试文件未改动且全部通过；上游 LICENSE/署名原样保留 | AC-G5, AC-E7 | `tests/acceptance/static/check-g5-upstream-tests.mjs` |
| `S-E1-skill-constraints` | E1：skill 文本不含管理面 URL / 密钥 / 用户硬编码（契约 §9.1） | AC-E1, AC-G1 | `tests/acceptance/static/scan-g1-admin-plane.mjs` |
| `S-E5-MCP` | AC-E5：直连 `/api/ext/local-rest-api/mcp/` 的真实 MCP 会话（initialize → tools/list → tools/call，Bearer）；可选自挂 agent `mcp-config` 做真实 agent 调用并 `--mcp-config null` 清理（403 记为平台限制证据） | AC-E5 | `tests/acceptance/runtime/e5-mcp.mjs` |
| `S-ACCEPTANCE-RECORDS` | CI AC-G6 门禁：`docs/acceptance/v1-acceptance-report.md` 覆盖 74 格（73 v1 + O14-X）并被 `scripts/ci/acceptance-records.mjs` 接受 | AC-G6 | `tests/acceptance/report.test.mjs（调用 scripts/ci/acceptance-records.mjs）` |
| `S-REPORT-integrity` | 证据约束：报告 AC 集合与矩阵一致；pass/fail 行必须有证据与日期；blocked 行必须有阻塞项 | AC-G6 | `tests/acceptance/report.test.mjs` |
| `S-ENV-preflight` | 验收环境预检：真实 Ignis + 测试 vault + Multica MCP 是否就绪（只读，不打印密钥） | AC-G6, AC-E5 | `tests/acceptance/runtime/preflight.mjs` |

## 7. 运行方式

```bash
# 规格 ↔ 契约 ↔ 矩阵 一致性 + 静态检查（无需 Ignis）
node --test tests/acceptance/

# 静态检查汇总（JSON 输出，可入报告/CI）
node tests/acceptance/run-static.mjs --json

# 验收环境预检（只读，不打印密钥）
node tests/acceptance/runtime/preflight.mjs
```
