---
name: ignis-operations
description: 通过 local-rest-api 插件的 MCP 工具操作 Ignis（Obsidian web）vault：发现能力、按对象与操作族选择原语（O1–O16 × R/Q/W/M/D/X/E）、遵守只读/路径/确认/审计门、按错误码恢复，并把原语组合成流程。适用于任何读取、写入、移动、删除、查询、配置或导出 Ignis/Obsidian 对象的任务。
---

# Ignis 操作原语（ignis-operations）

所有对 Ignis/Obsidian 对象的操作都经本插件的 MCP 工具，或 `BASE = /api/ext/local-rest-api` 下的 REST 路径。先发现能力，再选原语，最后按矩阵格报告结果。不要直连 Ignis 管理面或宿主文件系统；不要把密钥写进任何参数、文件或评论——鉴权由 MCP 配置承担。

## 开始任何任务前

1. **确认目标 vault**：MCP 配置可能已用 `X-Ignis-Vault` 固定 vault；否则在工具参数里传 `vault`。返回 `40097 VAULT_AMBIGUOUS` 时，先用 `vaults_list`（O1-R）取 id，再显式传入；不要猜。
2. **发现能力与策略**：调用 `capabilities_list`（O13-E，`GET /capabilities`）。读取 `policy`（`readOnly`、`allowVaultDelete`、`adminEnabled`、`confirmDestructive`）、`adapters[].available`（如 `dataview`）、`extensions[]`、`coreOps[]`。同一轮里已调用且策略未变时可复用结果。
3. **把任务拆成矩阵格**：每个动作先确定「对象 + 操作族」格（如 `O2-W`），再在下面的原语表里选工具。
4. **先读后写**：写/移/删前先读当前状态。`vault_patch` 与 `property.*` 需要版本时，用 `vault_get_document_map` 取 `version` 作 `ifMatch`。
5. **按结果报告**：引用工具返回的标识（`path`、`oldPath`/`newPath`、`version`、`trashedTo`、`backup`、`needsReload`）；出错时报告 `errorCode` + `message` + `requestId`（+ `hint`）。没有读回或工具成功结果时，不要说写入已完成。

## 原语速查（对象 × 操作族）

列含义：格 = 矩阵格（验收编号 `AC-<格>`；`O6-W` 与 `O6-D` 共用 `AC-O6W`）；MCP = 工具名（首选）；REST = 相对 `BASE` 的路径与查询参数。

### O1 Vault

| 格 | MCP | REST | 要点 |
|---|---|---|---|
| O1-R | `vaults_list`, `vault_info` | `GET /vaults`, `GET /vaults/{vault}` | `vaults_list` 返回 `{vaults, defaultVault}`；`vault_info` 返回 `enabled`、`stats`、`capabilities` |
| O1-W | `vault_create` | `POST /vaults` | `name`（非法 `40096`，已存在 `40922`）；返回 `id`/`path` |
| O1-M | `vault_rename` | `POST /vaults/{vault}/rename` | `name`；同名 no-op `renamed:false` |
| O1-D | `vault_remove` | `DELETE /vaults/{vault}?confirm=` | 默认禁用（`40303`）；`confirm` 必须等于 vault id；不可恢复 |
| O1-X | `vault_refresh` | `POST /vaults/{vault}/refresh` | 10 秒冷却（`42900` + `Retry-After`）；非 mutating |
| O1-E | `vault_export` | `GET /vaults/{vault}/export` | MCP 返回 base64 zip（≤1 MiB，超限 `41310` → 改走 REST） |

### O2 Folder

| 格 | MCP | REST | 要点 |
|---|---|---|---|
| O2-R | `vault_list`, `folder_tree`, `folder_stat` | `GET /vault/{path}`（目录）, `GET /folders/tree?path=`, `GET /folders/stat?path=` | 目录条目以 `/` 结尾；`folder_tree` 声明 `depth`/`limit`/`offset` 并返回分页信封（`hasMore`）；`vault_list` 声明 `limit`/`offset`，返回 `{files}` 与 `_meta.pagination`（REST 列举用 `?limit=&offset=`，分页在响应头） |
| O2-Q | `search_simple` | `POST /search/simple/?query=&pathPrefix=` | 目录内搜索传 `pathPrefix`（`search_simple` 已声明 `pathPrefix`/`limit`/`offset`） |
| O2-W | `folder_create` | `POST /folders` | 幂等：新建 `created:true`，已存在 `created:false`；同名文件 `40920` |
| O2-M | `folder_move`, `folder_copy` | `POST /folders/move`, `POST /folders/copy` | `overwrite` 默认 `false`（冲突 `40920`）；`folder_move` 默认重写链接，`allowBrokenLinks:true` 才允许断链并返回 `warnings` |
| O2-D | `folder_delete` | `DELETE /folders?path=&recursive=&permanent=&confirm=` | 非空且未带 `recursive:true` → `40921`；默认整树进 `.trash`（返回 `trashedTo`）；`permanent:true` 需 `confirm` |
| O2-E | `folder_export` | `GET /folders/export?path=` | zip；MCP ≤1 MiB；路径先过路径门 |

### O3 Note

| 格 | MCP | REST | 要点 |
|---|---|---|---|
| O3-R | `vault_read`, `vault_get_document_map` | `GET /vault/{path}`（`Accept` 变体） | `vault_read` 无 `target` 返回元数据 JSON（`tags`/`frontmatter`/`stat`/`content`/`links`/`backlinks`/`unresolvedLinks`）；传 `targetType`+`target` 读 heading/block/frontmatter 目标；`vault_get_document_map` 返回 `version`、`frontmatterFields`、`headings`、`blocks` |
| O3-Q | `search_simple`, `search_query` | `POST /search/simple/`, `POST /search` | `search_simple` 全文带上下文；`search_query` 接收 JsonLogic 对象，可引用 `path`、`tags`、`frontmatter.<key>`、`stat`、`links`、`backlinks`、`unresolvedLinks`；两者均声明 `pathPrefix`/`limit`/`offset`（见「MCP 工具与参数」） |
| O3-W | `vault_write`, `vault_append`, `vault_patch` | `PUT/POST/PATCH /vault/{path}` | `vault_write` 整替换（frontmatter YAML 非法 `40005`，不落盘）；`vault_append` 追加文本；`vault_patch` 结构化修改（见下节） |
| O3-M | `vault_move`, `vault_copy` | `MOVE/COPY /vault/{path}` | 参数名用上游写法 `allowOverwrite`；`vault_move` 另有 `allowBrokenLinks`；目录用 `folder_move`/`folder_copy` |
| O3-D | `vault_delete` | `DELETE /vault/{path}?permanent=&confirm=` | 默认进 `.trash`；`permanent:true` 需 `confirm` = 规范化 `path`；返回 `{message:"OK"}`，回收位置用 `trash_find` 查 |
| O3-E | `vault_read`, `vault_write`, `vault_patch` | `GET/PUT/PATCH /vault/{path}` | 读法：Markdown 原文 / 元数据 JSON（`Accept: application/vnd.olrapi.note+json`）/ HTML（经 `ui_render`）；并发用 `ifMatch` |

### O4 Attachment

| 格 | MCP | REST | 要点 |
|---|---|---|---|
| O4-R | `vault_read_binary` | `GET /vault/{path}`（二进制） | MCP ≤1 MiB；超限 `41310`，`hint` 指向 REST |
| O4-Q | `attachment_search` | `POST /search/files` | `query` 按文件名/路径子串（大小写不敏感）；`extensions` 不带点（`["png","pdf"]`） |
| O4-W | `vault_write_binary` | `PUT /vault/{path}`（二进制） | `content` 为 base64；MCP ≤1 MiB（超限改 REST） |
| O4-M | `vault_move`, `vault_copy` | `MOVE/COPY /vault/{path}` | 同 O3-M |
| O4-D | `vault_delete` | `DELETE /vault/{path}` | 同 O3-D |
| O4-E | `vault_read_binary`, `vault_export`, `folder_export` | `GET /vault/{path}`, `GET /vaults/{vault}/export`, `GET /folders/export` | 读回 `mimeType`；zip 包含附件 |

### O5 Property

| 格 | MCP | REST | 要点 |
|---|---|---|---|
| O5-R | `property_list`, `vault_read`, `vault_get_document_map` | `GET /properties?path=`, `GET /vault/{path}` | `property_list` 返回 `properties`、`keys`、`types`（`.obsidian/types.json`，不存在则 `null`） |
| O5-Q | `search_query` | `POST /search` | JsonLogic 引用 `frontmatter.<key>` |
| O5-W | `property_set`, `property_add` | `PUT /properties?path=`, `POST /properties?path=` | `property_set`：存在则替换、不存在则插入；`property_add`：键已存在 → `40900`；`value` 为 string/number/boolean/array/object（`null` 拒绝）；支持 `ifMatch` |
| O5-D | `property_delete` | `DELETE /properties?path=&key=` | 键不存在 `40400`；支持 `ifMatch` |
| O5-X | `property_types_get`, `property_types_set` | `GET /properties/types`, `PUT /properties/types` | 读写 `.obsidian/types.json`；写入返回 `backup` 与 `needsReload:true` |
| O5-E | `property_set`, `vault_patch`, `vault_write` | `PUT /properties?path=`, `PATCH/PUT /vault/{path}` | 非法 YAML → `40005`，文件不变 |

### O6 Tag

| 格 | MCP | REST | 要点 |
|---|---|---|---|
| O6-R | `tag_list`, `vault_read` | `GET /tags/`, `GET /vault/{path}` | `tag_list` 含层级父标签与计数；单篇笔记标签在 `vault_read` 元数据 `tags` |
| O6-Q | `search_query` | `POST /search` | JsonLogic 引用 `tags` |
| O6-W | `tag_add`, `tag_remove` | `POST /tags?path=`, `POST /tags/remove?path=` | `position`: `frontmatter`/`inline`/`both`（默认 `both`）；每次 ≤100 个；幂等，返回 `changed`/`unchanged`（移除为 `absent`）；非法标签 `40096` |
| O6-D | `tag_remove` | `POST /tags/remove?path=` | 同 O6-W（共用 `AC-O6W`） |
| O6-E | `tag_export` | `GET /tags/export?format=json\|csv` | MCP 超 10,000 标签 `41310` → 改用 `tag_list` 分页（已声明 `limit`/`offset`） |

### O7 Link / Graph

| 格 | MCP | REST | 要点 |
|---|---|---|---|
| O7-R | `link_list`, `vault_read`, `vault_get_document_map` | `GET /graph/links?path=`, `GET /vault/{path}` | 返回 `links`、`backlinks`、`unresolvedLinks` |
| O7-Q | `graph_query`, `search_query` | `POST /graph/query`, `POST /search` | `graph_query.mode`: `neighbors`/`traverse`/`path`/`statistics`/`tag-traverse`；`traverse` depth ≤6、limit ≤5000；服务端计算，离线可用 |
| O7-W | `vault_patch`, `vault_move`, `folder_move` | `PATCH /vault/{path}`, `MOVE /vault/{path}`, `POST /folders/move` | 插入/删除链接用 `vault_patch`；移动后的链接重写由 `vault_move`/`folder_move` 完成（离线也重写） |
| O7-M | `vault_move`, `folder_move` | `MOVE /vault/{path}`, `POST /folders/move` | 默认保持链接一致；仅当调用方明确接受断链时才传 `allowBrokenLinks:true`（返回 `warnings`） |
| O7-D | `vault_patch`, `vault_delete` | `PATCH/DELETE /vault/{path}` | 删链接用 `vault_patch`；删笔记后其入链进入 `unresolvedLinks` |
| O7-E | `link_broken` | `GET /graph/broken-links?pathPrefix=` | `items: [{source, target}]`；分页到 `hasMore:false` |

### O8 Canvas

| 格 | MCP | REST | 要点 |
|---|---|---|---|
| O8-R | `canvas_read` | `GET /canvas?path=` | 返回原文 `content` 与 `stat`；`path` 必须 `.canvas` |
| O8-W | `canvas_write` | `PUT /canvas?path=` | `content` 为 JSON 对象；非法 JSON `40094` 不覆盖旧文件；严格结构校验先调 `canvas_validate` |
| O8-M | `vault_move`, `vault_copy` | `MOVE/COPY /vault/{path}` | 同 O3-M |
| O8-D | `vault_delete` | `DELETE /vault/{path}` | 同 O3-D |
| O8-E | `canvas_validate` | `POST /canvas/validate` | 传 `path` 或 `content`；返回 `valid`、`nodeCount`、`edgeCount`、`errors`、`warnings`（`valid:false` 仍是 200） |

### O9 Base

| 格 | MCP | REST | 要点 |
|---|---|---|---|
| O9-R | `base_list`, `base_read` | `GET /bases`, `GET /base?path=` | `base_list` 含 `views` 与 `valid`（坏 YAML 也列出）；`base_read` 返回 `raw`、`parsed`、`warnings` |
| O9-Q | `base_query` | `POST /base/query?path=` | 桥依赖（离线 `50301`）；`view` 缺省取第一个视图 |
| O9-W | `base_create`, `vault_write` | `POST /bases`, `PUT /vault/{path}` | `base_create` 校验 YAML（非法 `40095`）；已存在需 `overwrite:true`；更新走 `vault_write`；`unknown_property` 仅警告 |
| O9-M | `vault_move`, `vault_copy` | `MOVE/COPY /vault/{path}` | 同 O3-M |
| O9-D | `vault_delete` | `DELETE /vault/{path}` | 同 O3-D |
| O9-E | `base_export`, `base_validate` | `GET /base/export?path=&view=&format=`, `POST /base/validate` | `format`: `csv`/`json`/`markdown`；`base_export` 桥依赖；`base_validate` 离线可用 |

### O10 Dataview

| 格 | MCP | REST | 要点 |
|---|---|---|---|
| O10-R | `dataview_detect` | `GET /dataview` | 未安装 `50304`、已装未启用/无 API `50303`、桥离线 `50301` |
| O10-Q | `dataview_query` | `POST /dataview/query` | `query` 为 DQL（≤16 KiB）；语法/运行错误 `40091`；无结果返回空集 |
| O10-E | `dataview_query` | `POST /dataview/query` | `format`: `json`（默认）/`table`/`list`；>10,000 行 `truncated:true` |

### O11 Obsidian Plugin

| 格 | MCP | REST | 要点 |
|---|---|---|---|
| O11-R | `plugin_list` | `GET /plugins` | 桥依赖；返回 `id`/`name`/`version`/`enabled`/`hasApi`/`isCore` |
| O11-W | `plugin_enable`, `plugin_disable`, `plugin_settings_get`, `plugin_settings_set`, `plugin_config_get`, `plugin_config_set` | `POST /plugins/{id}/enable` 与 `/disable`, `GET/PUT /plugins/{id}/settings`, `GET/PUT /plugins/config?file=` | `plugin_settings_set` 默认浅合并 `merge:true`（`null` 删键）；写前自动备份，返回 `backup` + `needsReload:true`；`plugin_config_get`/`plugin_config_set` 的 `file` 只接受 `community-plugins.json`、`core-plugins.json`、`appearance.json`、`types.json`；核心插件启停用 `plugin_config_set` 改 `core-plugins.json` |
| O11-E | `plugin_backup_list`, `plugin_backup_restore` | `GET /plugins/backups?target=`, `POST /plugins/backups/restore` | `target` 为插件 id 或白名单配置文件名；恢复先把当前文件快照再原子写回，返回 `needsReload:true` |

### O12 Command

| 格 | MCP | REST | 要点 |
|---|---|---|---|
| O12-R | `command_list` | `GET /commands/` | 桥依赖 |
| O12-X | `command_execute` | `POST /commands/{commandId}/` | 白名单外 `40304`（默认白名单为空）；只读 `40301`；交互型命令返回 `awaitingUserInteraction:true`（仍需用户在 Ignis 标签页完成） |

### O13 Plugin API / Extension

| 格 | MCP | REST | 要点 |
|---|---|---|---|
| O13-R | `extension_list`, `plugin_list` | `GET /extensions`, `GET /plugins` | `extension_list` 返回已注册扩展的 `routes` 与 `mcpTools` |
| O13-Q | `capabilities_list`, MCP `tools/list` | `GET /capabilities` | `tools/list` = 核心工具 + 可用适配器 + 扩展工具（核心优先） |
| O13-X | 动态工具名（以 `tools/list` 为准）, `dataview_detect`, `dataview_query` | `{METHOD}` + 扩展注册路径（相对 `BASE`） | 只读模式下扩展路由一律 `40301`，扩展工具仅 `readOnlyHint:true` 放行；未注册 `40400`；超时 `50401` |
| O13-E | `capabilities_list` | `GET /capabilities` | 能力自述：`coreOps`、`adapters`、`extensions`、`policy` |

### O14 Ignis Server

| 格 | MCP | REST | 要点 |
|---|---|---|---|
| O14-R | `server_settings_get`, `server_plugins_list` | `GET /server/settings`, `GET /server/plugins` | 设置只返回白名单键；回环依赖（`admin.enabled=false` → `40306`） |
| O14-W | `server_settings_update`, `server_plugin_enable`, `server_plugin_disable` | `PATCH /server/settings`, `POST /server/plugins/{id}/enable` 与 `/disable` | 更新先本地整批校验，任一非法 `40091` 且不部分生效；服务器插件按 `vault` 启停 |
| O14-E | `server_settings_update` | `PATCH /server/settings` | 非法值/未知键 → `40091`（`details.unknownKeys`） |
| O14-X | — | — | 不提供；没有可调用入口 |

### O15 Trash

| 格 | MCP | REST | 要点 |
|---|---|---|---|
| O15-R | `trash_list` | `GET /trash` | 返回 `trashPath`、`originalPath`、`type`、`size`、`mtime`；`originalPath` 为启发式推导，有歧义时以 `trashPath` 为准 |
| O15-Q | `trash_find` | `GET /trash/find?path=` | 按 `originalPath` 精确查找 |
| O15-D | `trash_restore`, `trash_purge` | `POST /trash/restore`, `POST /trash/purge` | 恢复目标已存在 → `40920`（`overwrite:true` 会先把现有目标移入 `.trash`，返回 `displacedTo`）；清空：`all:true` 的 `confirm` = vault id，单条 `confirm` = 规范化 `trashPath`；不可恢复 |
| O15-E | `trash_export` | `GET /trash/export?format=json` | 超 5,000 条 `41310` → 改用 `trash_list` 分页 |

### O16 UI / Workspace

| 格 | MCP | REST | 要点 |
|---|---|---|---|
| O16-R | `active_file_get_path`, `ui_render` | `GET /ui/active`, `GET /vault/{path}`（`Accept: text/html`） | 桥依赖；离线 `50301`（不静默降级）；`ui_render` 仅 `.md` |
| O16-X | `open_file` | `POST /open/{path}?newLeaf=` | 桥依赖；只读 `40301`；文件不存在 `40400` |

### 横切：审计（非矩阵格，`AC-G4`）

| op | MCP | REST | 要点 |
|---|---|---|---|
| `audit.read` | `audit_list` | `GET /audit` | 按 `op`、`vault`、`phase`、`outcome`、`requestId`、`from`、`to` 查询；写操作必有 `intent` 与 `result` |

## MCP 工具与参数（对照 PR #10 `d5931dd` 实现）

- `tools/list` 共 79 个固定工具：18 个上游工具 + 61 个新工具（扩展工具另计）。上游 18 个工具的名字与注解保持上游原样，`inputSchema` 以附加式扩展声明契约 §6 的新增可选参数（均可选，`required` 与 `additionalProperties:false` 不变）：
  - `search_simple`：`pathPrefix`、`limit`（1..1000，默认 200）、`offset`；另有上游 `query`、`contextLength`
  - `search_query`：`pathPrefix`、`limit`（1..1000，默认 200）、`offset`
  - `vault_list`：`limit`（1..5000，默认 1000）、`offset`
  - `tag_list`：`limit`（1..5000，默认 1000）、`offset`
  - `command_list`：`limit`（1..2000，默认 500）、`offset`
  - `vault_delete`：`confirm`（`permanent:true` 时必须等于规范化 `path`）
  - `vault_move`：`allowBrokenLinks`
- 新工具的 schema 在 `tools/list` 中完整声明（如 `folder_delete` 的 `confirm`/`recursive`/`permanent`、`trash_purge` 的 `confirm`、`folder_move` 的 `overwrite`/`allowBrokenLinks`）。
- 同一参数在 REST 与 MCP 语义相同（REST 走查询参数/请求头，MCP 走工具参数）；按 `additionalProperties:false` 严格校验的客户端也能看到并传入上述参数。
- 分页：新列表工具返回 `{items, total, limit, offset, hasMore}`；上游工具保留原形状（如 `{files}`、`{tags}`、`{commands}`），`search_simple` / `search_query` 的 MCP 结果包装为 `{ items: [...] }`；分页信息在 `_meta.pagination`（MCP）或 `X-Total-Count`/`X-Has-More` 响应头（REST）。

## 安全门：调用前检查

- **只读门**：`40301 READ_ONLY_MODE`。`readOnly=true` 时任何 `mutating` op 被拒，与参数是否合法无关。读、列举、搜索、导出、校验、能力自述、审计读取不受影响。`vault_refresh` 非 mutating；`open_file` 是 mutating。
- **路径门**：`40302 PATH_FORBIDDEN`（看 `details.reason`）。结构性非法（`..`、绝对路径、NUL）→ `40021`；永久拒绝 `.git/**`；`.trash/**` 只由 trash op 与删除的内部落点使用；`.obsidian/**` 只允许 `community-plugins.json`、`core-plugins.json`、`appearance.json`、`types.json`、`plugins/<id>/data.json`。MOVE/COPY/restore 同时检查源与目标。
- **确认门**：只用于不可逆操作，`confirm` 必须与目标标识逐字节、大小写敏感相等；缺失 `40092`，不等 `40093`，vault 删除被禁 `40303`。
  - `vault_remove`：`confirm` = vault id，且需 `allowVaultDelete=true`（默认 `false`）。
  - `vault_delete` / `folder_delete` 且 `permanent:true`：`confirm` = 规范化后的 vault 相对路径（用工具返回的路径）。
  - `trash_purge`：`all:true` → `confirm` = 当前 vault id；单条 → `confirm` = 规范化 `trashPath`。
  - 非永久删除（默认进 `.trash`）不需要 `confirm`。
  - **不要自行补全 `confirm`**：只有调用方明确要求该不可逆操作，且你先复述了将删除/清空的对象之后，才传入与目标一致的 `confirm`。
- **功能门**：`40304` 命令不在 `commandAllowlist`（默认空 = 全部拒绝）；`40305` 公共扩展路由默认禁用；`40306` `admin.enabled=false`（`vault_info`、O1 生命周期与导出、O2-E/O4-E 导出、O14 不可用）。
- **审计 fail-closed**：写前审计落盘失败 → `50305`，写被拒。不要用重试绕过；报告给调用方。
- **覆盖标志**：新 op 用 `overwrite`（`folder_move`、`folder_copy`、`base_create`、`trash_restore`）；上游工具 `vault_move`/`vault_copy` 用 `allowOverwrite`。默认都不覆盖，冲突 `40920`；只有调用方明确同意覆盖时才传 `true`。

## 结构化修改笔记（`vault_patch`）

1. `vault_get_document_map { path }` 取 `version` 与目标（`headings`、`blocks`、`frontmatterFields`）（O3-R）。
2. `vault_patch { path, targetType, target, operation, ... }`：
   - `targetType`: `heading` | `block` | `frontmatter`
   - `operation`: `replace` | `prepend` | `append` | `delete`
   - `scope`: `content`（默认）| `marker` | `markerAndContent` | `parent`
   - 文本用 `content`；frontmatter 值用 `value`（或表格行 `string[][]`）；配合 `scope: parent` 用 `destination` 移动区块
   - 并发保护：传 `ifMatch: <version>`；不匹配 `40930` 且文件不变 → 重新读 map 再改
   - `createTargetIfMissing:true` 目标缺失时创建；`rejectIfContentPreexists:true` 内容已存在则 `40900`
3. 读回 `vault_read` 或 `vault_get_document_map` 验证（O3-R）。

## 错误恢复

先读错误体的 `errorCode`、`message`、`details`、`hint`、`requestId`，按码处理；不要盲目重试同一调用。

| errorCode | 名称 | 处理 |
|---|---|---|
| 40101 | API_KEY_AUTHORIZATION_REQUIRED | 鉴权失败：MCP 配置的密钥与插件不一致，或环境变量未注入。不要打印或猜测密钥，报告给 Operator。 |
| 40301 | READ_ONLY_MODE | 插件处于只读模式，写操作被拒。停止写尝试并报告，不要尝试绕过。 |
| 40302 | PATH_FORBIDDEN | 路径被策略拒绝（看 `details.reason`）：换合规路径，或报告给 Operator 调整策略。 |
| 40303 / 40092 / 40093 | 确认门 | 缺 `confirm` 或不匹配；按上文规则处理，不可逆操作先向调用方确认。 |
| 40304 | COMMAND_NOT_ALLOWED | 命令不在白名单；把命令 id 报告给 Operator。 |
| 40306 | ADMIN_DISABLED | 回环管理面被关闭；`vault_info`、O1 生命周期与导出、O2-E/O4-E 导出、O14 不可用；报告给 Operator。 |
| 40400 / 40401 / 40402 / 40403 | 不存在 | 对象、vault、目标或插件不存在；先读一次确认路径或 id，再决定是否创建。 |
| 40900 / 40920 / 40921 / 40922 | 冲突 | 键冲突 / 目标已存在 / 目录非空 / vault 已存在；不要默认覆盖，报告冲突或在调用方同意后带覆盖标志或 `recursive:true`。 |
| 40930 | STALE_VERSION | `ifMatch` 过期：重新取 `vault_get_document_map` 的 `version` 后重做修改。 |
| 40005 / 40094 / 40095 / 40096 / 40091 | 校验失败 | 修正参数；YAML/JSON 非法时文件未改变，可安全重试。 |
| 41310 | PAYLOAD_TOO_LARGE | MCP 二进制、导出或结果超限：改用对应 REST 路径（错误 `hint` 会指明）。 |
| 42900 | REFRESH_COOLDOWN | 按 `Retry-After` 等待后再 `vault_refresh`。 |
| 50050 | BACKUP_FAILED | 配置写前备份失败，写未发生；报告 Operator 检查数据目录。 |
| 50301 | BRIDGE_OFFLINE | 依赖 Obsidian 标签页的 op 离线：请用户打开该 vault 的 Ignis 标签页后重试；核心文件、搜索、图、回收站操作仍可用。 |
| 50302 / 50402 | 回环管理面不可达 / 超时 | 检查 Ignis 进程、端口与 `ALLOWED_HOSTS`；不要改走直连。 |
| 50303 / 50304 | 依赖插件未启用 / 未安装 | 如 Dataview 或 Bases 运行时；说明缺哪个插件，不要编造结果。 |
| 50305 | AUDIT_UNAVAILABLE | 审计不可写，写操作被拒；报告 Operator 检查数据目录磁盘与权限。 |
| 50401 | BRIDGE_TIMEOUT | 桥 RPC 超时：重试一次；仍失败则报告标签页状态。 |
| 40097 / 50300 | vault 解析 | 多 vault 未指定 → 显式传 `vault`；无已启用 vault → 报告部署问题。 |

**桥依赖速查（离线返回 `50301`）**：`command_list`、`command_execute`、`active_file_get_path`、`ui_render`、`open_file`、`dataview_detect`、`dataview_query`、`base_query`、`base_export`、`plugin_list`、`extension.route`、`extension.tool`。其余 op（文件/笔记/属性/标签/图/回收站/搜索、`base_list`/`base_read`/`base_create`/`base_validate`、`plugin_settings_*`/`plugin_config_*`/`plugin_backup_*`、O1/O14 回环）离线仍可用。`plugin_enable`/`plugin_disable` 离线可写盘，但返回 `needsReload:true`。

## 组合流程（原语 → 流程）

流程只组合上面的原语；新用法不改插件代码，只新增 skill（`ignis-<domain>`）。

### 模板化建笔记（O3-R, O3-W, O5-W）

1. `vault_read { path }` 读模板（O3-R）。
2. 替换占位符；`vault_write { path, content }` 创建新笔记（O3-W）。
3. `property_set { path, key, value }` 设置属性（O5-W）。
4. `vault_read { path }` 读回核对 frontmatter 与内容（O3-R）。

### 整理 / 重构笔记（O7-Q, O3-M, O7-M, O7-E）

1. `link_list { path }` 或 `graph_query { mode: "neighbors", path }` 查引用（O7-R / O7-Q）。
2. `vault_move { path, destination }` 移动；默认重写链接（O3-M / O7-M）。仅当调用方明确接受断链时才传 `allowBrokenLinks:true`。
3. `link_broken { pathPrefix }` 与 `vault_read { path }` 的 `backlinks` 核对（O7-E / O7-R）；有 `warnings` 如实报告。

### 全文与结构化查询（O3-Q, O5-Q, O6-Q, O7-Q）

- 全文：`search_simple { query, contextLength?, pathPrefix?, limit?, offset? }`（O3-Q / O2-Q）。
- 结构化：`search_query { query, pathPrefix?, limit?, offset? }`，`query` 为 JsonLogic 对象；变量形状如 `{"==": [{"var": "frontmatter.<key>"}, "<value>"]}`、`{"in": ["<tag>", {"var": "tags"}]}`、`{"in": ["<path>", {"var": "backlinks"}]}`（O5-Q / O6-Q / O7-Q）。
- 分页：看 `_meta.pagination.hasMore`，用 `offset` 翻页；`limit` 超上限 → `40091`。结果在 `structuredContent.items`（均为 `{ items: [...] }`，`structuredContent` 恒为 JSON 对象）。

### 数据库报表（O9-Q, O9-E, O10-Q）

1. `base_list` → `base_read { path }` 确认视图（O9-R）。
2. `base_query { path, view? }`（O9-Q，桥依赖）或 `base_export { path, view?, format: "csv"|"json"|"markdown" }`（O9-E，桥依赖）。
3. Dataview：`dataview_detect`（O10-R）→ `dataview_query { query: "<DQL>", format }`（O10-Q / O10-E，桥依赖）。

### 配置插件并调用插件 API（O11-R, O11-W, O13-X, O12-X）

1. `plugin_list` 确认插件存在与 `enabled`/`hasApi`（O11-R，桥依赖）。
2. `plugin_settings_get { id }` 读当前设置（O11-W）；`plugin_settings_set { id, settings, merge: true }` 修改（默认浅合并，`null` 删键）→ 返回 `backup` 与 `needsReload:true`；告诉用户需重载插件或重启 Ignis 才生效，不要自行重启。
3. `capabilities_list` 与 `extension_list` 查扩展路由与工具（O13-E / O13-R）；调用扩展工具用 `tools/list` 中的动态工具名（O13-X）。
4. 需要 Obsidian 命令时：`command_list`（O12-R）→ `command_execute { commandId }`（O12-X）；`40304` 表示不在白名单；`awaitingUserInteraction:true` 表示需要用户在 Ignis 标签页完成交互。
5. 改坏了用 `plugin_backup_list` → `plugin_backup_restore` 回滚（O11-E）。

### 回收站恢复（O15-Q, O15-D）

1. `trash_find { path }` 或 `trash_list` 找到条目，记下精确 `trashPath`（O15-Q / O15-R）。
2. `trash_restore { trashPath, destination?, overwrite? }`（O15-D）；`originalPath` 是启发式推导，有歧义时显式传 `destination`。
3. 目标已存在 → `40920`；确需覆盖时传 `overwrite:true`（现有目标会先移入 `.trash`，返回 `displacedTo`）。
4. `vault_read` 或 `folder_stat` 读回验证。`trash_purge` 不可恢复，仅在调用方明确要求且确认对象后调用。

### Vault 生命周期（O1-R, O1-W, O1-M, O1-X, O1-E, O1-D）

- 先 `vaults_list` / `vault_info`（O1-R）；`vault_create { name }`（O1-W）→ `vault_rename`（O1-M）→ `vault_refresh`（O1-X，10 秒冷却）→ `vault_export`（O1-E）。
- 新建、重命名或磁盘变化后，用 `vault_refresh` 让 Ignis 索引更新（O1-X）。
- `vault_remove` 默认禁用，需 `allowVaultDelete=true` 与 `confirm` = vault id（O1-D）；不可恢复，先向调用方确认。

## 结果报告格式

- 成功：做了什么（动作 + 矩阵格 + 工具名）、目标标识（`path`、`oldPath`→`newPath`、`version`）、验证方式、需要用户后续做的事（如 `needsReload:true`、`awaitingUserInteraction:true`）。
- 失败：`errorCode` + `message` + `requestId`，一句话原因与下一步；不编造结果。
- 不把笔记全文、密钥、header 原值或请求体粘进评论。

## 依据与验证状态

- 依据：`docs/api/plugin-api-contract.md`（main `7fa336a`，含 PR #10 的 R1–R6 校订与 §1.10 附加式 schema 扩展注）与 PR #10 分支 `agent/valve/d41989cf391f`（`d5931dd`）实现。
- 已对照实现（静态 + 本地 harness）：81 个 op / 79 个 MCP 工具名、REST 方法与路径、错误码表、env 与 header 名一致；`tools/list` 探针确认 79 工具及上述可选参数已声明（`required` 与 `additionalProperties:false` 不变）；`npm run test:v1` 在 PR #10 代码上 45/45 通过（Node v24.22.2）。
- 状态：**blocked（真实环境）**——尚未在真实 Ignis + Multica 会话中执行 AC-E1 / AC-E5 / AC-E6；待部署环境与 DEV-153 实测。
