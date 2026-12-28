# 插件 API 契约：REST 与 MCP 工具面（覆盖矩阵 v1）

Status: Draft — 待评审（DEV-151；契约评审通过前不进入 DEV-152 实现）
Owner: @valve · Date: 2026-12-27
上游固定 ref：R1 `Sxin0v0/obsidian-ignis-rest-api` @ `a0e793f`（v1.0.0，MIT）· R2 `Nystik-gh/ignis` @ `10ad585`（AGPL-3.0，只消费 HTTP / server-plugin 接口）
输入：`docs/product/0001-ignis-agent-squad.md`（PR #1，§8.2 覆盖矩阵、§9 扩展入口、§13 默认假设）· `docs/architecture/0001-ignis-agent-squad-v1.md`（PR #2，§4 D2/D3/D9、§6 实现路径）· DEV-149 §9 八项决策（Operator 已拍板）

本文是字段级契约：每个 v1 矩阵格有明确的 op id、REST 入口、MCP 工具、参数 schema、返回、分页/上限与错误码；横切门（鉴权、只读、路径、确认、审计、ifMatch、离线行为）一次定义、全部 op 继承；负向面明文排除（§11）。

---

## 1. 约定

### 1.1 传输与命名空间

| 项 | 值 |
|---|---|
| REST base | `{IGNIS_ORIGIN}/api/ext/local-rest-api`（下称 `BASE`；下文路径均相对 `BASE`） |
| MCP endpoint | `POST {BASE}/mcp/`（JSON-RPC 2.0 over Streamable HTTP；`GET` 为 SSE 流，`DELETE` 关闭会话） |
| REST 路径风格 | 复数名词资源（`/vaults`、`/folders`、`/properties`、`/tags`、`/bases`、`/plugins`、`/trash`、`/server`）；真正的动作使用子路径（`/vaults/{vault}/refresh`、`/folders/move`、`/trash/restore`）；HTTP 方法语义：`GET` 读、`PUT` 整替换/设置、`POST` 创建/动作、`PATCH` 局部改、`DELETE` 删 |
| 已有上游路由 | `/vault/{path}`、`/active` 与 `/active/{target}`、`/tags/`、`/commands/`、`/commands/{commandId}/`、`/search/simple/`、`/search/`、`/open/{path}`、`/vaults`、`/mcp/`、`/openapi.yaml`、`/` 原样保留（语义见各对象节；`/active/*` 全方法映射见 §6.3.1） |
| 路径参数 | 新对象端点用 query 参数 `?path=<vault 相对路径>` 寻址（避免路径段编码歧义）；上游 `/vault/{path}` 保持路径段形式 |
| 保留顶层前缀 | `vaults` `vault` `folders` `properties` `tags` `graph` `canvas` `base` `bases` `dataview` `plugins` `commands` `search` `trash` `server` `extensions` `capabilities` `audit` `ui` `open` `active` `mcp`。内置 catalog 路由先于 ExtensionBridge 动态路由匹配；扩展不得注册这些前缀（E3，§9.3） |
| MCP 工具命名 | 上游 18 个工具名原样保留（`vault_list` … `open_file`）；新工具 `<object>_<verb>` 蛇形，如 `folder_create`、`tag_add`、`trash_restore`、`base_query`、`plugin_list` |
| 工具注解 | 两个声明位分离：① `mutating` 驱动只读门与 `readOnlyHint = !mutating`；② `confirmGate` 驱动确认门（§3.3），与 MCP `destructiveHint` **无关**。上游 18 个工具的注解**原样保留**（§1.10，含 `vault_write`/`vault_patch`/`vault_move`/`vault_copy`/`command_execute` 的 `destructiveHint:true` 与 `open_file` 的 `idempotentHint:false`）；新工具的 `destructiveHint` 声明位为 `mcpDestructiveHint`（默认 `= mutating`，覆盖写/移动/删除/执行保留 G-B 风险信号），新工具的 `idempotentHint` 按 §5 总表的 `Idem` 列派生（上游 18 工具以 §1.10 为准，如 `open_file` 的 `idempotentHint:false`），`openWorldHint = false` |
| JSON 字段 | **camelCase**（对齐上游 JSON 与架构 D9：`errorCode`、`targetType`、`defaultVault`、`coreOps`、`sourcePlugin`、`requestId`）；时间戳为 Unix 毫秒（沿用上游 `stat.ctime/mtime`）或 RFC 3339（审计/备份 `ts`/`createdAt`，均 UTC `Z`）；引擎版本沿用上游 `documentMap.version`（6 位十六进制字符串）。MCP 工具名、错误码常量、配置文件键保持各自既有命名风格（snake_case / UPPER_SNAKE / camelCase） |
| 覆盖标志命名 | 新 op 一律 `overwrite`（对齐 AC-O2M 与 `base.create`/`trash.restore`）；上游兼容工具沿用上游参数名 `allowOverwrite`（`vault_move`/`vault_copy`）与 `Allow-Overwrite` 头（对应 AC-O3M）；`move` 的断链开关为新参数 `allowBrokenLinks`（REST 头 `Allow-Broken-Links`） |

### 1.2 鉴权

- 除 `GET /`、`GET /openapi.yaml`、`GET /obsidian-local-rest-api.crt`（410）外，全部 REST 路由与 `/mcp/` 都要求 `Authorization: Bearer <apiKey>`（头名可由 `authorizationHeaderName` 配置）。比较使用 `crypto.timingSafeEqual`（架构 D3-1）。
- 失败 → HTTP 401，`errorCode: 40101`。`GET /` 未鉴权时只返回 `{status,service,versions,authenticated:false,authRequired:true,basePath,tls}`，**不泄露** vault 名或扩展摘要（沿用上游 `status-privacy.test.js`）；已鉴权时追加 `enabledVaults` 与 `apiExtensions`。
- API key 来源：`IGNIS_LOCAL_REST_API_KEY` 优先，其次 `ctx.dataDir/config.json`（0600，由插件生成）。密钥只进内存，永不进日志、审计、错误体、响应体。
- **公共扩展路由**：`allowPublicRoutes=false`（默认）时，`addPublicRoute()` 注册的路由返回 `40305 PUBLIC_ROUTE_DISABLED`；只有显式置 `true` 才沿用上游「鉴权前分发」语义。这是 G4 的默认集（DEV-149 决策 7）。
- 无多用户/RBAC：审计身份记 `auth: "bearer"`（v1 单用户，PRD §3）。

### 1.3 Vault 解析

解析顺序（唯一可信来源 `ctx.getEnabledVaults()`）：

1. MCP 参数 `vault`；2. REST 头 `X-Ignis-Vault`；3. `?vault=`；4. `config.defaultVault`；5. 唯一已启用 vault。

| 情形 | 结果 |
|---|---|
| 指定了 vault，但不在已启用列表 | `404` `40401 VAULT_NOT_FOUND` |
| 未指定且启用了多个 vault | `400` `40097 VAULT_AMBIGUOUS`（`hint` 指明用 `X-Ignis-Vault` / `vault` 参数） |
| 没有任何已启用 vault | `503` `50300 NO_VAULT_ENABLED`（Ignis 侧通常不会加载插件，防御性分支） |
| 路径参数 `/vaults/{vault}`（`vault.info/rename/delete/refresh/export`） | 先按 `isValidVaultName` 校验语法（非法 → `40096 INVALID_NAME`），再按上表解析 |

`isValidVaultName` 与 R2 一致：非空、≤255 字符、不含 `/ \ : * ? " < > |`、不以 `.` 开头、不是 Windows 保留名（`CON`、`PRN`、`AUX`、`NUL`、`COM1-9`、`LPT1-9`）。

### 1.4 错误模型

上游 `ApiError` 双传输映射（架构 D9），**保持上游兼容**，仅做加字段扩展（不与 RFC 9457 冲突，但不引入 `application/problem+json`——上游客户端已按 `{message, errorCode}` 消费）：

- REST 错误体：`{ "message": string, "errorCode": integer, "details"?: object, "hint"?: string, "requestId": string }`，状态码由 `errorCode` 百位段一致给出。`Content-Type: application/json`（`requestId` 为新增顶层字段，上游客户端可忽略）。
- MCP 工具错误：`tools/call` 返回 `result: { isError: true, content: [{ type: "text", text: "<JSON>" }], structuredContent: <同一 JSON 对象>, _meta: { requestId } }`，其中 JSON 为 `{errorCode, message, details?, hint?, requestId}`。
- MCP 协议层错误沿用 JSON-RPC 标准码：`-32700` 解析错误、`-32600` 无效请求、`-32601` 方法不存在、`-32603` 内部错误。
- `errorCode` 规则：`HTTP 状态码 × 100 + 两位序号`。上游已用码**不改**；新码按域分块（§4 全表）。
- `details` 只放结构化诊断（字段名、路径、原因码），**永不**回显请求体、文件内容、header 原值或 API key。`hint` 是给 agent 的可执行下一步（例：二进制 >1 MiB 走 REST；桥离线请打开 Ignis 标签页）。
- 错误必须带 `requestId`：REST 同时在响应头 `X-Request-Id` 与错误体顶层 `requestId`；MCP 在 `_meta.requestId` 与错误 JSON 顶层 `requestId`。

### 1.5 成功体

- 读：返回资源对象（见各 op）。
- 新写 op：`{ "ok": true, ... }` + 资源标识；创建类返回 `201` + `Location`（幂等命中已有资源返回 `200` + `created: false`）。
- 上游写路由保留其原状态码（`PUT/POST /vault/{path}`、`MOVE/COPY/DELETE /vault/{path}`、`POST /open/{path}` 为 `204`；`PATCH /vault/{path}` 为 `200 text/markdown`）。需要附带新信息（告警、`needsReload`）时用响应头（§1.6），不改上游状态码。
- 多结果写/删除操作返回明确的集合字段：`trash.purge` 返回 `purged[]`；`graph.query` 返回图结构对象（§6.7）；其余返回单一资源或 `{ok:true, ...}`。

### 1.6 响应头（新增，均为附加）

| 头 | 何时 | 值 |
|---|---|---|
| `X-Request-Id` | 所有响应 | 入站 `X-Request-Id`（校验 `^[A-Za-z0-9_-]{8,64}$`）或生成的 UUIDv4 |
| `X-Total-Count` / `X-Limit` / `X-Offset` / `X-Has-More` | 保留上游形状的分页端点（§1.7） | 数字 / `true` 或 `false` |
| `X-Link-Warnings` | `MOVE` 在 `Allow-Broken-Links: true` 且存在断链时 | URL 编码的 JSON 数组（与 MCP `warnings` 同构） |
| `X-Links-Rewritten` | 离线 `MOVE` 完成链接重写时 | 重写链接数 |
| `X-Needs-Reload` | 经通用 `PUT /vault/{path}`（或经 `file.move`/`file.copy` 落入白名单的覆盖写）写 `.obsidian` 白名单配置时 | `true` |
| `X-Awaiting-User-Interaction` | `POST /commands/{commandId}/`（204 响应） | `true` 或 `false`（MCP `command_execute` 另在结果体返回 `awaitingUserInteraction`） |

**CORS**（扩展上游 `routes.js:56` 的允许头列表）：`Access-Control-Allow-Headers` 追加 `Allow-Broken-Links`、`X-Request-Id`、`If-Match`（上游已有）；`Access-Control-Expose-Headers` 覆盖上表全部新增响应头（上游已为 `*`）。REST 写 `OPTIONS` 预检不要求鉴权（上游行为 `204`）。

### 1.7 分页与上限

- **新列表 op**：`limit`（默认 100，最大 500，除非该 op 另有约定）+ `offset`（默认 0）；响应体 `{ items, total, limit, offset, hasMore }`，按稳定排序键升序（各 op 注明）。所有新列表 op 使用同一形状：`items`（不使用 `entries`/`results`）与 `{ total, limit, offset, hasMore }`。`limit > max` → `40091 VALIDATION_FAILED`（`details.field: "limit"`），不静默截断请求值。
- **保留上游形状的分页端点**（`GET /vault/{path}` 目录、`POST /search/simple/`、`POST /search`、`GET /tags/`、`GET /commands/`）：响应体形状**不变**（上游兼容）；分页元数据走 REST 头（§1.6）与 MCP `result._meta.pagination = { total, limit, offset, hasMore }`。MCP `structuredContent` 必须是 JSON 对象（record）：其中 `search.simple` / `search.structured` 的数组结果在 MCP 包装为 `{ items: [...] }`（`content[0].text` 为同一 JSON），REST 响应保持上游数组。
- **为什么 offset 而非 cursor**：vault 内文件/标签/命令列表规模小（单用户自托管，PRD §2 无用量数据），上游客户端已按数组/对象消费；offset 可预测且无需服务端状态。稳定排序键保证同一次遍历不重复（并发变更下允许少量位移，标注为已知取舍）。此为契约决策 D-C3，评审可改。
- **导出**（zip、`tag.export`、`trash.export`）：REST 流式或单次整体返回，**不分页**；MCP 返回受 1 MiB 二进制上限（zip）或 10,000 条上限约束，超限 → `41310 PAYLOAD_TOO_LARGE` + `hint` 改走 REST。
- **MCP 二进制**：沿用 `MAX_BINARY = 1 MiB`；超限 → `41310` + `hint` 指向 REST 路径。

### 1.8 目录、cell 与 op 的对应（catalog 约定）

- **op id**：`<object>.<verb>` 小写（`vault.create`、`folder.list`、`note.patch`、`plugin.settings.set`、`dataview.query`…）。
- **cells**：每个 op 带 `cells: string[]`，列出它提供入口的全部 v1 矩阵格（首项为主格，对应 AC 编号）。**细化了架构 D2 的单值 `cell` 字段**：同一原语被多个同族格复用时（如 `file.move` 同时是 `O3-M`/`O4-M`/`O8-M`/`O9-M` 的唯一实现），单值 `cell` 会迫使同一实现登记四次，违反「每格只有一个实现」。@void 评审已确认以 `cells[]` 取代架构 D2/§3.3 的 `cell`（架构勘误由 @index 在 RFC 落地）。
  - **约束（D-C1 条件）**：`cells` 只能包含 PRD §8.2 的 73 个 v1 矩阵格；**禁止** v2 格、负向 `O14-X`、横切 AC（`G4`）。非矩阵格 op（`audit.read`）登记 `cells: []` 并另记 `ac: "AC-G4"`。
  - **契约测试断言**：catalog 测试断言 73/73 个 v1 格均被覆盖、所有 `cells` 值属于 v1 格集合、无 v2 格出现；日志与审计统一使用 `cells: string[]` 字段（§1.9、§3.5）。
  - 授权映射表见 §8（覆盖矩阵）；DEV-153 的 `cell ⇄ op ⇄ test` 三向核对由 `cells` 建立格到 op 的反向索引。
- **v2 格不登记 op**：`O5-M`、`O6-M`、`O8-Q`、`O9-X`、`O11-X`、`O11-M/D`、`O16-M`、`O14-X`（负向）均无入口；调用不存在的路径 → `40400`。
- **动态 op**：`extension.route`、`extension.tool` 由 ExtensionBridge 运行时注册（§9.3），无固定 schema，不计入 `coreOps`。

### 1.9 请求 ID 与日志

- 入站 `X-Request-Id` 合法则沿用，否则生成 UUIDv4；贯穿审计 `intent`/`result` 两条记录、错误体、结构化日志。
- 日志（`ctx.log`，stderr）：每条 `{ts, level, requestId, op, cells, transport, vault, outcome, errorCode, durationMs}`（`cells: string[]`，与审计字段同名同形）；不写请求体、文件内容、header 原值、API key。审计是持久记录（§3.5），日志是运行诊断。

### 1.10 上游 18 个 MCP 工具注解（原样保留，verified `mcp.js:3-26`）

| 工具 | readOnlyHint | destructiveHint | idempotentHint | openWorldHint |
|---|---|---|---|---|
| `vault_list`、`vault_read`、`vault_read_binary`、`vault_get_document_map`、`active_file_get_path`、`search_query`、`search_simple`、`tag_list`、`command_list` | true | false | true | false |
| `vault_write`、`vault_write_binary` | false | true | true | false |
| `vault_patch`、`vault_delete`、`vault_move`、`vault_copy`、`command_execute` | false | true | false | false |
| `vault_append` | false | false | false | false |
| `open_file` | false | false | false | false |

> 新工具注解由声明派生（§1.1）；`confirmGate`（确认门）与 MCP `destructiveHint` 是两个独立声明位——例如 `vault_move` 的 `destructiveHint:true` 是上游原有的覆盖风险信号，而覆盖写本身不需要 `confirm`（除 `permanent=true` 的删除外）。
>
> **上游工具 `inputSchema` 的附加式扩展**：上游 18 个工具的已有参数名、类型、`required` 列表与注解保持上游原样；§6 在这些工具上新增的可选参数——`vault_list` / `tag_list` / `command_list` 的 `limit` / `offset`，`search_simple` / `search_query` 的 `pathPrefix` / `limit` / `offset`，`vault_delete` 的 `confirm`，`vault_move` 的 `allowBrokenLinks`——同步声明在 `tools/list` 的 `inputSchema.properties` 中（均为可选，`required` 与 `additionalProperties:false` 不变；取值范围与默认值见 §6 各对象节）。按 `additionalProperties:false` 严格校验的客户端因此不会丢弃这些参数；只传上游参数的客户端不受影响。实现见 FORK.md 差异 #8。

---

## 2. 门管道（所有 op 继承）

顺序固定（架构 D3）：

```text
1  鉴权（40101；公共扩展路由见 §1.2、§9.3）
2  Vault 解析（40401 / 40097 / 50300）
3  op 解析（按路由/工具名查 catalog；未知 op → 40400；此步不校验参数）
4  只读门（op.mutating && config.readOnly → 40301）
5  参数 / schema 校验（40091 / 40094 / 40096；JSON 解析失败在传输层映射为 40094；`confirm` 仅做类型校验，缺失/不等留给第 7 步）
6  路径门（结构非法 40021；策略拒绝 40302）
7  确认门（缺 confirm 40092；不等 40093；vault.delete 且 allowVaultDelete=false → 40303）
8  功能级策略门（commandAllowlist 40304；admin.enabled=false 40306；仅对相关 op）
9  审计 intent（写前；落盘失败 → 50305，fail-closed）
10 handler（availability：BRIDGE_OFFLINE 50301 / PLUGIN_NOT_ENABLED 50303 / PLUGIN_NOT_INSTALLED 50304 / UPSTREAM_UNAVAILABLE 50302 / 超时 50401、50402）
11 审计 result（outcome ok|error，errorCode，durationMs）
12 响应
```

- **门顺序与架构 D3 一致**：`auth → vault → readOnly → path → confirm → audit`；op 解析在只读门前（只查表），参数/schema 校验在只读门后（M2）。因此只读模式下，通过第 1–2 步（鉴权、vault 解析）后的任何写 op 请求——无论参数是否合法——都返回 `40301`（AC-G4 结果确定）。
- **拒绝也要留痕**：第 4–8 步拒绝的请求，不写 `intent`（无副作用），但写一条 best-effort 的 `result` 审计 `{phase:"result", outcome:"error", errorCode, op, cells, target}`；该写入失败不改变拒绝响应。
- 读 op 默认不写审计（`audit.reads=false`）；写 op 一定写 `intent` + `result`。`audit.read` 自身不产生读审计。
- 新 op 登记即继承全部门；handler 内不得重复实现门逻辑。

---

## 3. 横切策略

### 3.1 只读模式（`readOnly`，默认 `false`）

- `config.readOnly === true` 时，所有 `mutating: true` op 在 handler 前返回 `403` `40301 READ_ONLY_MODE`（`details: {op, cells}`）。读/列举/搜索/导出/校验/能力自述/审计读取不受影响。
- `vault.refresh` 声明 `mutating: false`（只重建 Ignis 索引缓存，不改 vault 内容）；`ui.open` 声明 `mutating: true`（改变 UI 状态，与上游注解一致）。
- 扩展动态 op 在只读模式下 fail-closed：`extension.route` 一律 `40301`（`details.reason: "extension_route_not_readonly"`）；`extension.tool` 仅在扩展声明 `annotations.readOnlyHint === true` 时放行。评审项 D-C6。

### 3.2 路径门（`policy/paths.js`）

在 `normalizeRelativePath`（上游 `vault.js:6-14`：拒绝 NUL、绝对路径、`..` → `40021 PATH_TRAVERSAL_NOT_ALLOWED`）之上，判定顺序：

1. **结构校验**：`40021`（上游码不变）。
2. **永久拒绝**（读与写都适用）：
   - `.git/**` → `40302`（`details.reason: "forbidden_git"`）
   - `.trash/**` → `40302`（`details.reason: "reserved_trash"`）：只允许 `trash.*` op 与 `file.delete`/`folder.delete` 的内部落点；直接读写/移动/复制一律拒绝
   - 符号链接越界：写入/删除前对父目录 `realpath` 校验必须仍在 vault 根内 → `40302`（`details.reason: "symlink_escape"`）
3. **`.obsidian/**` 白名单**（读与写）：仅
   `community-plugins.json`、`core-plugins.json`、`appearance.json`、`types.json`、`plugins/<id>/data.json`；其余 → `40302`（`details.reason: "obsidian_not_whitelisted"`）。
   - 经通用 `note.write`/`file.move`/`file.copy` 写白名单文件时，**config 写守护**拦截（D-C12 条件）：`.json` 必须是合法 JSON（否则 `40094`，**不落盘**）→ 旧内容原始字节先备份 → 原子写（临时文件 + rename）→ 响应头 `X-Needs-Reload: true`。备份落点：`.obsidian/plugins/<id>/data.json` → `backups/plugins/<id>/<backupId>.json`（`plugin.backup.list` 可见）；其余白名单文件 → `backups/config/<file>/<backupId>.json`。
   - `note.patch` 不支持 `.obsidian/**` 白名单配置（Markdown patch 语义不适用 JSON 配置）：命中 → `40091 VALIDATION_FAILED`（`details.reason: "patch_not_supported_for_obsidian_config"`），不落盘；改用 `note.write` 或 `plugin.*` / `property.types.*`（走同一写守护）。
   - 专用 `plugin.*` / `property.types.*` op 走同一写守护与同一备份落点。
4. **配置白名单/黑名单**：`pathPolicy.allow` 非空时路径必须匹配至少一条 glob（否则 `40302`，`reason: "not_in_allowlist"`）；`pathPolicy.deny` 追加禁止 glob（命中 → `40302`，`reason: "deny_list"`）。glob 语义与上游 JsonLogic `glob` 一致：`**` 跨段、`*` 段内、`?` 单字符。
5. **源与目的双检**：`MOVE`/`COPY`/`folder.move`/`folder.copy`/`trash.restore` 同时检查源路径与目标路径。
6. **不涉及路径的 op**（`vault.*`、`server.*`、`plugin.enable/disable/settings/config/backups`、`capabilities`、`audit`、`trash.purge(all)`、`dataview.query` 等）按 `op.pathScopes: []` 跳过路径门；`trash.purge(trashPath)`、`plugin.backup.*` 仍做目标校验。
7. **列举与搜索过滤**：`folder.list`、`folder.tree`、`attachment.search`、`search.*`、`graph.*`、`link.*` 的结果**不包含** `.obsidian`、`.trash`、`.git`、`node_modules`（与上游 `walkFiles` 的 `SKIP_DIRS` 一致——`vault.js:4` 为 `.git`/`.trash`/`node_modules`，并跳过 `.obsidian`（`vault.js:72`）；`folder.list` 显式过滤这四项）。

### 3.3 确认门（`policy/confirm.js`）

`confirmDestructive` 默认 `true`。需要 `confirm` 且值必须与目标标识**逐字节、大小写敏感完全相等**：

| 触发 | 目标标识（`confirm` 必须等于） |
|---|---|
| `vault.delete` | vault id（即 vault 名） |
| `file.delete` / `folder.delete` 且 `permanent=true` | 规范化后的 vault 相对路径（如 `Projects/2026/note.md`） |
| `trash.purge` 且 `all=true` | 当前解析出的 vault id |
| `trash.purge` 且指定 `trashPath` | 规范化后的 `trashPath`（如 `.trash/Projects/2026`） |

- 缺失 → `40092 CONFIRM_REQUIRED`（`details: {op, target}`）；不等 → `40093 CONFIRM_MISMATCH`（`details: {op, target}`，**不回显** submitted 值）。
- 不用布尔 `force`；同一参数同时适用于 REST（`?confirm=...` 或 JSON body `confirm`）与 MCP（`confirm` 参数）。
- `vault.delete` 先判 `allowVaultDelete`：`false`（默认）→ `40303 VAULT_DELETE_DISABLED`，即使带正确 `confirm` 也不删（DEV-149 决策 4）。
- 非永久删除（默认进 `.trash`）是**可恢复**操作，不需要 `confirm`，但仍是 `mutating`（受只读门约束）。

### 3.4 ifMatch 与并发

- 唯一版本令牌：文档版本 = `sha256(文档字节 UTF-8)` 前 6 位十六进制（上游 `markdown.js:23` 的 `versionOf`）。**仅** `note.document_map` 返回 `version`；`note.read` 不返回；需要版本时先调 `vault_get_document_map`。
- 支持 `ifMatch` 的 op：`note.patch`（REST：instruction body 或 `If-Match` 头；MCP：`ifMatch`）、`property.set`、`property.add`、`property.delete`（REST：`If-Match` 头或 `?ifMatch=`；MCP：`ifMatch`）。
- 不匹配 → 事务性拒绝、文件不变，**REST 返回 `409` `40930 STALE_VERSION`**（`details: {expected: ifMatch, actual: <当前 version>}`），MCP 返回同一 `errorCode`。
  - **已知兼容接缝（D-C2 条件）**：上游 lib 对 `ifMatch` 抛 `statusCode 412`，且 `tests/markdown.test.js:15` 断言 412（AC-G5）。实现保持在 lib 层 412 不变，**仅在传输层单点映射** `PreconditionFailedError` → 409/40930（REST 与 MCP 共用同一映射函数），满足 AC-O3W（“`ifMatch` 不匹配 → 409 且文件不变”）。REST `PATCH /vault/{path}` 与 MCP `vault_patch` 均需传输层测试：409/40930 且文件字节不变；该偏离记入 FORK.md。
- 其余写入 last-write-wins + 审计（PRD Q6）；覆盖标志：新 op 用 `overwrite`，上游兼容工具用 `allowOverwrite`（§1.1）；冲突统一 409（`40920 DESTINATION_ALREADY_EXISTS` / `40900 CONFLICT` / `40921 FOLDER_NOT_EMPTY` / `40922 VAULT_ALREADY_EXISTS`）。
- **幂等性**：v1 不引入 `Idempotency-Key` 头（单小队、单用户，PRD Q6）：创建类以资源身份天然去重（已存在 → 200/409），状态设置类（`PUT`/`enable`/`set`/`restore`/`purge`）按目标状态幂等；`tag.add`/`tag.remove`/`folder.create` 显式幂等并返回 `changed/unchanged`。评审项 D-C3（与分页同属 v1 简化）。

### 3.5 审计（`audit.js`）

- 追加式 JSONL，落 `ctx.dataDir/audit.jsonl`（随 Ignis data 卷持久化，**不进 vault**）。
- 每条字段固定：
  `{ts (RFC3339), requestId, phase: "intent"|"result", op, cells, vault, target, confirmUsed: bool, outcome: "attempt"|"ok"|"error", errorCode: int|null, durationMs: int|null, transport: "rest"|"mcp", auth: "bearer", extensionId?: string, remoteIp?: string}`
- **永不记录**：文件内容、请求/响应体、header 原值、API key、`confirm` 提交值（只记 `confirmUsed`）。
- 写前 `intent` 落盘失败 → 拒绝该写操作 `503` `50305 AUDIT_UNAVAILABLE`（`audit.failClosed=true` 默认，fail-closed）。
- 扩展调用审计：`extension.route`/`extension.tool` 只记 `extensionId` 与路由/工具名，不记参数。
- 轮转：单文件 `audit.maxBytes`（默认 10 MiB）× `audit.maxFiles`（默认 10 份，`audit.1.jsonl` …）。
- 导出：`GET /audit`（`audit.read` op，§6.17）与 MCP `audit_list`；受同一 Bearer 鉴权与 `readOnly` 无关（只读）。
- 配置：`audit{enabled=true, reads=false, maxBytes=10485760, maxFiles=10, failClosed=true}`。

### 3.6 离线行为（Ignis 浏览器标签页不可达时）

探测：bridge RPC 有客户端连接才可用。依赖浏览器的 op 统一返回 `503` `50301 BRIDGE_OFFLINE`（`hint: "Open an Ignis browser tab for this vault"`）；RPC 超时返回 `504` `50401 BRIDGE_TIMEOUT`（默认单 op 超时见各节，桥读写基础超时沿用 `bridgeTimeoutMs=5000`）。**不做静默降级**。

| 能力组 | 在线 | 离线 |
|---|---|---|
| Vault/Folder/Note/Attachment/Property/Tag/Canvas/Base(文件级)/Trash 的读写、搜索、图遍历、链接检查（`O1–O8`、`O9-R/W/validate`、`O15`） | 可用；`MOVE` 优先桥 `fileManager.renameFile`（自动更新链接） | **仍可用**；服务端文件操作；`MOVE` 走服务端重命名 + `links.js` 离线链接重写（`allowBrokenLinks=true` 时跳过重写并返回告警） |
| `note.read` 元数据 | 优先桥 `metadata.file`（1s 超时） | 回退服务端扫描（上游行为，数据一致） |
| `command.list` / `command.execute`（`O12`） | 可用 | `50301`（AC-O12R：明确错误码，非 500） |
| `ui.active_file` / `ui.render` / `ui.open`（`O16`） | 可用 | `50301`（AC-O16R/AC-O16X） |
| `dataview.detect` / `dataview.query`（`O10`、`O13-X` 适配器） | 可用（插件未装/未启用 → `50304`/`50303`） | `50301` |
| `base.query` / `base.export`（`O9-Q`/`O9-E`，Bases 运行时） | 可用 | `50301`（`base.list`/`base.read`/`base.create`/`base.validate` 为服务端 YAML，离线可用） |
| `plugin.list`（`O11-R`） | 可用（含 `hasApi`） | `50301`（`hasApi` 无法离线判定） |
| `plugin.enable` / `plugin.disable` | 经 companion `app.plugins` 即时生效，`needsReload:false` | 写 `community-plugins.json`（备份 + 校验），`needsReload:true` |
| `plugin.settings.*` / `plugin.config.*` / `plugin.backup.*`（`O11-W/E`） | 磁盘直写，`needsReload:true`（Q7：不自动重启 Ignis） | 同左，仍可用 |
| `extension.route` / `extension.tool`（E3） | 经桥执行 | `50301`（若扩展自身已离线清理则 40400） |
| `O1`/`O14` 回环管理面（`127.0.0.1:${ctx.config.port}`）：`vault.info/create/rename/delete/refresh/export`、`folder.export`、`server.*` | 可用；回环不可达 → `503` `50302 UPSTREAM_UNAVAILABLE`，超时 → `504` `50402 UPSTREAM_TIMEOUT` | 同左（与浏览器标签页无关） |

补充：`admin.enabled=false` 时，上表最后一行**全部**回环依赖 op（O1 的 info/create/rename/delete/refresh/export、O2-E/O4-E 导出、O14 全部）一律 `403` `40306 ADMIN_DISABLED`——作用域是「回环适配器总开关」，不是只关 `/server/*`（M6，§3.7）。

### 3.7 配置键（`config.json` + `IGNIS_LOCAL_REST_API_*` 环境变量）

上游键保留：`apiKey`、`authorizationHeaderName`、`defaultVault`、`corsOrigin`、`verbose`、`bridgeTimeoutMs`、`generatedAt`。新增（默认值按 DEV-149 §9 拍板）：

| 键 | 默认 | 说明 |
|---|---|---|
| `readOnly` | `false` | 只读门 |
| `pathPolicy` | `{ "allow": [], "deny": [] }` | glob 列表 |
| `allowVaultDelete` | `false` | vault 删除总开关（决策 4） |
| `confirmDestructive` | `true` | 仅测试/诊断可关；关闭时仍写审计 `confirmUsed:false` |
| `allowPublicRoutes` | `false` | 决策 7 |
| `admin` | `{ "enabled": true }` | 回环管理面适配器**总开关**（M6）：`false` → 回环依赖 op 全部 `40306 ADMIN_DISABLED`（`vault.info/create/rename/delete/refresh/export`、`folder.export`、`server.*`，即 O1 W/M/D/X/E〔含 O1-R 的 `vault.info`〕、O2-E、O4-E、O14）；不改变 `vault.list`（`ctx` 直读）与其余本地文件 op |
| `commandAllowlist` | `[]` | O12-X 命令白名单；空表示全部拒绝（fail-closed）。DEV-149 D9 未列此键 → 记入 FORK.md；README 写开启方式（D-C7 条件） |
| `audit` | `{ "enabled": true, "reads": false, "maxBytes": 10485760, "maxFiles": 10, "failClosed": true }` | §3.5 |

环境变量映射：`IGNIS_LOCAL_REST_API_<UPPER_SNAKE>`（如 `IGNIS_LOCAL_REST_API_READ_ONLY`、`IGNIS_LOCAL_REST_API_ALLOW_VAULT_DELETE`、`IGNIS_LOCAL_REST_API_COMMAND_ALLOWLIST='["a","b"]'`）；环境变量优先于 `config.json`，数组/对象键用 JSON 文本。

### 3.8 数据目录布局（`ctx.dataDir`）

```text
config.json                        上游（0600）
audit.jsonl · audit.1.jsonl …      追加 JSONL（§3.5）
backups/plugins/<pluginId>/<backupId>.json        插件 data.json 原始字节快照（含经通用写落盘的情况，§3.2）
backups/config/<fileName>/<backupId>.json         .obsidian 其余白名单配置原始字节快照
```

`backupId` 形如 `20261227T113000123Z-a1b2`（UTC 时间戳 + 4 位随机，字典序即时间序）。

---

## 4. 错误码全表

上游已用码（不改）：

| errorCode | 名称 | HTTP | 说明 |
|---|---|---|---|
| 40005 | INVALID_FRONTMATTER | 400 | frontmatter YAML 无法解析（写/改时校验失败，文件不变） |
| 40010 | TEXT_CONTENT_TYPE_REQUIRED | 400 | `POST /vault/{path}` 追加要求 `text/*` |
| 40011 | CONTENT_TYPE_REQUIRED | 400 | 上游 |
| 40012 | INVALID_CONTENT_TYPE | 400 | 上游 |
| 40015 | INVALID_CONTENT_FOR_CONTENT_TYPE | 400 | 上游 |
| 40020 | MISSING_DESTINATION | 400 | MOVE/COPY 缺 `Destination` |
| 40021 | PATH_TRAVERSAL_NOT_ALLOWED | 400 | `..`、绝对路径、NUL |
| 40022 | INVALID_DESTINATION | 400 | 上游 |
| 40023 | INVALID_WITHIN | 400 | 上游 |
| 40053 | MISSING_TARGET_TYPE | 400 | 上游 |
| 40054 | INVALID_TARGET_TYPE | 400 | 上游 |
| 40055 | MISSING_TARGET | 400 | 上游 |
| 40056 | MISSING_OPERATION | 400 | 上游 |
| 40057 | INVALID_OPERATION | 400 | 上游 |
| 40058 | INVALID_TARGET | 400 | 上游 |
| 40059 | INVALID_TARGET_SCOPE | 400 | 上游 |
| 40070 | INVALID_FILTER_QUERY | 400 | JsonLogic 无效 |
| 40080 | PATCH_FAILED | 400 | patch 无法应用 |
| 40081 | INVALID_PATCH_INSTRUCTION | 400 | patch 指令非法 |
| 40082 | INVALID_PATCH_VERSION | 400 | 上游 |
| 40083 | HEADER_TARGETING_REQUIRES_V1 | 400 | 上游 |
| 40084 | PATCH_HEADER_TARGETING_REQUIRES_EXPLICIT_VERSION | 400 | 上游 |
| 40090 | INVALID_SEARCH | 400 | 上游 |
| 40101 | API_KEY_AUTHORIZATION_REQUIRED | 401 | 鉴权失败 |
| 40400 | NOT_FOUND | 404 | 通用不存在（路径/路由/目标/键） |
| 40500 | METHOD_NOT_ALLOWED | 405 | 上游 |
| 40510 | METHOD_VALID_ONLY_FOR_FILES | 405 | 上游 |
| 40900 | CONFLICT | 409 | 详见 `details.reason`：`frontmatter_key_collision`、`content_preexists` |
| 40920 | DESTINATION_ALREADY_EXISTS | 409 | move/copy/restore 目标已存在 |
| 41000 | TLS_CERT_NOT_SUPPORTED | 410 | 上游 |
| 41300 | REQUEST_TOO_LARGE | 413 | 原始请求体 > 1 GiB（上游） |
| 42200 | CONFLICTING_TARGET_SPECIFICATION | 422 | 上游 |
| 50010 | SIMPLE_SEARCH_PREP_FAILED | 500 | 上游 |
| 50020 | FILE_OPERATION_FAILED | 500 | 上游 |

新增码（按域分块）：

| errorCode | 名称 | HTTP | 使用 op / 说明 |
|---|---|---|---|
| 40091 | VALIDATION_FAILED | 400 | 通用参数/schema 校验失败；`details: {field, reason}` |
| 40092 | CONFIRM_REQUIRED | 400 | 确认门缺 `confirm` |
| 40093 | CONFIRM_MISMATCH | 400 | `confirm` 与目标标识不等 |
| 40094 | INVALID_JSON | 400 | JSON 解析失败或结构非对象（canvas、config、settings、请求体） |
| 40095 | INVALID_YAML | 400 | `.base` YAML 失效（create/write 拒绝，不落盘） |
| 40096 | INVALID_NAME | 400 | 名称语法非法：`details.kind` = `vault_name` 或 `plugin_id` 或 `tag`（vault 生命周期、插件 id、标签） |
| 40097 | VAULT_AMBIGUOUS | 400 | 多 vault 未指定 |
| 40301 | READ_ONLY_MODE | 403 | 只读门 |
| 40302 | PATH_FORBIDDEN | 403 | 路径门；`details.reason` 见 §3.2 |
| 40303 | VAULT_DELETE_DISABLED | 403 | `allowVaultDelete=false` |
| 40304 | COMMAND_NOT_ALLOWED | 403 | 命令不在 `commandAllowlist` |
| 40305 | PUBLIC_ROUTE_DISABLED | 403 | 公共扩展路由默认禁用 |
| 40306 | ADMIN_DISABLED | 403 | `admin.enabled=false` |
| 40401 | VAULT_NOT_FOUND | 404 | vault 不存在/未启用 |
| 40402 | TARGET_NOT_FOUND | 404 | markdown heading/block/frontmatter 目标不存在 |
| 40403 | PLUGIN_NOT_FOUND | 404 | Obsidian/服务器插件 id 未知 |
| 40921 | FOLDER_NOT_EMPTY | 409 | 非空文件夹删除未带 `recursive=true` |
| 40922 | VAULT_ALREADY_EXISTS | 409 | vault 创建/重命名冲突 |
| 40930 | STALE_VERSION | 409 | `ifMatch` 不匹配（传输层由 412 映射，§3.4） |
| 41310 | PAYLOAD_TOO_LARGE | 413 | MCP 二进制 > 1 MiB、导出/结果超上限；`details.limitBytes`/`details.limitItems` |
| 42900 | REFRESH_COOLDOWN | 429 | Ignis `vault/refresh` 10s 冷却；`details.retryAfterMs` + `Retry-After` 头 |
| 50000 | INTERNAL_ERROR | 500 | 未分类内部错误 |
| 50050 | BACKUP_FAILED | 500 | 配置写前备份失败（拒绝写） |
| 50300 | NO_VAULT_ENABLED | 503 | 无已启用 vault |
| 50301 | BRIDGE_OFFLINE | 503 | 浏览器桥不可达；`hint` 提示打开标签页 |
| 50302 | UPSTREAM_UNAVAILABLE | 503 | Ignis 回环管理面不可达 |
| 50303 | PLUGIN_NOT_ENABLED | 503 | 依赖的 Obsidian 插件未启用或无 API（Dataview/Bases） |
| 50304 | PLUGIN_NOT_INSTALLED | 503 | 依赖插件未安装（Dataview） |
| 50305 | AUDIT_UNAVAILABLE | 503 | 审计 intent 写失败（fail-closed） |
| 50401 | BRIDGE_TIMEOUT | 504 | 桥 RPC 超时 |
| 50402 | UPSTREAM_TIMEOUT | 504 | 回环 HTTP 超时 |

---

## 5. Operation Catalog 总表

图例：`R/Q/W/M/D/X/E` 为操作族；`M` = mutating（只读门）；`D` = **确认门**（confirm gate，含条件触发；与 MCP `destructiveHint` 分开声明，§1.1/§1.10）；`Idem` = 幂等性；`—` 不适用。REST 路径相对 `BASE`。

### 5.1 O1 Vault

| op | cells | REST | MCP | M | D | Idem | 分页/上限 |
|---|---|---|---|---|---|---|---|
| `vault.list` | O1-R | `GET /vaults` | `vaults_list` | – | – | 是 | 无（已启用 vault 通常个位数） |
| `vault.info` | O1-R | `GET /vaults/{vault}` | `vault_info` | – | – | 是 | 无 |
| `vault.create` | O1-W | `POST /vaults` | `vault_create` | ✓ | – | 已存在 40922 | 无 |
| `vault.rename` | O1-M | `POST /vaults/{vault}/rename` | `vault_rename` | ✓ | – | 同名 no-op | 无 |
| `vault.delete` | O1-D | `DELETE /vaults/{vault}?confirm=` | `vault_remove` | ✓ | ✓（confirm=vault id） | 否 | 无 |
| `vault.refresh` | O1-X | `POST /vaults/{vault}/refresh` | `vault_refresh` | – | – | 是（10s 冷却 42900） | 无 |
| `vault.export` | O1-E, O4-E | `GET /vaults/{vault}/export` | `vault_export` | – | – | 是 | MCP ≤1 MiB |

### 5.2 O2 Folder（含共享搜索）

| op | cells | REST | MCP | M | D | Idem | 分页/上限 |
|---|---|---|---|---|---|---|---|
| `folder.list` | O2-R | `GET /vault/{path}`（目录） | `vault_list` | – | – | 是 | 保留形状；limit 默认 1000 最大 5000 |
| `folder.tree` | O2-R | `GET /folders/tree?path=` | `folder_tree` | – | – | 是 | limit 默认 1000 最大 5000；depth 默认 5 最大 20 |
| `folder.stat` | O2-R | `GET /folders/stat?path=` | `folder_stat` | – | – | 是 | 无 |
| `search.simple` | O3-Q, O2-Q | `POST /search/simple/?query=&pathPrefix=` | `search_simple` | – | – | 是 | 保留形状；limit 默认 200 最大 1000；contextLength ≤1000 |
| `folder.create` | O2-W | `POST /folders` | `folder_create` | ✓ | – | 是（幂等） | 无 |
| `folder.move` | O2-M, O7-M, O7-W | `POST /folders/move` | `folder_move` | ✓ | – | 否 | 无 |
| `folder.copy` | O2-M | `POST /folders/copy` | `folder_copy` | ✓ | – | 否 | 无 |
| `folder.delete` | O2-D | `DELETE /folders?path=` | `folder_delete` | ✓ | ✓（`permanent=true` 时 confirm=path） | 否 | 无 |
| `folder.export` | O2-E, O4-E | `GET /folders/export?path=` | `folder_export` | – | – | 是 | MCP ≤1 MiB |

### 5.3 O3 Note

| op | cells | REST | MCP | M | D | Idem | 分页/上限 |
|---|---|---|---|---|---|---|---|
| `note.read` | O3-R, O3-E, O5-R, O6-R, O7-R | `GET /vault/{path}`（Accept 变体）；`/active` 别名（§6.3.1） | `vault_read` | – | – | 是 | 无（整文件） |
| `note.document_map` | O3-R, O5-R, O7-R | `GET /vault/{path}`（`Accept: application/vnd.olrapi.document-map+json`）；`/active` 别名 | `vault_get_document_map` | – | – | 是 | 无 |
| `note.write` | O3-W, O3-E, O5-E, O9-W | `PUT /vault/{path}`；`/active` 别名 | `vault_write` | ✓ | – | 是（覆盖） | 请求体 ≤1 GiB（上游） |
| `note.append` | O3-W | `POST /vault/{path}`；`/active` 别名 | `vault_append` | ✓ | – | 否 | 请求体 ≤1 GiB |
| `note.patch` | O3-W, O3-E, O5-E, O7-W, O7-D | `PATCH /vault/{path}`；`/active` 别名 | `vault_patch` | ✓ | – | 否（`ifMatch` 可保护） | 无 |
| `file.move` | O3-M, O4-M, O8-M, O9-M, O7-M, O7-W | `MOVE /vault/{path}` | `vault_move` | ✓ | – | 否 | 无 |
| `file.copy` | O3-M, O4-M, O8-M, O9-M | `COPY /vault/{path}` | `vault_copy` | ✓ | – | 否 | 无 |
| `file.delete` | O3-D, O4-D, O8-D, O9-D, O7-D | `DELETE /vault/{path}`；`/active` 别名 | `vault_delete` | ✓ | ✓（`permanent=true` 时 confirm=解析后的 path） | 否 | 无 |
| `search.structured` | O3-Q, O5-Q, O6-Q, O7-Q | `POST /search` | `search_query` | – | – | 是 | 保留形状；limit 默认 200 最大 1000 |

### 5.4 O4 Attachment

| op | cells | REST | MCP | M | D | Idem | 分页/上限 |
|---|---|---|---|---|---|---|---|
| `attachment.read` | O4-R, O4-E | `GET /vault/{path}` / `HEAD /vault/{path}` | `vault_read_binary` | – | – | 是 | MCP ≤1 MiB |
| `attachment.search` | O4-Q | `POST /search/files` | `attachment_search` | – | – | 是 | limit 默认 100 最大 500 |
| `attachment.write` | O4-W | `PUT /vault/{path}`（二进制） | `vault_write_binary` | ✓ | – | 是 | MCP ≤1 MiB |

### 5.5 O5 Property

| op | cells | REST | MCP | M | D | Idem | 分页/上限 |
|---|---|---|---|---|---|---|---|
| `property.list` | O5-R | `GET /properties?path=` | `property_list` | – | – | 是 | 无（单篇 frontmatter） |
| `property.set` | O5-W, O5-E | `PUT /properties?path=` | `property_set` | ✓ | – | 是 | 值 JSON ≤64 KiB |
| `property.add` | O5-W | `POST /properties?path=` | `property_add` | ✓ | – | 否（键存在 40900） | 值 JSON ≤64 KiB |
| `property.delete` | O5-D | `DELETE /properties?path=&key=` | `property_delete` | ✓ | – | 是 | 无 |
| `property.types.get` | O5-X | `GET /properties/types` | `property_types_get` | – | – | 是 | 无 |
| `property.types.set` | O5-X | `PUT /properties/types` | `property_types_set` | ✓ | – | 是 | 体 ≤1 MiB |

### 5.6 O6 Tag

| op | cells | REST | MCP | M | D | Idem | 分页/上限 |
|---|---|---|---|---|---|---|---|
| `tag.list` | O6-R | `GET /tags/` | `tag_list` | – | – | 是 | 保留形状；limit 默认 1000 最大 5000 |
| `tag.add` | O6-W | `POST /tags?path=` | `tag_add` | ✓ | – | 是 | 每次 ≤100 个标签 |
| `tag.remove` | O6-D, O6-W | `POST /tags/remove?path=` | `tag_remove` | ✓ | – | 是 | 每次 ≤100 个标签 |
| `tag.export` | O6-E | `GET /tags/export?format=` | `tag_export` | – | – | 是 | ≤10000 标签 |

### 5.7 O7 Link / Graph

| op | cells | REST | MCP | M | D | Idem | 分页/上限 |
|---|---|---|---|---|---|---|---|
| `link.list` | O7-R | `GET /graph/links?path=` | `link_list` | – | – | 是 | 无（单篇链接集） |
| `graph.query` | O7-Q | `POST /graph/query` | `graph_query` | – | – | 是 | depth ≤6；nodes ≤5000；traverse limit 默认 500 最大 5000 |
| `link.broken` | O7-E | `GET /graph/broken-links` | `link_broken` | – | – | 是 | limit 默认 500 最大 5000 |

### 5.8 O8 Canvas

| op | cells | REST | MCP | M | D | Idem | 分页/上限 |
|---|---|---|---|---|---|---|---|
| `canvas.read` | O8-R | `GET /canvas?path=` | `canvas_read` | – | – | 是 | 文件 ≤5 MiB |
| `canvas.write` | O8-W | `PUT /canvas?path=` | `canvas_write` | ✓ | – | 是（覆盖） | 请求体 ≤5 MiB |
| `canvas.validate` | O8-E | `POST /canvas/validate` | `canvas_validate` | – | – | 是 | 输入 ≤5 MiB |

### 5.9 O9 Base

| op | cells | REST | MCP | M | D | Idem | 分页/上限 |
|---|---|---|---|---|---|---|---|
| `base.list` | O9-R | `GET /bases` | `base_list` | – | – | 是 | limit 默认 100 最大 500；path 升序 |
| `base.read` | O9-R | `GET /base?path=` | `base_read` | – | – | 是 | 文件 ≤1 MiB |
| `base.query` | O9-Q | `POST /base/query?path=` | `base_query` | – | – | 是 | limit 默认 100 最大 1000；桥依赖 |
| `base.create` | O9-W | `POST /bases` | `base_create` | ✓ | – | 否（overwrite 可） | YAML ≤1 MiB |
| `base.export` | O9-E | `GET /base/export?path=` | `base_export` | – | – | 是 | limit 默认 5000 最大 20000；桥依赖 |
| `base.validate` | O9-E | `POST /base/validate` | `base_validate` | – | – | 是 | YAML ≤1 MiB |

### 5.10 O10 Dataview

| op | cells | REST | MCP | M | D | Idem | 分页/上限 |
|---|---|---|---|---|---|---|---|
| `dataview.detect` | O10-R, O13-X | `GET /dataview` | `dataview_detect` | – | – | 是 | 无；桥依赖 |
| `dataview.query` | O10-Q, O10-E, O13-X | `POST /dataview/query` | `dataview_query` | – | – | 是 | DQL ≤16 KiB；结果 ≤10000 行（超限 `truncated:true`）；桥依赖 |

### 5.11 O11 Obsidian Plugin

| op | cells | REST | MCP | M | D | Idem | 分页/上限 |
|---|---|---|---|---|---|---|---|
| `plugin.list` | O11-R, O13-R | `GET /plugins` | `plugin_list` | – | – | 是 | limit 默认 200 最大 500；桥依赖 |
| `plugin.enable` | O11-W | `POST /plugins/{id}/enable` | `plugin_enable` | ✓ | – | 是 | 无 |
| `plugin.disable` | O11-W | `POST /plugins/{id}/disable` | `plugin_disable` | ✓ | – | 是 | 无 |
| `plugin.settings.get` | O11-W | `GET /plugins/{id}/settings` | `plugin_settings_get` | – | – | 是 | 文件 ≤1 MiB |
| `plugin.settings.set` | O11-W | `PUT /plugins/{id}/settings` | `plugin_settings_set` | ✓ | – | 是（merge 默认） | 体 ≤1 MiB |
| `plugin.config.get` | O11-W | `GET /plugins/config?file=` | `plugin_config_get` | – | – | 是 | 文件 ≤1 MiB |
| `plugin.config.set` | O11-W | `PUT /plugins/config?file=` | `plugin_config_set` | ✓ | – | 是 | 体 ≤1 MiB |
| `plugin.backup.list` | O11-E | `GET /plugins/backups?target=` | `plugin_backup_list` | – | – | 是 | limit 默认 50 最大 200 |
| `plugin.backup.restore` | O11-E | `POST /plugins/backups/restore` | `plugin_backup_restore` | ✓ | – | 否 | 无 |

### 5.12 O12 Command

| op | cells | REST | MCP | M | D | Idem | 分页/上限 |
|---|---|---|---|---|---|---|---|
| `command.list` | O12-R | `GET /commands/` | `command_list` | – | – | 是 | 保留形状；limit 默认 500 最大 2000；桥依赖 |
| `command.execute` | O12-X | `POST /commands/{commandId}/` | `command_execute` | ✓ | – | 否 | 超时 15s；桥依赖 |

### 5.13 O13 Plugin API / Extension

| op | cells | REST | MCP | M | D | Idem | 分页/上限 |
|---|---|---|---|---|---|---|---|
| `extension.list` | O13-R, O13-Q | `GET /extensions` | `extension_list` | – | – | 是 | 无 |
| `capability.list` | O13-E, O13-Q | `GET /capabilities` | `capabilities_list` | – | – | 是 | 无 |
| `extension.route` | O13-X | `{METHOD} {BASE}{注册路径}`（动态） | — | 未知（只读默认拒） | – | 由扩展决定 | 超时 15s |
| `extension.tool` | O13-X | — | 动态工具名（`tools/list` 合并） | 注解决定 | 注解决定 | 由扩展决定 | 超时 15s |

### 5.14 O14 Ignis Server

| op | cells | REST | MCP | M | D | Idem | 分页/上限 |
|---|---|---|---|---|---|---|---|
| `server.settings.get` | O14-R | `GET /server/settings` | `server_settings_get` | – | – | 是 | 无；回环依赖 |
| `server.plugins.list` | O14-R | `GET /server/plugins` | `server_plugins_list` | – | – | 是 | limit 默认 100 最大 500 |
| `server.settings.update` | O14-W, O14-E | `PATCH /server/settings` | `server_settings_update` | ✓ | – | 是（整批校验后应用） | 白名单键 |
| `server.plugins.enable` | O14-W | `POST /server/plugins/{id}/enable` | `server_plugin_enable` | ✓ | – | 是 | 无 |
| `server.plugins.disable` | O14-W | `POST /server/plugins/{id}/disable` | `server_plugin_disable` | ✓ | – | 是 | 无 |

### 5.15 O15 Trash

| op | cells | REST | MCP | M | D | Idem | 分页/上限 |
|---|---|---|---|---|---|---|---|
| `trash.list` | O15-R | `GET /trash` | `trash_list` | – | – | 是 | limit 默认 100 最大 500；`trashPath` 升序 |
| `trash.find` | O15-Q | `GET /trash/find?path=&limit=&offset=` | `trash_find` | – | – | 是 | limit 默认 100 最大 500；offset 默认 0 |
| `trash.restore` | O15-D | `POST /trash/restore` | `trash_restore` | ✓ | – | 否（目标存在 40920） | 无 |
| `trash.purge` | O15-D | `POST /trash/purge` | `trash_purge` | ✓ | ✓（confirm=vault id 或 trashPath） | 是（幂等空操作） | 单条或整桶 |
| `trash.export` | O15-E | `GET /trash/export` | `trash_export` | – | – | 是 | ≤5000 条（超限 41310） |

### 5.16 O16 UI / Workspace

| op | cells | REST | MCP | M | D | Idem | 分页/上限 |
|---|---|---|---|---|---|---|---|
| `ui.active_file` | O16-R | `GET /ui/active` | `active_file_get_path` | – | – | 是 | 无；桥依赖 |
| `ui.render` | O16-R | `GET /vault/{path}`（`Accept: text/html`）；`/active[/{target}]` 同 | `ui_render` | – | – | 是 | 文件 ≤1 MiB；桥依赖 |
| `ui.open` | O16-X | `POST /open/{path}?newLeaf=` | `open_file` | ✓ | – | 是 | 无；桥依赖 |

### 5.17 横切（G4）

| op | cells | REST | MCP | M | D | Idem | 分页/上限 |
|---|---|---|---|---|---|---|---|
| `audit.read` | —（非矩阵格；`cells: []`，`ac: "AC-G4"`） | `GET /audit` | `audit_list` | – | – | 是 | limit 默认 200 最大 1000；新→旧 |

---

## 6. 按对象契约细节

参数记号：`name: type` 必填；`name?: type` 可选；`string(enum a|b)`；`int(min..max)`；`string[]`。每个 op 的返回值即 MCP `structuredContent`（除非注明）；REST 与 MCP 语义完全相同。MCP `structuredContent` 必须是 JSON 对象（record）：顶层数组的结果（`search_simple`、`search_query`）包装为 `{ items: [...] }`，`content[0].text` 与 `structuredContent` 同构；其它非对象值（如 `vault_read` 的 frontmatter 目标值为数组或标量）只出现在 `content[0].text`，不设 `structuredContent`。REST 响应形状不受影响。

### 6.1 O1 Vault

**`vault.list`**（O1-R）
- REST `GET /vaults` → `200 { vaults: string[], defaultVault: string|null }`（上游形状）。
- MCP `vaults_list {}` → 同体。
- 错误：`40101`。

**`vault.info`**（O1-R）
- REST `GET /vaults/{vault}`；MCP `vault_info { vault?: string }`（缺省按 §1.3 解析）。
- 返回 `200`：
  ```json
  { "id": "demo", "name": "demo", "enabled": true, "platform": "linux", "obsidianVersion": "1.x",
    "trustPlugins": false,
    "stats": { "files": 12, "markdownFiles": 9, "attachments": 3, "folders": 4, "totalBytes": 20480 },
    "capabilities": { "adaptersAvailable": ["dataview"], "extensionCount": 1 } }
  ```
- 统计排除 `.obsidian`、`.trash`、`.git`、`node_modules`；不返回服务器文件系统路径（最小权限；`vault.create` 与 `vault.rename` 例外——AC-O1W/AC-O1M 要求返回 id/路径）。`vault.info` 经回环 `GET /api/vault/info`（admin 门作用域见 §3.7）。
- 错误：`40096`（名称语法）、`40401`、`40306`（`admin.enabled=false`）、`50302`、`50402`。

**`vault.create`**（O1-W）
- REST `POST /vaults`，body `{ name: string }`；MCP `vault_create { name: string }`。
- 参数：`name` 按 `isValidVaultName`。转发 Ignis `/api/vault/create` 语义（创建目录与 `.obsidian/`）。
- 创建后立即为本插件（`local-rest-api`）启用新 vault（Ignis `POST /api/plugins/local-rest-api/enable {vault}`）：`GET /vaults` 的列表来源是 `ctx.getEnabledVaults()`（§1.3），启用后新 vault 才「出现在列表」（AC-O1W）并可经本 API 管理。启用失败 → 返回对应错误（`50302`/`50402`），vault 已落盘，可用 `server.plugins.enable?id=local-rest-api&vault=<name>` 幂等重试。
- 返回 `201` `{ ok: true, id, name, path }` + `Location: {BASE}/vaults/{id}`；已存在 → `409 40922`。
- 错误：`40096`、`40301`、`40306`、`40922`、`50302`、`50402`。

**`vault.rename`**（O1-M）
- REST `POST /vaults/{vault}/rename`，body `{ name: string }`；MCP `vault_rename { vault?: string, name: string }`。
- 重命名迁移本插件的 `enabledVaults`：先经 Ignis 回环禁用旧名（目录尚在）→ `/api/vault/rename` → 启用新名；Ignis 重命名失败时回滚重新启用旧名。`config.defaultVault` 为旧名时同步改为新名。重命名后旧的浏览器标签页需重新加载才能恢复 companion。
- 返回 `200 { ok: true, id: <newName>, path, renamed: boolean }`；同名 no-op `renamed:false`。
- 错误：`40096`、`40401`、`40922`（新名冲突）、`40301`、`40306`、`50302`、`50402`。

**`vault.delete`**（O1-D）
- REST `DELETE /vaults/{vault}?confirm=<vault>`；MCP `vault_remove { vault?: string, confirm: string }`。
- 门：`allowVaultDelete=false` → `40303`；`confirm` 缺失 → `40092`；不等 → `40093`。不可恢复，审计 `confirmUsed:true`。
- 删除前先经 Ignis 回环禁用该 vault 以移出 `enabledVaults`（`/api/vault/remove` 不清理插件启用列表）；禁用失败则中止且不删除。若 `/api/vault/remove` 失败则回滚重新启用；`config.defaultVault` 为该 vault 时置 `null`。删除最后一个已启用 vault 后插件随 Ignis 卸载（后续对任意 vault 重新 `server.plugins.enable` 即可加载）。
- 返回 `200 { ok: true }`。错误：`40301`、`40303`、`40092`、`40093`、`40401`、`40306`、`50302`、`50402`。

**`vault.refresh`**（O1-X）
- REST `POST /vaults/{vault}/refresh`；MCP `vault_refresh { vault?: string }`。
- 返回 `200 { ok: true, reconciled: boolean, drifted: boolean }`。10 秒冷却内 → `429 42900`（`Retry-After` 秒 + `details.retryAfterMs`）。`mutating:false`。
- 审计（D-C5 建议，可选）：refresh 默认按读 op 不写审计；`audit.reads=true` 时自然记录一条 `result`。
- 错误：`40401`、`42900`、`40306`、`50302`、`50402`。

**`vault.export`**（O1-E、O4-E）
- REST `GET /vaults/{vault}/export` → `200 application/zip`，`Content-Disposition: attachment; filename="<vault>.zip"`（流式转发 `/api/fs/download-zip`）；vault 名先按 `isValidVaultName` 校验。
- MCP `vault_export { vault?: string }` → `{ encoding: "base64", mimeType: "application/zip", size, content }`，zip ≤1 MiB；超限 → `41310`（`hint: "Use REST GET /vaults/{vault}/export"`）。
- 错误：`40096`、`40401`、`40306`、`41310`、`50302`、`50402`。

### 6.2 O2 Folder

**`folder.list`**（O2-R）——上游 `GET /vault/{path}`（目录）
- REST `GET /vault/{path}?limit=&offset=`（path 为空即 vault 根）；MCP `vault_list { vault?, path?: string (默认 ""), limit?: int(1..5000, 默认 1000), offset?: int(≥0, 默认 0) }`。
- 返回 `{ files: string[] }`（目录条目带 `/` 后缀，字典序）。过滤 `.obsidian`、`.trash`、`.git`、`node_modules`（N6）。分页元数据走头/`_meta.pagination`（§1.7）。
- 错误：`40021`、`40302`、`40400`（目录不存在）、`40091`。

**`folder.tree`**（O2-R）
- REST `GET /folders/tree?path=&depth=&limit=&offset=`；MCP `folder_tree { vault?, path?: string, depth?: int(0..20, 默认 5), limit?: int(1..5000, 默认 1000), offset?: int(≥0, 默认 0) }`。
- 返回 `{ root: string, items: [{ path, type: "file"|"folder", size, ctime, mtime }], total, limit, offset, hasMore, truncated }`（统一 `items` 信封，§1.7/N4）；深度优先、同层字典序；过滤 `.obsidian`、`.trash`、`.git`、`node_modules`。
- 错误：`40021`、`40302`、`40400`、`40091`。

**`folder.stat`**（O2-R）
- REST `GET /folders/stat?path=`；MCP `folder_stat { vault?, path?: string (默认 "") }`。
- 返回 `{ path, type: "file"|"folder", size, ctime, mtime }`（`path` 规范化后；vault 根为 `""`）。
- 错误：`40021`、`40302`、`40400`。

**`search.simple`**（O3-Q、O2-Q）——上游 `POST /search/simple/`
- REST `POST /search/simple/?query=<str>&contextLength=<num>&pathPrefix=<rel>&limit=&offset=`（`query` 必填且唯一）；MCP `search_simple { vault?, query: string, contextLength?: number(≥0, 默认 100, 最大 1000), pathPrefix?: string, limit?: int(1..1000, 默认 200), offset?: int(≥0) }`。
- `pathPrefix`：规范化后作为目录前缀过滤（尾 `/` 有/无结果一致；`a` 不匹配 `ab/`）。
- REST 返回上游数组：`[{ filename, score, matches: [{ match: { start, end, source: "filename"|"content" }, context }] }]`，按 `score` 降序；MCP `structuredContent` 包装为 `{ items: [...] }`（`content[0].text` 为同一 JSON），分页元数据走头/`_meta.pagination`。
- 错误：`40090`、`40021`、`40302`、`40091`（离线自动回退服务端，不返回桥错误）。

**`folder.create`**（O2-W）
- REST `POST /folders`，body `{ path: string }`；MCP `folder_create { vault?, path: string }`。
- 校验路径：规范化去尾 `/`；空路径或指向已存在的文件 → `40091`；点开头段仅 `.obsidian` 白名单路径允许（其余由路径门返回 `40302`）。幂等：已存在目录 → `200 { ok: true, path, created: false }`；新建（含嵌套父目录）→ `201 { ok: true, path, created: true }` + `Location`。已存在同名文件 → `409 40920`。
- 错误：`40021`、`40302`、`40301`、`40920`。

**`folder.move`**（O2-M、O7-M、O7-W）
- REST `POST /folders/move`，body `{ path: string, destination: string, overwrite?: boolean (默认 false), allowBrokenLinks?: boolean (默认 false) }`；MCP `folder_move { vault?, path: string, destination: string, overwrite?: boolean (默认 false), allowBrokenLinks?: boolean (默认 false) }`（新 op 统一用 `overwrite`，对齐 AC-O2M；§1.1）。
- 语义：整树移动/重命名。在线优先桥 `fileManager.renameFile`（自动更新链接）；离线服务端重命名 + `links.js` 重写 vault 内指向该子树内笔记的链接（Wiki `[[...]]` 与 Markdown 链接；别名/块引用/编码按链接重写夹具）。`allowBrokenLinks=true` 时跳过重写，返回 `warnings:[{code:"broken_links_allowed", source, target}]`。
- 返回 `200 { ok: true, oldPath, newPath, linksRewritten: number|null, warnings: [] }`（`linksRewritten=null` 表示在线由 Obsidian 处理）。
- 错误：`40021`、`40301`、`40302`、`40400`（源不存在）、`40920`（目标存在且未 `overwrite`）、`40091`。

**`folder.copy`**（O2-M）
- REST `POST /folders/copy`，body `{ path: string, destination: string, overwrite?: boolean (默认 false) }`；MCP `folder_copy { vault?, path: string, destination: string, overwrite?: boolean (默认 false) }`。
- 递归复制；返回 `200 { ok: true, sourcePath, newPath, filesCopied }`。
- 错误：`40021`、`40301`、`40302`、`40400`、`40920`、`40091`。

**`folder.delete`**（O2-D）
- REST `DELETE /folders?path=<rel>&recursive=<bool>&permanent=<bool>&confirm=<str>`；MCP `folder_delete { vault?, path: string, recursive?: boolean (默认 false), permanent?: boolean (默认 false), confirm?: string }`。
- 非空且 `recursive!=true` → `409 40921 FOLDER_NOT_EMPTY`（无副作用）；`recursive=true` 默认整树进 `.trash`（返回 `trashedTo`）；`permanent=true` 必须 `confirm` = 规范化 `path`（否则 `40092`/`40093`）。
- 返回 `200 { ok: true, path, deleted: "trash"|"permanent", trashedTo?: string }`。
- 错误：`40021`、`40301`、`40302`、`40400`、`40921`、`40092`、`40093`。

**`folder.export`**（O2-E、O4-E）
- REST `GET /folders/export?path=` → zip 流（文件名 `<基名>.zip`）；`path` 必填非空（根用 `vault.export`）。路径先经 §3.2（`../etc`、`/abs` → `40021`/`40302`）。
- MCP `folder_export { vault?, path: string }` → base64 zip（≤1 MiB，超限 `41310` + `hint` REST）。
- 错误：`40021`、`40302`、`40400`、`40306`、`41310`、`50302`、`50402`。

### 6.3 O3 Note（含文件级原语 `file.*`）

#### 6.3.1 `/active` 与 `/active/{target}` 别名（M1）

上游 `routes.js:108` 用 `router.all` 把 `/active` 与 `/active/{target}`（GET/HEAD/PUT/POST/PATCH/DELETE；仅拒 MOVE/COPY）路由到同一处理函数。本契约**不新增独立实现**，按方法映射到既有 op，走**完全相同**的只读/路径/确认/审计门（不存在绕过 catalog 的写路径）：

| `/active` 方法与目标 | 映射 op | `path` 取值 | 关键门与错误 |
|---|---|---|---|
| `GET` / `HEAD`（可带 `/active/{target}`） | `note.read`（`Accept: document-map` → `note.document_map`；`Accept: text/html` → `ui.render`） | 桥 `active.getPath` 解析出的活动文件路径 | 桥离线 `50301`；无活动文件 `40400`；目标不存在 `40402` |
| `PUT`（可带 `/active/{target}`） | `note.write`（targeted write 同上游 `note.patch` 语义） | 同上 | 只读 `40301`、路径门 `40302`、审计 `intent/result` |
| `POST` | `note.append` | 同上 | 要求 `text/*`（`40010`） |
| `PATCH` | `note.patch` | 同上 | `ifMatch` → `40930`；`.obsidian` 配置 patch → `40091` |
| `DELETE ?permanent=&confirm=` | `file.delete` | 同上 | `permanent=true` 时 `confirm` 必须等于**解析后的活动文件路径**（`40092`/`40093`） |
| `MOVE` / `COPY` | — | — | 上游拒绝：`40500`（`details.reason: "active_move_not_supported"`） |

- `PUT`/`POST` 到 `/active/{target}` 走上游 targeted write，沿用 `note.patch` 的错误集（`40053`–`40059`、`40080` 等）。
- 解析时机：活动文件路径解析在只读门（第 4 步）之后、路径门（第 6 步）之前；只读模式下写方法先被只读门 `40301` 拒绝（不触碰桥）。
- 路径门检查**解析后的活动文件路径**（及 `/active/{target}` 的目标节段），不是字面量 `/active`；确认门的 `confirm` 同样以解析后的路径为准。
- 审计与日志：`op` 记映射后的 op（`cells` 随该 op），`target` 记解析后的 vault 相对路径；未解析前的桥失败按 `ui.render`/桥依赖规则记 `50301`。
- MCP 无 `/active` 写工具（上游 18 工具不含）；`active_file_get_path` 只返回路径（§6.16）。

**`note.read`**（O3-R、O3-E、O5-R、O6-R、O7-R）
- REST `GET /vault/{path}`：
  - 默认 / `Accept: text/markdown` → 原始文本/字节（`Content-Type` 按 mime）。
  - `Accept: application/vnd.olrapi.note+json` → 元数据 JSON：
    `{ path, tags: string[], frontmatter: object, stat: { ctime, mtime, size }, content: string, links: string[], backlinks: string[], unresolvedLinks: string[] }`（tags 为层级展开且去重后的标签集合；links/backlinks 为 vault 相对路径）。
  - `Accept: text/html` → 见 `ui.render`。
  - 目标读取：`/vault/{path}/heading/<...>`、`/block/<id>`、`/frontmatter/<key>`，或 `Target-Type`/`Target` 头（v1，已弃用）→ heading/block 返回文本（`text/markdown`），frontmatter 返回该键值 JSON；`Target-Scope: content|marker|markerAndContent`（默认 content）。
- MCP `vault_read { vault?, path: string, targetType?: "heading"|"block"|"frontmatter", target?: string|string[], scope?: "content"|"marker"|"markerAndContent" }`：无 target → 元数据 JSON（含 content）；有 target → `targetType=frontmatter` 返回该值，其余返回文本字符串（上游行为）。
- 错误：`40021`、`40302`、`40400`、`40402`（目标不存在）、`40005`（frontmatter 解析失败）、`40091`。

**`note.document_map`**（O3-R、O5-R、O7-R）
- REST `GET /vault/{path}` + `Accept: application/vnd.olrapi.document-map+json`（`Markdown-Patch-Version: 2` 默认）；MCP `vault_get_document_map { vault?, path: string }`。
- 返回 `{ version: "<sha256 前 6 hex>", frontmatterFields: string[], headings: <嵌套键树>, blocks: string[] }`（上游 `projectMap` 形状）。
- 错误：`40021`、`40302`、`40400`、`40510`（非文本文件）、`40005`。

**`note.write`**（O3-W、O3-E、O5-E、O9-W）
- REST `PUT /vault/{path}`（`Content-Type: text/markdown` / `text/*` / `application/octet-stream`；父目录自动创建）；MCP `vault_write { vault?, path: string, content: string }`。
- **YAML 校验**：`.md` 文件若以 frontmatter 块（`---` 起始行）开头，先按上游 YAML 解析器校验；失败 → `40005 INVALID_FRONTMATTER`，**文件不落盘**（先算后写）。写入原子（临时文件 + rename）；越界/保护区按 §3.2。`.obsidian` 白名单路径走 config 写守护（备份 + 校验 + `X-Needs-Reload`）。
- 返回 REST `204` + `Content-Location: {BASE}/vault/<encodedPath>`（若 `.obsidian` 配置加 `X-Needs-Reload: true`）；MCP `{ message: "OK" }`。
- 错误：`40021`、`40301`、`40302`、`40005`、`40094`（`.obsidian` JSON 非法）、`40510`（路径以 `/` 结尾）。

**`note.append`**（O3-W）
- REST `POST /vault/{path}`（要求 `Content-Type: text/*`，否则 `40010`；文件不存在则创建；若原文件末尾无换行自动补 `\n`，上游行为）；MCP `vault_append { vault?, path: string, content: string }` → `{ message: "OK" }`。REST `204`。
- 错误：`40010`、`40021`、`40301`、`40302`、`40510`（追加不做 frontmatter 校验，沿用上游追加语义）。

**`note.patch`**（O3-W、O3-E、O5-E、O7-W、O7-D）
- REST `PATCH /vault/{path}`（`Markdown-Patch-Version: 2` 默认；v1 头寻址保持可用但 `Deprecation: true; sunset-version="6.0"`）；MCP `vault_patch { vault?, path: string, targetType: "heading"|"block"|"frontmatter", target: string[]|string, operation: "replace"|"prepend"|"append"|"delete", scope?: "content"|"marker"|"markerAndContent"|"parent" (默认 "content"), within?: int, content?: string, value?: any, destination?: { targetType, target, scope? }, ifMatch?: string, createTargetIfMissing?: boolean, rejectIfContentPreexists?: boolean }`。
- `value`：frontmatter 为任意 JSON 值；`block` + `scope: content` + 表格块时 `value: string[][]` 写表格行（上游 `patchTableRows`）；`destination` 用于 heading `scope: parent` 移动。
- 返回 REST `200 text/markdown` 为 patch 后全文；告警在 `Markdown-Patch-Warnings` 头（URL 编码 JSON）。MCP `{ message: "OK", warnings?: [...] }`。
- 错误：`40053`–`40059`、`40080`、`40081`、`40082`、`40005`、`40402`、`40900`（`details.reason: "content_preexists"|"frontmatter_key_collision"`）、`40930`（§3.4）、`40021`、`40301`、`40302`、`40400`、`40510`。对 `.obsidian/**` 白名单 JSON 配置发 `PATCH` → `40091`（`details.reason: "patch_not_supported_for_obsidian_config"`；§3.2）。

**`file.move`**（O3-M、O4-M、O8-M、O9-M、O7-M、O7-W）
- REST `MOVE /vault/{path}`，头 `Destination: <rel 或目录/>`（必填，`40020`）、`Allow-Overwrite: true|false`（`Destination` 解析失败 `40022`）、`Allow-Broken-Links: true|false`（新增）；MCP `vault_move { vault?, path: string, destination: string, allowOverwrite?: boolean, allowBrokenLinks?: boolean }`。
- 语义：单文件移动/重命名。在线优先桥 `fileManager.renameFile`（链接自动一致）；离线服务端重命名 + `links.js` 重写（同 `folder.move`）；`allowBrokenLinks=true` 跳过重写并告警。跨文件类型通用（note/attachment/canvas/base）。
- 返回 REST `204` + `Content-Location: {BASE}/vault/<encodedNewPath>`；有告警时 `X-Link-Warnings`、重写时 `X-Links-Rewritten`。MCP `{ message: "OK", oldPath, newPath, warnings?: [...] }`。
- 错误：`40020`、`40021`、`40022`、`40301`、`40302`、`40400`、`40510`（directory 需走 `folder.move`）、`40920`。

**`file.copy`**（O3-M、O4-M、O8-M、O9-M）
- REST `COPY /vault/{path}`（头 `Destination`、`Allow-Overwrite`）；MCP `vault_copy { vault?, path: string, destination: string, allowOverwrite?: boolean }` → `{ message: "OK", sourcePath, newPath }`；REST `204` + `Content-Location`。
- 错误：同 `file.move`（无 `allowBrokenLinks`）。

**`file.delete`**（O3-D、O4-D、O8-D、O9-D、O7-D）
- REST `DELETE /vault/{path}?permanent=&confirm=`；MCP `vault_delete { vault?, path: string, permanent?: boolean (默认 false), confirm?: string }`。
- 默认移入 `.trash`（冲突后缀 ` 1`、` 2`…，上游 `vault.js:41-47`）；`permanent=true` 必须 `confirm` = 规范化 `path`（`40092`/`40093`），否则硬删。`/active` 别名的 `path` 取解析后的活动文件路径（§6.3.1）。
- 返回 REST `204`（上游）；MCP `{ message: "OK" }`。删除后原路径 `40400`；悬空入链在 `unresolvedLinks` 可见（O7-D）。
- 错误：`40021`、`40301`、`40302`、`40400`、`40092`、`40093`、`40500`（对目标节段删除，用 patch delete）。

**`search.structured`**（O3-Q、O5-Q、O6-Q、O7-Q）——上游 `POST /search`
- REST `POST /search?pathPrefix=&limit=&offset=`，`Content-Type` 为 `application/vnd.olrapi.jsonlogic+json` 或 `application/json`；MCP `search_query { vault?, query: object, pathPrefix?: string, limit?: int(1..1000, 默认 200), offset?: int(≥0) }`。
- 上下文对象：`{ path, tags, frontmatter, stat, content?, links, backlinks, unresolvedLinks }`（`content` 仅在查询串包含 `"content"` 时加载，上游行为）。可查：`frontmatter.<key>`（O5-Q）、`tags`（O6-Q）、`links`/`backlinks`（O7-Q）、`path` 等。
- REST 返回上游数组 `[{ filename, result }]`，按 `filename` 升序；MCP `structuredContent` 包装为 `{ items: [...] }`（`content[0].text` 为同一 JSON），分页元数据走头/`_meta.pagination`。
- 请求体必须是 JSON 对象；JSON 解析失败或非对象（数组、标量、空体）→ `400` `40094 INVALID_JSON`，不得静默返回 `[]`。
- 错误：`40070`、`40012`、`40015`、`40021`、`40302`、`40091`、`40094`。

### 6.4 O4 Attachment

**`attachment.read`**（O4-R、O4-E）
- REST `GET /vault/{path}` → 原始字节，`Content-Type` 由上游 `mime.js` 查表（`+ charset` 视 mime）；`HEAD` 返回 `Content-Length`/`Content-Type`/`Last-Modified`。
- MCP `vault_read_binary { vault?, path: string }` → `{ path, mimeType, size, encoding: "base64", content }`（≤1 MiB；超限 `41310`，`details.limitBytes: 1048576`，`hint: "Use REST GET /vault/{path}"`）。
- 错误：`40021`、`40302`、`40400`、`41310`、`50020`（UTF-8 校验等）。

**`attachment.search`**（O4-Q）
- REST `POST /search/files`，body `{ query: string, pathPrefix?: string, extensions?: string[], includeDirectories?: boolean (默认 false), limit?: int(1..500, 默认 100), offset?: int(≥0, 默认 0) }`；MCP `attachment_search { vault?, query, pathPrefix?, extensions?, includeDirectories?, limit?, offset? }`。
- `query`：按文件名/完整相对路径大小写不敏感子串匹配（空串列出全部）；`extensions` 形如 `["png","pdf"]`（不带点，大小写不敏感）。过滤 `.obsidian`、`.trash`、`.git`、`node_modules`。
- 返回 `{ items: [{ path, name, ext, type: "file"|"folder", size, mtime }], total, limit, offset, hasMore }`，按 `path` 升序。
- 错误：`40021`、`40302`、`40091`。

**`attachment.write`**（O4-W）
- REST `PUT /vault/{path}`（任意 `Content-Type`，含 `application/octet-stream`，父目录自动创建；`POST /vault/{path}` 追加仅支持 `text/*`（上游 `40010`），二进制追加不在 v1）；MCP `vault_write_binary { vault?, path: string, content: base64 string }` → `{ message: "OK", size }`（≤1 MiB；超限 `41310` + `hint: "Use REST PUT /vault/{path}"`）。
- REST `204` + `Content-Location`。写前校验路径门；`.obsidian` 白名单二进制不适用（白名单仅 JSON 文本）。
- 错误：`40021`、`40301`、`40302`、`40091`（非法 base64）、`40510`、`41310`（N1：非法 base64 只归 `40091`，不再列 `40094`）。

### 6.5 O5 Property

**`property.list`**（O5-R）
- REST `GET /properties?path=`；MCP `property_list { vault?, path: string }`。
- 返回 `{ path, properties: { <key>: <value> }, keys: string[], types: { <key>: string }|null }`（`types` 读 `.obsidian/types.json`，不存在则 `null`）。`path` 必须 `.md`。
- 错误：`40021`、`40302`、`40400`、`40005`、`40091`。

**`property.set`**（O5-W、O5-E）
- REST `PUT /properties?path=`，body `{ key: string, value: any, ifMatch?: string }`；MCP `property_set { vault?, path, key, value, ifMatch? }`。
- 语义：设置/更新一个 frontmatter 键（存在替换、不存在插入），只改 frontmatter，正文与其余键逐字节保留；`value` 支持 `string|number|boolean|array|object`（`null` 拒绝 `40091`）；YAML 序列化用上游 `dumpYaml`；`ifMatch` 不匹配 → `40930`。
- 返回 `{ ok: true, path, key, value, version }`（`version` 为新文档版本）。
- 错误：`40021`、`40301`、`40302`、`40400`、`40005`、`40091`、`40930`。

**`property.add`**（O5-W）
- REST `POST /properties?path=`，body `{ key: string, value: any, ifMatch?: string }`；MCP `property_add { vault?, path, key, value, ifMatch? }`。
- 语义：仅当键不存在时插入；键已存在 → `409 40900`（`details.reason: "frontmatter_key_collision"`）。
- 返回 `{ ok: true, path, key, value, version }`。
- 错误：同 `property.set` + `40900`。

**`property.delete`**（O5-D）
- REST `DELETE /properties?path=&key=`，可选头 `If-Match: <version>`（或 `?ifMatch=`；CORS 允许头已含 `If-Match`，§1.6）；MCP `property_delete { vault?, path, key, ifMatch? }`（N2）。
- 语义：删除一个 frontmatter 键；键不存在 → `404 40400`（`details: {path, key}`）；`ifMatch` 不匹配 → `40930` 且文件不变。
- 返回 `{ ok: true, path, key, deleted: true, version }`。
- 错误：`40021`、`40301`、`40302`、`40400`、`40930`、`40005`。

**`property.types.get`**（O5-X）
- REST `GET /properties/types`；MCP `property_types_get { vault? }`。
- 返回 `{ types: { <property>: <type> }, exists: boolean }`（`.obsidian/types.json` 的 `types` 对象；文件不存在 → `{types:{}, exists:false}`）。
- 错误：`40302`、`50020`（现有 `types.json` 不是合法 JSON 时，作为文件操作失败返回，`details.reason: "existing_file_invalid"`）。

**`property.types.set`**（O5-X）
- REST `PUT /properties/types`，body `{ types: { <property>: string } }`；MCP `property_types_set { vault?, types }`。
- 校验：`types` 为纯对象且值均为非空字符串，否则 `40091`；整文件替换 `{ "types": ... }`；config 写守护（备份到 `backups/config/types.json/`）；返回 `{ ok: true, types, backup, needsReload: true }`（Q7）。
- 错误：`40301`、`40302`、`40091`、`41310`、`50050`。

### 6.6 O6 Tag

**`tag.list`**（O6-R）
- REST `GET /tags/?limit=&offset=`；MCP `tag_list { vault?, limit?: int(1..5000, 默认 1000), offset?: int(≥0) }`。
- 返回 `{ tags: [{ name, count }] }`（含层级父标签，按 `name` 升序；上游形状）；分页元数据走头/`_meta.pagination`。笔记级 tags 由 `note.read` 的 `tags` 字段提供（去重）。
- 错误：`40091`。

**`tag.add`**（O6-W）
- REST `POST /tags?path=`，body `{ tags: string[], position?: "frontmatter"|"inline"|"both" (默认 "both") }`；MCP `tag_add { vault?, path, tags, position? }`。
- 标签语法：可带一个前导 `#`（自动去掉）；规范化后须匹配 `^[\p{L}\p{N}_][\p{L}\p{N}_/-]*$` 且非全数字；非法 → `40096`（`details.kind: "tag"`）。`tags` 1..100 个。
- 位置语义：`frontmatter` → 只写 frontmatter `tags`；`inline` → 只在正文末尾追加 `#tag`（必要时补换行；代码块/行内代码内不写）；`both` → 写 frontmatter（规范位置），任一位置已存在即跳过。幂等。
- 返回 `{ ok: true, path, position, changed: string[], unchanged: string[], tags: string[] }`（`tags` 为操作后该笔记去重标签集）。
- 错误：`40021`、`40301`、`40302`、`40400`、`40096`、`40091`、`40005`。

**`tag.remove`**（O6-D、O6-W）
- REST `POST /tags/remove?path=`，body `{ tags: string[], position?: "frontmatter"|"inline"|"both" (默认 "both") }`；MCP `tag_remove { vault?, path, tags, position? }`。
- 位置语义：`frontmatter` → 仅从 frontmatter tags（数组或逗号/空格分隔字符串、`tag` 单数键）移除；`inline` → 仅删正文中（代码块外）匹配的 `#tag`（连同前导分隔空白，不破坏行结构）；`both` → 两处都删。幂等。
- 返回 `{ ok: true, path, position, changed: string[], absent: string[], tags: string[] }`。
- 错误：同 `tag.add`。

**`tag.export`**（O6-E）
- REST `GET /tags/export?format=json|csv`（默认 `json`）；`json` → `application/json { tags: [{ name, count }], exportedAt }`；`csv` → `text/csv; charset=utf-8`，头 `name,count`（RFC 4180 转义），`Content-Disposition: attachment; filename="tags-<vault>.csv"`。
- MCP `tag_export { vault?, format?: "json"|"csv" }` → `json`: `{ format:"json", tags, exportedAt }`；`csv`: `{ format:"csv", content, rowCount }`。
- 上限：标签数 >10000 → `41310`（`details.limitItems: 10000`，`hint` 用 `tag_list` 分页）。
- 错误：`40302`、`40091`、`41310`。

### 6.7 O7 Link / Graph

**`link.list`**（O7-R）
- REST `GET /graph/links?path=`；MCP `link_list { vault?, path }`。
- 返回 `{ path, links: string[], backlinks: string[], unresolvedLinks: string[] }`（与 `note.read` 元数据同源；`path` 必须 `.md`）。
- 错误：`40021`、`40302`、`40400`、`40091`。

**`graph.query`**（O7-Q）
- REST `POST /graph/query`，body 按 `mode` 判别；MCP `graph_query { vault?, mode, ... }`。全部只读、服务端计算（不依赖桥）。
- 模式与参数/返回：

| mode | 参数 | 返回 |
|---|---|---|
| `neighbors` | `path: string`（.md）, `depth?: int(1..3, 默认 1)`, `direction?: "both"\|"in"\|"out"`（默认 both） | `{ mode, root, nodes: [{ path, distance }], edges: [{ from, to }] }` |
| `traverse` | `start: string`, `depth?: int(1..6, 默认 2)`, `direction?`, `limit?: int(1..5000, 默认 500)` | `{ mode, start, nodes, edges, total, truncated }` |
| `path` | `from: string`, `to: string`, `maxDepth?: int(1..6, 默认 4)` | `{ mode, from, to, found: boolean, path: string[] }`（最短路径 BFS；`found:false` 时 `path:[]`） |
| `statistics` | — | `{ mode, notes, links, unresolvedLinks, orphanNotes, topBacklinked: [{path,count}] (前 10) }` |
| `tag-traverse` | `tag: string`, `depth?: int(1..3, 默认 1)` | `{ mode, tag, notes: string[], edges: [{from,to}] }`（带该标签的笔记及其间链接） |

- 图基于 vault 内 `.md`（过滤 `.obsidian`、`.trash`、`.git`、`node_modules`）；节点总数上限 5000（超限 `truncated:true`）。
- 错误：`40021`、`40302`、`40400`（起点/端点不存在）、`40091`（未知 mode/参数非法）。

**`link.broken`**（O7-E）
- REST `GET /graph/broken-links?pathPrefix=&limit=&offset=`；MCP `link_broken { vault?, pathPrefix?, limit?: int(1..5000, 默认 500), offset?: int(≥0) }`。
- 返回 `{ items: [{ source, target }], total, limit, offset, hasMore }`（vault 内所有未解析链接；按 `source`、`target` 升序；`pathPrefix` 过滤 source）。
- 错误：`40021`、`40302`、`40091`。

（O7-W 的“经 patch 插入/更新/删除链接”见 `note.patch`；O7-W/O7-M 的批量重写见 `file.move`/`folder.move`；O7-D 的悬空链接由 `note.patch` 与 `file.delete` 自动反映到 `unresolvedLinks`。）

### 6.8 O8 Canvas

**`canvas.read`**（O8-R）
- REST `GET /canvas?path=`；MCP `canvas_read { vault?, path }`（`path` 必须 `.canvas`）。
- 返回 `{ path, content: <原始文本>, stat: { ctime, mtime, size } }`（`content` 与磁盘逐字节一致，UTF-8）。
- 错误：`40021`、`40302`、`40400`、`40091`、`41310`（>5 MiB）。

**`canvas.write`**（O8-W）
- REST `PUT /canvas?path=`，`Content-Type: application/json`，body 为 JSON Canvas 文档（任意合法 JSON 对象；解析失败 → `40094`，不覆盖旧文件）；MCP `canvas_write { vault?, path, content: object }`。
- 语义：创建/覆盖 `.canvas`（父目录自动创建；原子写）；写入只校验 JSON 合法性与顶层为对象，**不做**完整 JSON Canvas 结构校验（结构校验用 `canvas.validate`，调用方需要严格校验时先验后写）。返回 `{ ok: true, path, bytes, version }`。
- 错误：`40021`、`40301`、`40302`、`40094`、`40091`（path 非 `.canvas`）、`41310`。

**`canvas.validate`**（O8-E）
- REST `POST /canvas/validate`，body `{ path?: string, content?: string|object }`（二选一）；MCP `canvas_validate { vault?, path?, content? }`。
- 结构规则（JSON Canvas 1.0）：顶层对象；`nodes` 数组；`edges` 数组；每个 node 有唯一字符串 `id`、`type ∈ {text,file,link,group}`（未知类型 → warning `unknown_node_type`）；每个 edge 有唯一 `id`、`fromNode`/`toNode` 指向存在的 node、`fromSide`/`toSide ∈ {top,right,bottom,left}`（可缺省）；`x`/`y`/`width`/`height` 为数字（如存在）。
- 返回 `{ valid: boolean, nodeCount, edgeCount, errors: [{ code, path, message }], warnings: [{ code, path, message }] }`（JSON 合法但结构非法 → `200 valid:false`；`content` 为不可解析字符串 → `40094`）。
- 错误：`40021`、`40302`、`40400`（path 不存在）、`40094`、`40091`。

### 6.9 O9 Base

**`base.list`**（O9-R）
- REST `GET /bases?limit=&offset=`；MCP `base_list { vault?, limit?: int(1..500, 默认 100), offset?: int(≥0) }`。
- 返回 `{ items: [{ path, name, views: [{ name, type? }], valid: boolean, parseError?: string }], total, limit, offset, hasMore }`（扫描 vault 内 `.base`，`path` 升序；坏 YAML 的文件也列出并置 `valid:false`，不使整表失败）。
- 错误：`40091`。

**`base.read`**（O9-R）
- REST `GET /base?path=`；MCP `base_read { vault?, path }`（`.base`）。
- 返回 `{ path, raw, parsed: object|null, views: [{ name, type? }], valid: boolean, warnings: [], stat }`（`parsed` 为 YAML 解析结果；无效 YAML 时 `valid:false, parsed:null`）。
- 错误：`40021`、`40302`、`40400`、`40091`。

**`base.query`**（O9-Q）——桥依赖
- REST `POST /base/query?path=`，body `{ view?: string, limit?: int(1..1000, 默认 100), offset?: int(≥0, 默认 0) }`；MCP `base_query { vault?, path, view?, limit?, offset? }`。
- `view` 缺省取文件中第一个 view；不存在 → `40400`（`details.view`）。经 companion Bases 运行时查询（与 Obsidian 打开同一视图一致）。
- 返回 `{ path, view, columns: [{ key, label? }], rows: [{ <key>: value }], total: int|null, limit, offset, hasMore }`（`total` 运行时不可得时为 `null`）。
- 错误：`40021`、`40302`、`40400`、`50301`、`50401`、`50303`（Bases 运行时不可用）、`40091`。

**`base.create`**（O9-W）
- REST `POST /bases`，body `{ path: string, content: string (YAML), overwrite?: boolean (默认 false) }`；MCP `base_create { vault?, path, content, overwrite? }`。
- 校验：`path` 须以 `.base` 结尾（`40091`）；`content` 须为合法 YAML（上游 `yaml.js` 解析失败 → `40095`，不落盘）；已存在且未 `overwrite` → `409 40920`。
- 属性引用告警：扫描 `views[].order`、`views[].sort[].property`、`views[].groupBy.property`、顶层 `properties` 中引用的属性名，排除 `file.*` 内建与 `formulas` 定义；在 vault 内任何 `.md` 的 frontmatter 键中都不存在的 → `warnings:[{code:"unknown_property", property, location}]`（不阻断创建）。
- 返回 `201`（新建）/`200`（overwrite）`{ ok: true, path, views, warnings, created: boolean }`。更新走文件级 `note.write`（`PUT /vault/{path}`）。
- 错误：`40021`、`40301`、`40302`、`40095`、`40920`、`40091`。

**`base.export`**（O9-E）——桥依赖
- REST `GET /base/export?path=&view=&format=csv|json|markdown&limit=&offset=`（`format` 默认 `csv`；`limit` 默认 5000 最大 20000）；`csv` → `text/csv; charset=utf-8` + `Content-Disposition`；`json` → `application/json { path, view, columns, rows, total, truncated }`；`markdown` → `text/markdown` 表格。
- MCP `base_export { vault?, path, view?, format?, limit?, offset? }` → `{ format, content?: string, columns?, rows?, rowCount, truncated }`。
- 错误：`40021`、`40302`、`40400`、`50301`、`50401`、`41310`。

**`base.validate`**（O9-E）
- REST `POST /base/validate`，body `{ path?: string, content?: string }`（二选一）；MCP `base_validate { vault?, path?, content? }`。
- 返回 `{ valid: boolean, views: [{ name, type? }], errors: [{ code, message }], warnings: [{ code: "unknown_property", property, location }] }`（YAML 非法 → `200 valid:false`，`errors:[{code:"invalid_yaml"}]`；`path` 不存在 → `40400`）。
- 错误：`40021`、`40302`、`40400`、`40091`。

### 6.10 O10 Dataview（E2 适配器）

**`dataview.detect`**（O10-R、O13-X）——桥依赖
- REST `GET /dataview`；MCP `dataview_detect { vault? }`。
- 可用 → `200 { plugin: "dataview", installed: true, enabled: true, hasApi: true, version?: string }`。
- 未安装 → `503 50304 PLUGIN_NOT_INSTALLED`（`details.plugin: "dataview"`）；已装未启用/无 API → `503 50303 PLUGIN_NOT_ENABLED`；桥离线 → `50301`。
- 错误：`50301`、`50303`、`50304`、`50401`。

**`dataview.query`**（O10-Q、O10-E、O13-X）——桥依赖
- REST `POST /dataview/query`，body `{ query: string (DQL), format?: "json"|"table"|"list" (默认 "json") }`；MCP `dataview_query { vault?, query, format? }`。
- 校验：`query` 非空且 ≤16 KiB（`40091`）；companion 调 `app.plugins.plugins.dataview.api.query(dql)`；DQL 语法/运行时错误 → `40091`（`details.reason: "invalid_dql"`）。无结果 → `200` 空集（非错误）。
- 结果规范化（companion 转 JSON 安全值）：Dataview `DateTime` → ISO 8601 UTC 字符串；`Link` → `{ path, display?, subpath? }`；`Duration` → 字符串；数组/对象递归；循环引用 → `"[Circular]"`；`null`/`undefined` → `null`。
- 返回：
  - `format:"json"` → `{ format: "json", type: "table"|"list"|"unknown", headers?: string[], rows?: any[][], values?: any[], rowCount, truncated: boolean }`；
  - `format:"table"` → `{ format: "table", content: "<Markdown 表格>", rowCount, truncated }`；
  - `format:"list"` → `{ format: "list", content: "<Markdown 列表>", rowCount, truncated }`。
- 行上限 10000（超限截断并 `truncated:true`，`hint` 收窄查询）。
- 错误：`40091`、`50301`、`50303`、`50304`、`50401`。

### 6.11 O11 Obsidian Plugin

**`plugin.list`**（O11-R、O13-R）——桥依赖
- REST `GET /plugins?limit=&offset=`；MCP `plugin_list { vault?, limit?: int(1..500, 默认 200), offset?: int(≥0) }`。
- 返回 `{ items: [{ id, name, version, author?, enabled, hasApi, isCore, isDesktopOnly? }], total, limit, offset, hasMore }`（核心插件 + 已安装社区插件，`id` 升序；`hasApi = !!(app.plugins.plugins[id])`，Dataview 启用时 `true`）。
- 错误：`50301`、`50401`、`40091`。

**`plugin.enable`**（O11-W）
- REST `POST /plugins/{id}/enable`；MCP `plugin_enable { vault?, id }`。
- `id` 语法 `^[a-z0-9][a-z0-9-_]*$`（`40096`，`kind: "plugin_id"`）。核心插件 id（在 `core-plugins.json` 中）→ `40091`（`reason: "core_plugin_use_config"`，改用 `plugin.config.set file=core-plugins.json`）。
- 在线：companion 调 `app.plugins.enablePlugin(id)`（Obsidian 持久化 `community-plugins.json`）；已知插件未知/不存在 → `40403`。返回 `{ ok: true, id, enabled: true, needsReload: false, already: boolean }`。
- 离线：经 config 写守护更新 `.obsidian/community-plugins.json`（备份 + JSON 校验），返回 `{ ok: true, id, enabled: true, needsReload: true, already: boolean }`。`already:true` 表示原本已启用（幂等）。
- 错误：`40301`、`40302`、`40403`、`40096`、`40091`、`50050`。

**`plugin.disable`**（O11-W）
- REST `POST /plugins/{id}/disable`；MCP `plugin_disable { vault?, id }`。对称：在线 `app.plugins.disablePlugin(id)`；离线写 `community-plugins.json` 移除；返回 `{ ok, id, enabled:false, needsReload, already }`。
- 错误：同 `plugin.enable`。

**`plugin.settings.get`**（O11-W）
- REST `GET /plugins/{id}/settings`；MCP `plugin_settings_get { vault?, id }`。
- 插件存在性以磁盘 `.obsidian/plugins/<id>/manifest.json` 判定（离线可用；未知 → `40403`）。
- 返回 `{ id, exists: boolean, valid: boolean, settings: object|null }`（`data.json` 不存在 → `exists:false, settings:null, valid:true`；存在但非 JSON 对象 → `valid:false, settings:null`）。
- 错误：`40302`、`40403`、`40096`、`41310`（>1 MiB）。

**`plugin.settings.set`**（O11-W）
- REST `PUT /plugins/{id}/settings`，body `{ settings: object, merge?: boolean (默认 true) }`；MCP `plugin_settings_set { vault?, id, settings, merge? }`。
- 语义：`merge:true` 对现有 `data.json` 顶层键浅合并（`null` 值删除该键）；`merge:false` 整文件替换。写入前：现有文件（若有）原始字节快照到 `backups/plugins/<id>/<backupId>.json`（失败 → `50050`，不写）；原子写；Q7 → `needsReload:true`。体 ≤1 MiB。
- 返回 `{ ok: true, id, path: ".obsidian/plugins/<id>/data.json", backup: "<backupId>"|null, settings: <新对象>, needsReload: true }`。
- 错误：`40301`、`40302`、`40403`、`40094`、`40091`、`41310`、`50050`。

**`plugin.config.get`**（O11-W）
- REST `GET /plugins/config?file=`；MCP `plugin_config_get { vault?, file }`。
- `file` 白名单枚举：`community-plugins.json`、`core-plugins.json`、`appearance.json`、`types.json`；其他 → `40302`（`obsidian_not_whitelisted`）。
- 返回 `{ file, exists: boolean, valid: boolean, config: any|null }`。
- 错误：`40302`、`40091`、`41310`。

**`plugin.config.set`**（O11-W）
- REST `PUT /plugins/config?file=`，body `{ config: any, merge?: boolean (默认 false) }`；MCP `plugin_config_set { vault?, file, config, merge? }`。
- 白名单同 `plugin.config.get`；`merge:true` 仅在现有与传入均为纯对象时浅合并（`null` 删键），否则整替换；写前备份 + 原子写 + `needsReload:true`；体 ≤1 MiB。
- 返回 `{ ok: true, file, backup: "<backupId>"|null, config, needsReload: true }`。
- 错误：`40301`、`40302`、`40094`、`40091`、`41310`、`50050`。

**`plugin.backup.list`**（O11-E）
- REST `GET /plugins/backups?target=&limit=&offset=`；MCP `plugin_backup_list { vault?, target, limit?: int(1..200, 默认 50), offset?: int(≥0) }`。
- `target`：插件 id（对应 `backups/plugins/<id>/`）或四个配置文件名之一（对应 `backups/config/<file>/`）；配置文件名不在白名单 → `40302`；插件不存在/无备份目录 → `40403`（`details.reason: "unknown_target"`）。
- 返回 `{ target, items: [{ backupId, createdAt, bytes }], total, limit, offset, hasMore }`（`createdAt` 降序）。
- 错误：`40302`、`40403`、`40091`。

**`plugin.backup.restore`**（O11-E）
- REST `POST /plugins/backups/restore`，body `{ target, backupId }`；MCP `plugin_backup_restore { vault?, target, backupId }`。
- 语义：读取备份原始字节 → 校验是合法 JSON（非法 → `40094`，不动现文件）→ 将现文件（若存在）快照为新备份 → 原子写入备份原始字节（逐字节一致，AC-O11E）→ `needsReload:true`。
- 返回 `{ ok: true, target, restoredFrom: backupId, snapshot: "<backupId>"|null, needsReload: true }`。
- 错误：`40301`、`40302`、`40400`（`backupId` 不存在）、`40403`、`40094`、`50050`。

### 6.12 O12 Command（E4）

**`command.list`**（O12-R）——桥依赖
- REST `GET /commands/?limit=&offset=`；MCP `command_list { vault?, limit?: int(1..2000, 默认 500), offset?: int(≥0) }`。
- 返回 `{ commands: [{ id, name }] }`（`name` 升序，上游形状）；分页元数据走头/`_meta.pagination`。离线 → `50301`（AC-O12R：明确错误码，非 500）。
- 错误：`50301`、`50401`、`40091`。

**`command.execute`**（O12-X）——桥依赖
- REST `POST /commands/{commandId}/`；MCP `command_execute { vault?, commandId }`。
- 门：`readOnly` → `40301`；`config.commandAllowlist` 不含 `commandId` → `403 40304`（`details: {commandId}`）；白名单默认为空（fail-closed）。桥离线 → `50301`；commandId 不存在 → `40400`（`details.commandId`）。
- 交互检测：companion 执行时捕获需要用户交互的命令（打开模态框/输入提示；移植 A 的 `awaitingUserInteraction` 语义），仍返回结果并标记。
- 返回（**M3 / D-C4 评审结论**：保留上游 `204`，附加信息走响应头，与 §1.5 一致）：REST `POST /commands/{commandId}/` → `204 No Content` + 响应头 `X-Awaiting-User-Interaction: true|false`（同时 `Access-Control-Expose-Headers` 暴露，§1.6）；MCP `command_execute` → `{ message: "OK", commandId, awaitingUserInteraction: boolean }`。AC-O12X 经 MCP 字段与 REST 头验收。
- 超时 15s → `504 50401`。
- 错误：`40301`、`40304`、`40400`、`50301`、`50401`。

### 6.13 O13 Plugin API / Extension（E2/E3 契约见 §9）

**`extension.list`**（O13-R、O13-Q）
- REST `GET /extensions`；MCP `extension_list { vault? }`。
- 返回 `{ extensions: [{ vaultId, id, name, routes: [{ path, method, authenticated }], mcpTools: string[] }] }`（按当前解析 vault 过滤；上游 `ExtensionBridge.summary()` 形状）。
- 错误：`40401`、`40097`。

**`capability.list`**（O13-E、O13-Q）
- REST `GET /capabilities`；MCP `capabilities_list { vault? }`。
- 返回：
  ```json
  {
    "apiVersion": "1",
    "plugin": { "id": "local-rest-api", "version": "<bundle version>" },
    "vault": "<resolved vault id>",
    "policy": { "readOnly": false, "allowVaultDelete": false, "confirmDestructive": true, "adminEnabled": true, "allowPublicRoutes": false },
    "coreOps": [
      { "op": "folder.create", "cells": ["O2-W"], "mutating": true, "confirmGate": false, "mcpDestructiveHint": true,
        "rest": { "method": "POST", "path": "/folders" }, "mcp": "folder_create" }
    ],
    "adapters": [
      { "id": "dataview", "name": "Dataview", "sourcePlugin": "dataview", "available": true,
        "unavailableReason": null,
        "operations": [
          { "op": "dataview.detect", "cells": ["O10-R","O13-X"], "mutating": false, "confirmGate": false, "mcpDestructiveHint": false,
            "rest": { "method": "GET", "path": "/dataview" }, "mcp": "dataview_detect" },
          { "op": "dataview.query", "cells": ["O10-Q","O10-E","O13-X"], "mutating": false, "confirmGate": false, "mcpDestructiveHint": false,
            "rest": { "method": "POST", "path": "/dataview/query" }, "mcp": "dataview_query" }
        ] }
    ],
    "extensions": [ /* 同 extension.list，按 vault 过滤 */ ]
  }
  ```
- `coreOps` 不含动态 `extension.route`/`extension.tool`；`adapters[].available=false` 时 `unavailableReason ∈ {"bridge_offline","plugin_not_installed","plugin_not_enabled"}`。`audit.read` 的 `cells` 为 `[]`（非矩阵格）。完整 op 表与 §5 一致（同一份 catalog 生成，由契约测试断言一致，架构 D2；字段命名统一 camelCase，M5）。
- 错误：`40401`、`40097`。

**`extension.route`**（O13-X，动态）
- `{METHOD} {BASE}{registeredPath}`（ExtensionBridge `addRoute` 注册；相对于 `BASE`，不占用 §1.1 保留前缀）。
- 门：Bearer 鉴权（`addPublicRoute` 默认 `40305`）；只读模式默认 `40301`（§3.1）；审计记录 `extensionId` + 路由，不记录 body；超时 15s → `50401`；未匹配 → `40400`。响应由扩展 handler 决定（status/headers/body 原样透传，上游 `extensionResponse`）。

**`extension.tool`**（O13-X，动态）
- MCP 工具名 = 扩展经 `addMcpTool(name, description, zodSchema, cb, annotations)` 注册的名字，并入 `tools/list`（核心工具优先，同名去重——上游行为）。
- 门：Bearer；只读模式下仅 `annotations.readOnlyHint === true` 放行（否则 `40301`）；审计记 `extensionId` + 工具名，不记参数；超时 15s → `50401`；未知名 → `40400`。结果原样透传。

### 6.14 O14 Ignis Server（回环白名单适配器）

全部经 `lib/admin.js` 固定回环表（`127.0.0.1:${ctx.config.port}`，`Host` 沿用入站头）；`admin.enabled=false` → `40306`；回环不可达 → `50302`；超时 → `50402`。无通用转发函数。

**`server.settings.get`**（O14-R）
- REST `GET /server/settings`；MCP `server_settings_get { vault? }`。
- 返回 `{ settings: { proxyMode, tabTitle, contentCacheBytes, inputCacheBytes, inputCacheTtlMs, writeCoalesceMs, maxBodyBytes, proxyAllowlist, directFetchHosts, trustedVaults, ignoreRules } }`——**仅** PRD 白名单键；不含 `allowedHosts`、`wsOrigins`、`proxyAllowPrivate`（env-only）与 `ignoreSuggestions`。
- 错误：`40306`、`50302`、`50402`。

**`server.plugins.list`**（O14-R）
- REST `GET /server/plugins?limit=&offset=`；MCP `server_plugins_list { vault?, limit?: int(1..500, 默认 100), offset?: int(≥0) }`。
- 返回 `{ items: [{ id, name, description, hasBundledPlugin, bundledPluginId, enabledVaults, loaded }], total, limit, offset, hasMore }`（来自 Ignis `GET /api/plugins`，`id` 升序）。
- 错误：`40306`、`50302`、`50402`。

**`server.settings.update`**（O14-W、O14-E）
- REST `PATCH /server/settings`；MCP `server_settings_update { vault?, settings: object }`。
- 参数：`settings` 为白名单键的子集；未知键 → `40091`（`details.unknownKeys`）。**先在插件内全量校验**（规则同 R2 `routes/settings.js:51-177`）：`proxyMode ∈ {any,allowlist,disabled}`；`tabTitle ∈ {note-vault,vault,note}`；数值键为非负整数，`maxBodyBytes ∈ 1..524288000`，`writeCoalesceMs ∈ 0..60000`；列表键为去空白后的非空字符串数组；`trustedVaults` 只能含已知 vault；`ignoreRules`：≤64 组、每组 `patterns` 1..200 条、单 pattern ≤256 字符、`**` ≤3 次、可编译为 gitignore 规则。任一不合法 → `40091`（`details: {field, reason}`），**不发回环请求、不部分生效**。
- 透传 Ignis `POST /api/settings`（仅已校验字段）；返回 `{ ok: true, settings: <生效后的白名单键> }`。
- 错误：`40301`、`40306`、`40091`、`50302`、`50402`。

**`server.plugins.enable`**（O14-W）
- REST `POST /server/plugins/{id}/enable?vault=<vault>`（`vault` 省略 → 解析值）；MCP `server_plugin_enable { vault?: string, id: string }`。
- 目标 vault：`?vault=` / MCP `vault` 直接指定要为其启用插件的 vault，**不要求**它已在本插件的启用列表内（否则新 vault 永远无法启用）；名称非法或 Ignis 中不存在 → `40401`。省略时按 §1.3 解析。
- 预检插件存在（其余 `server.plugins.list` 结果 → 否则 `40403`）；转发 Ignis `POST /api/plugins/{id}/enable {vault}`；返回 `{ ok: true, id, vault, enabled: true }`。
- 错误：`40301`、`40306`、`40403`、`40401`、`50302`、`50402`。

**`server.plugins.disable`**（O14-W）
- REST `POST /server/plugins/{id}/disable?vault=<vault>`；MCP `server_plugin_disable { vault?: string, id: string }` → `{ ok: true, id, vault, enabled: false }`。目标 vault 语义同 enable（省略 → §1.3 解析）。
- 错误：同 enable（含 `50402`）。

### 6.15 O15 Trash

`.trash/**` 是本模块保留区；`trash.list`/`find`/`export` 只读，`restore`/`purge` 写。条目扫描包含文件与目录节点（被删目录及其子项各为一条；恢复目录用其目录条目）。`originalPath` 推导：`trashPath` 去掉 `.trash/`，若基名匹配 `<stem> <n><ext>`（n≥1，上游冲突后缀）则尝试还原为 `<stem><ext>`——**best-effort 启发式（无 manifest），已知限制**（D-C11：AC-O15R 覆盖普通名与 ` 1` 冲突后缀两类用例；歧义时调用方用 `trash.restore` 的显式 `destination` 兜底，`trash.list` 始终返回精确 `trashPath`）。

**`trash.list`**（O15-R）
- REST `GET /trash?limit=&offset=`；MCP `trash_list { vault?, limit?: int(1..500, 默认 100), offset?: int(≥0) }`。
- 返回 `{ items: [{ trashPath, originalPath, type: "file"|"folder", size, mtime }], total, limit, offset, hasMore }`（`trashPath` 升序；`size` 目录为递归总字节）。
- 错误：`40091`。

**`trash.find`**（O15-Q）
- REST `GET /trash/find?path=<originalPath>&limit=&offset=`；MCP `trash_find { vault?, path, limit?: int(1..500, 默认 100), offset?: int(≥0, 默认 0) }`。
- 返回 `{ items: [...], total, limit, offset, hasMore }`（与 `trash.list` 同形信封/N4；`originalPath == normalize(path)` 的条目，`trashPath` 升序）。
- 错误：`40021`、`40302`、`40091`。

**`trash.restore`**（O15-D）
- REST `POST /trash/restore`，body `{ trashPath: string, destination?: string, overwrite?: boolean (默认 false) }`；MCP `trash_restore { vault?, trashPath, destination?, overwrite? }`。
- `trashPath` 必须位于 `.trash/` 内且规范化后仍在 `.trash/`（越界 `40021`/`40302`）；条目不存在 → `40400`。`destination` 缺省为 `originalPath`（或显式指定，兜底启发式歧义），经 §3.2 路径门校验（不得落入 `.git`、`.obsidian` 非白名单、`.trash`、或被 deny）。目标已存在：未 `overwrite` → `409 40920`；`overwrite=true` 时先把现有目标移入 `.trash`（冲突后缀，仍可恢复，避免不可逆覆盖），返回 `displacedTo`。父目录自动创建。
- 返回 `{ ok: true, restoredTo, trashPath, displacedTo?: string }`。
- 错误：`40021`、`40301`、`40302`、`40400`、`40920`、`40091`。

**`trash.purge`**（O15-D）
- REST `POST /trash/purge`，body `{ trashPath?: string, all?: boolean, confirm: string }`；MCP `trash_purge { vault?, trashPath?, all?, confirm }`。
- 参数：`all=true` 或 `trashPath` 二选一（否则 `40091`）。确认：`all=true` → `confirm` 必须等于解析出的 vault id；单条 → `confirm` 必须等于规范化 `trashPath`；缺失 `40092`，不等 `40093`。条目不存在 → `40400`（单条）。不可恢复；审计 `confirmUsed:true`。
- 返回 `{ ok: true, purged: string[], count }`（单条不存在时 `40400`；重复清空 `all` 且已空 → `{ok:true, purged:[], count:0}` 幂等）。
- 错误：`40301`、`40092`、`40093`、`40091`、`40400`。

**`trash.export`**（O15-E）
- REST `GET /trash/export?format=json`（v1 仅 `json`；其他 → `40091`）→ `200 application/json`，`Content-Disposition: attachment; filename="trash-<vault>.json"`，体 `{ format: "json", vault, exportedAt, total, items: [...] }`（item 同 `trash.list`）。
- MCP `trash_export { vault? }` → 同体；超 5000 条 → `41310`（`details.limitItems: 5000`，`hint` 用 `trash_list` 分页）。
- 错误：`40091`、`41310`。

### 6.16 O16 UI / Workspace

**`ui.active_file`**（O16-R）——桥依赖
- REST `GET /ui/active`；MCP `active_file_get_path { vault? }` → `{ path: string|null }`（当前活动文件的 vault 相对路径；无活动文件 → `{path:null}`）。离线 → `50301`。
- 错误：`50301`、`50401`。

**`ui.render`**（O16-R）——桥依赖
- REST `GET /vault/{path}`、`GET /active/` 或 `GET /active/{target}`（`/active` 别名，§6.3.1），`Accept: text/html`；MCP `ui_render { vault?, path }`。
- 语义：在线经 companion `render.markdown`（Obsidian `MarkdownRenderer`）渲染；**离线按 AC-O16R 返回 `50301`（明确错误），不走上游 fallback HTML**。`path` 必须 `.md`（非 markdown → `40091`）。返回 REST `200 text/html`；MCP `{ path, html, renderer: "obsidian" }`。
- 注：上游 `routes.js:75` 调用 `service.renderHtml`，而 `service.js` 只定义 `renderMarkdown`（verified：`renderHtml` 未定义，上游该路径会 500）；DEV-152 补齐 `renderHtml` 并按本契约实现。
- 错误：`40021`、`40302`、`40400`、`50301`、`50401`、`40091`。

**`ui.open`**（O16-X）——桥依赖
- REST `POST /open/{path}?newLeaf=<bool>`（`newLeaf` 默认 `false`，上游）；MCP `open_file { vault?, path, newLeaf? }` → `{ message: "OK" }`。REST `204`。
- 门：`mutating:true` → 只读模式 `40301`；离线 `50301`；文件不存在 → `40400`。
- 错误：`40301`、`50301`、`50401`、`40400`。

### 6.17 横切：审计读取（G4）

**`audit.read`**（非矩阵格；`cells: []`，`ac: "AC-G4"`）
- REST `GET /audit?op=&vault=&phase=intent|result&outcome=attempt|ok|error&requestId=&from=<RFC3339>&to=<RFC3339>&format=json|jsonl&limit=&offset=`；MCP `audit_list { op?, vault?, phase?, outcome?, requestId?, from?, to?, limit?: int(1..1000, 默认 200), offset?: int(≥0) }`。
- 返回 `format=json`（默认）→ `{ items: [审计行...], total, limit, offset, hasMore }`（按时间倒序，新→旧）；`format=jsonl` → `application/x-ndjson`，每行一条（REST 专用）。
- 上限 `limit` 默认 200 最大 1000；读取跨当前与轮转文件。`audit.read` 自身不写读审计；`audit.enabled=false` 时返回 `{items:[], total:0}`。
- 错误：`40091`（时间/枚举非法）。

---

## 7. 与上游的差异清单（DEV-152 落入 FORK.md）

| # | 差异 | 依据 |
|---|---|---|
| 1 | 新写路径与门管道：只读、路径策略、确认门、审计、fail-closed；`/active/*` 写方法映射到同一批 op 与门（M1） | 架构 D3/D9 |
| 2 | `ifMatch` 在传输层单点映射 409/40930（lib 层保持 412，上游测试不变）；REST PATCH 与 MCP `vault_patch` 传输层测试 + FORK.md 记录 | AC-O3W、`tests/markdown.test.js:15`（D-C2 条件） |
| 3 | `DELETE ?permanent=true` 与 `trash.purge` 需 `confirm`；vault 删除默认禁用 | DEV-149 决策 4、架构 D3-5 |
| 4 | 公共扩展路由默认 40305 | DEV-149 决策 7 |
| 5 | 只读模式下扩展 route/tool fail-closed（tool 需 `readOnlyHint:true`） | G4（D-C6） |
| 6 | `Accept: text/html` 离线返回 50301（不再用 fallback HTML），并补齐上游缺失的 `renderHtml` | AC-O16R；上游 `routes.js:75` vs `service.js:22` |
| 7 | 新端点：`/vaults/{vault}`、`/folders*`、`/properties*`、`/graph*`、`/canvas*`、`/bases`、`/base*`、`/dataview*`、`/plugins*`、`/trash*`、`/server*`、`/extensions`、`/capabilities`、`/ui/active`、`/audit` | 本契约 §5 |
| 8 | MCP 新工具、错误改为结构化 JSON 文本、`_meta.pagination`；**上游 18 个工具注解原样保留**（§1.10），新工具注解由 `mutating` / `confirmGate` / `mcpDestructiveHint` 声明派生（M4）；**上游 18 个工具 `inputSchema` 附加式扩展**声明 §6 新增的可选参数（§1.10 注） | 本契约 §1.1/§1.4/§1.7/§1.10 |
| 9 | `folder.list` 等过滤 `.obsidian`/`.trash`/`.git`/`node_modules`；`note.write` 对 `.md` frontmatter 做 YAML 校验；`.obsidian` 通用写走 config 写守护（JSON 失败不落盘、旧字节备份、原子写、`X-Needs-Reload`）；`note.patch` 对 `.obsidian` 配置直接 `40091`；data.json 通用写备份落 `backups/plugins/<id>/`（D-C12 条件） | AC-O3E、§3.2 |
| 10 | `plugin.enable/disable` 在线经 companion、离线写盘；`plugin.list` 需桥 | §3.6、AC-O11W |
| 11 | 新增配置键 `commandAllowlist`（默认 `[]`，fail-closed；DEV-149 D9 未列） | D-C7；README（DEV-156）写开启方式 |

---

## 8. 覆盖矩阵（cell → op → REST/MCP → AC）

以下 73 个 v1 矩阵格 + 1 个负向格 `O14-X`（仅负向验收，无正向入口）逐格对应 PRD §8.2；不含 7 个 v2 行（`O5-M`、`O6-M`、`O8-Q`、`O9-X`、`O11-X`、`O11-M/D`、`O16-M`）。**D-C9 已确认（@void）**：§8.2 实点 **73 个 v1 格 / 72 个 v1 AC**（`AC-O6W` 覆盖 `O6-W` + `O6-D`）+ 1 负向 `AC-O14X`；PRD §15 / DEV-148 描述由 @wire 勘误，架构 §2.1 由 @index 在 RFC 落地。**缺任何一格 = 契约未通过**。契约测试断言（D-C1 条件）：§5 catalog 的 `cells` 覆盖全部 73 格，且所有 `cells` 值都属于这 73 格（无 v2、无负向、无横切）。

### O1 Vault

| 格 | AC | 入口 op | REST | MCP | 关键错误码 |
|---|---|---|---|---|---|
| O1-R | AC-O1R | `vault.list`, `vault.info` | `GET /vaults`, `GET /vaults/{vault}` | `vaults_list`, `vault_info` | 40096, 40401, 40306, 50302, 50402 |
| O1-W | AC-O1W | `vault.create` | `POST /vaults` | `vault_create` | 40096, 40922, 40306, 50302, 50402 |
| O1-M | AC-O1M | `vault.rename` | `POST /vaults/{vault}/rename` | `vault_rename` | 40096, 40401, 40922, 40306, 50302, 50402 |
| O1-D | AC-O1D | `vault.delete` | `DELETE /vaults/{vault}?confirm=` | `vault_remove` | 40303, 40092, 40093, 40306, 50302, 50402 |
| O1-X | AC-O1X | `vault.refresh` | `POST /vaults/{vault}/refresh` | `vault_refresh` | 40401, 42900, 40306, 50302, 50402 |
| O1-E | AC-O1E | `vault.export` | `GET /vaults/{vault}/export` | `vault_export` | 40096, 40401, 41310, 40306, 50302, 50402 |

### O2 Folder

| 格 | AC | 入口 op | REST | MCP | 关键错误码 |
|---|---|---|---|---|---|
| O2-R | AC-O2R | `folder.list`, `folder.tree`, `folder.stat` | `GET /vault/{path}`, `GET /folders/tree`, `GET /folders/stat` | `vault_list`, `folder_tree`, `folder_stat` | 40021, 40302, 40400 |
| O2-Q | AC-O2Q | `search.simple`（`pathPrefix`） | `POST /search/simple/?pathPrefix=` | `search_simple` | 40090, 40091 |
| O2-W | AC-O2W | `folder.create` | `POST /folders` | `folder_create` | 40021, 40302, 40920 |
| O2-M | AC-O2M | `folder.move`, `folder.copy` | `POST /folders/move`, `POST /folders/copy` | `folder_move`, `folder_copy` | 40400, 40920, 40302 |
| O2-D | AC-O2D | `folder.delete` | `DELETE /folders?path=` | `folder_delete` | 40921, 40092, 40093 |
| O2-E | AC-O2E | `folder.export` | `GET /folders/export` | `folder_export` | 40021, 40302, 40400, 40306, 50302, 50402 |

### O3 Note

| 格 | AC | 入口 op | REST | MCP | 关键错误码 |
|---|---|---|---|---|---|
| O3-R | AC-O3R | `note.read`, `note.document_map` | `GET /vault/{path}`（Accept 变体）；`/active` 别名 | `vault_read`, `vault_get_document_map` | 40400, 40402, 40005, 50301 |
| O3-Q | AC-O3Q | `search.simple`, `search.structured` | `POST /search/simple/`, `POST /search` | `search_simple`, `search_query` | 40090, 40070 |
| O3-W | AC-O3W | `note.write`, `note.append`, `note.patch` | `PUT/POST/PATCH /vault/{path}`；`/active` 别名 | `vault_write`, `vault_append`, `vault_patch` | 40005, 40900, 40930, 40402 |
| O3-M | AC-O3M | `file.move`, `file.copy` | `MOVE/COPY /vault/{path}` | `vault_move`, `vault_copy` | 40920, 40020, 40302 |
| O3-D | AC-O3D | `file.delete` | `DELETE /vault/{path}`；`/active` 别名 | `vault_delete` | 40400, 40092, 40093 |
| O3-E | AC-O3E | `note.read`（md/json/html）, `note.write`, `note.patch`（YAML 校验 + ifMatch） | `GET/PUT/PATCH /vault/{path}` | `vault_read`, `vault_write`, `vault_patch` | 40005, 40930 |

### O4 Attachment

| 格 | AC | 入口 op | REST | MCP | 关键错误码 |
|---|---|---|---|---|---|
| O4-R | AC-O4R | `attachment.read` | `GET/HEAD /vault/{path}` | `vault_read_binary` | 40400, 41310 |
| O4-Q | AC-O4Q | `attachment.search` | `POST /search/files` | `attachment_search` | 40091, 40302 |
| O4-W | AC-O4W | `attachment.write` | `PUT /vault/{path}` | `vault_write_binary` | 41310, 40302 |
| O4-M | AC-O4M | `file.move`, `file.copy` | `MOVE/COPY /vault/{path}` | `vault_move`, `vault_copy` | 40920 |
| O4-D | AC-O4D | `file.delete` | `DELETE /vault/{path}` | `vault_delete` | 40092, 40093 |
| O4-E | AC-O4E | `attachment.read`（MIME）, `vault.export`, `folder.export` | `GET /vault/{path}`, `GET /vaults/{vault}/export`, `GET /folders/export` | `vault_read_binary`, `vault_export`, `folder_export` | 40400, 41310, 40306, 50302, 50402 |

### O5 Property

| 格 | AC | 入口 op | REST | MCP | 关键错误码 |
|---|---|---|---|---|---|
| O5-R | AC-O5R | `property.list`, `note.read`, `note.document_map` | `GET /properties`, `GET /vault/{path}` | `property_list`, `vault_read`, `vault_get_document_map` | 40400, 40005 |
| O5-Q | AC-O5Q | `search.structured`（`frontmatter.<key>`） | `POST /search` | `search_query` | 40070 |
| O5-W | AC-O5W | `property.set`, `property.add` | `PUT/POST /properties` | `property_set`, `property_add` | 40900, 40930, 40005 |
| O5-D | AC-O5D | `property.delete` | `DELETE /properties` | `property_delete` | 40400, 40930 |
| O5-X | AC-O5X | `property.types.get`, `property.types.set` | `GET/PUT /properties/types` | `property_types_get`, `property_types_set` | 40302, 40091, 50050 |
| O5-E | AC-O5E | `note.write`, `note.patch`, `property.set`（YAML 校验） | `PUT/PATCH /vault/{path}`, `PUT /properties` | `vault_write`, `vault_patch`, `property_set` | 40005, 40091 |

### O6 Tag

| 格 | AC | 入口 op | REST | MCP | 关键错误码 |
|---|---|---|---|---|---|
| O6-R | AC-O6R | `tag.list`, `note.read` | `GET /tags/`, `GET /vault/{path}` | `tag_list`, `vault_read` | 40091 |
| O6-Q | AC-O6Q | `search.structured`（`tags`） | `POST /search` | `search_query` | 40070 |
| O6-W | AC-O6W | `tag.add`, `tag.remove` | `POST /tags`, `POST /tags/remove` | `tag_add`, `tag_remove` | 40096, 40400, 40005 |
| O6-D | AC-O6W | `tag.remove` | `POST /tags/remove` | `tag_remove` | 40096, 40400 |
| O6-E | AC-O6E | `tag.export` | `GET /tags/export` | `tag_export` | 40091, 41310 |

### O7 Link / Graph

| 格 | AC | 入口 op | REST | MCP | 关键错误码 |
|---|---|---|---|---|---|
| O7-R | AC-O7R | `link.list`, `note.read`, `note.document_map` | `GET /graph/links`, `GET /vault/{path}` | `link_list`, `vault_read`, `vault_get_document_map` | 40400, 40402 |
| O7-Q | AC-O7Q | `graph.query`, `search.structured` | `POST /graph/query`, `POST /search` | `graph_query`, `search_query` | 40091, 40400, 40070 |
| O7-W | AC-O7W | `note.patch`, `file.move`, `folder.move`（离线重写） | `PATCH /vault/{path}`, `MOVE /vault/{path}`, `POST /folders/move` | `vault_patch`, `vault_move`, `folder_move` | 40021, 40302, 40400 |
| O7-M | AC-O7M | `file.move`, `folder.move`（`allowBrokenLinks`） | `MOVE /vault/{path}`, `POST /folders/move` | `vault_move`, `folder_move` | 40920, 40302 |
| O7-D | AC-O7D | `note.patch`, `file.delete` | `PATCH/DELETE /vault/{path}` | `vault_patch`, `vault_delete` | 40400, 40930 |
| O7-E | AC-O7E | `link.broken` | `GET /graph/broken-links` | `link_broken` | 40021, 40302 |

### O8 Canvas

| 格 | AC | 入口 op | REST | MCP | 关键错误码 |
|---|---|---|---|---|---|
| O8-R | AC-O8R | `canvas.read` | `GET /canvas` | `canvas_read` | 40400, 40091, 41310 |
| O8-W | AC-O8W | `canvas.write` | `PUT /canvas` | `canvas_write` | 40094, 40091, 41310 |
| O8-M | AC-O8M | `file.move`, `file.copy` | `MOVE/COPY /vault/{path}` | `vault_move`, `vault_copy` | 40920 |
| O8-D | AC-O8D | `file.delete` | `DELETE /vault/{path}` | `vault_delete` | 40092, 40093 |
| O8-E | AC-O8E | `canvas.validate` | `POST /canvas/validate` | `canvas_validate` | 40094, 40400 |

### O9 Base

| 格 | AC | 入口 op | REST | MCP | 关键错误码 |
|---|---|---|---|---|---|
| O9-R | AC-O9R | `base.list`, `base.read` | `GET /bases`, `GET /base` | `base_list`, `base_read` | 40400, 40091 |
| O9-Q | AC-O9Q | `base.query` | `POST /base/query` | `base_query` | 50301, 40400 |
| O9-W | AC-O9W | `base.create`, `note.write`（更新） | `POST /bases`, `PUT /vault/{path}` | `base_create`, `vault_write` | 40095, 40920 |
| O9-M | AC-O9M | `file.move`, `file.copy` | `MOVE/COPY /vault/{path}` | `vault_move`, `vault_copy` | 40920 |
| O9-D | AC-O9D | `file.delete` | `DELETE /vault/{path}` | `vault_delete` | 40092, 40093 |
| O9-E | AC-O9E | `base.export`, `base.validate` | `GET /base/export`, `POST /base/validate` | `base_export`, `base_validate` | 50301, 41310, 40400 |

### O10 Dataview

| 格 | AC | 入口 op | REST | MCP | 关键错误码 |
|---|---|---|---|---|---|
| O10-R | AC-O10R | `dataview.detect` | `GET /dataview` | `dataview_detect` | 50304, 50303, 50301 |
| O10-Q | AC-O10Q | `dataview.query` | `POST /dataview/query` | `dataview_query` | 40091, 50301, 50303 |
| O10-E | AC-O10E | `dataview.query`（`format`） | `POST /dataview/query` | `dataview_query` | 40091, 50301 |

### O11 Obsidian Plugin

| 格 | AC | 入口 op | REST | MCP | 关键错误码 |
|---|---|---|---|---|---|
| O11-R | AC-O11R | `plugin.list` | `GET /plugins` | `plugin_list` | 50301 |
| O11-W | AC-O11W | `plugin.enable`, `plugin.disable`, `plugin.settings.get/set`, `plugin.config.get/set` | `POST /plugins/{id}/enable` 与 `/disable`, `GET/PUT /plugins/{id}/settings`, `GET/PUT /plugins/config` | `plugin_enable`, `plugin_disable`, `plugin_settings_get/set`, `plugin_config_get/set` | 40302, 40403, 40094, 50050 |
| O11-E | AC-O11E | `plugin.backup.list`, `plugin.backup.restore` | `GET /plugins/backups`, `POST /plugins/backups/restore` | `plugin_backup_list`, `plugin_backup_restore` | 40400, 40094, 50050 |

### O12 Command

| 格 | AC | 入口 op | REST | MCP | 关键错误码 |
|---|---|---|---|---|---|
| O12-R | AC-O12R | `command.list` | `GET /commands/` | `command_list` | 50301 |
| O12-X | AC-O12X | `command.execute` | `POST /commands/{commandId}/` | `command_execute` | 40304, 40301, 40400, 50301 |

### O13 Plugin API / Extension

| 格 | AC | 入口 op | REST | MCP | 关键错误码 |
|---|---|---|---|---|---|
| O13-R | AC-O13R | `extension.list`, `plugin.list`（`hasApi`） | `GET /extensions`, `GET /plugins` | `extension_list`, `plugin_list` | 50301 |
| O13-Q | AC-O13Q | MCP `tools/list`（协议）+ `capability.list`, `extension.list` | `GET /capabilities`, `GET /extensions` | `tools/list` | 40401 |
| O13-X | AC-O13X | `extension.route`, `extension.tool`, `dataview.detect`, `dataview.query` | 动态路由、`GET /dataview`、`POST /dataview/query` | 动态工具名、`dataview_detect`、`dataview_query` | 40400, 40301, 40305, 50301, 50303 |
| O13-E | AC-O13E | `capability.list` | `GET /capabilities` | `capabilities_list` | 40401 |

### O14 Ignis Server

| 格 | AC | 入口 op | REST | MCP | 关键错误码 |
|---|---|---|---|---|---|
| O14-R | AC-O14R | `server.settings.get`, `server.plugins.list` | `GET /server/settings`, `GET /server/plugins` | `server_settings_get`, `server_plugins_list` | 40306, 50302 |
| O14-W | AC-O14W | `server.settings.update`, `server.plugins.enable`, `server.plugins.disable` | `PATCH /server/settings`, `POST /server/plugins/{id}/enable` 与 `/disable` | `server_settings_update`, `server_plugin_enable`, `server_plugin_disable` | 40091, 40306, 40403, 50302 |
| O14-E | AC-O14E | `server.settings.update`（先本地校验） | `PATCH /server/settings` | `server_settings_update` | 40091（不生效） |
| O14-X | AC-O14X（负向） | **无入口**（见 §11） | 插件表面任何 `/exec`、`/proxy` 路径 → `40400` | 无此类工具 | 40400 |

### O15 Trash

| 格 | AC | 入口 op | REST | MCP | 关键错误码 |
|---|---|---|---|---|---|
| O15-R | AC-O15R | `trash.list` | `GET /trash` | `trash_list` | 40091 |
| O15-Q | AC-O15Q | `trash.find` | `GET /trash/find` | `trash_find` | 40021, 40302 |
| O15-D | AC-O15D | `trash.restore`, `trash.purge` | `POST /trash/restore`, `POST /trash/purge` | `trash_restore`, `trash_purge` | 40920, 40092, 40093, 40400 |
| O15-E | AC-O15E | `trash.export` | `GET /trash/export` | `trash_export` | 41310 |

### O16 UI / Workspace

| 格 | AC | 入口 op | REST | MCP | 关键错误码 |
|---|---|---|---|---|---|
| O16-R | AC-O16R | `ui.active_file`, `ui.render` | `GET /ui/active`, `GET /vault/{path}`（`Accept: text/html`） | `active_file_get_path`, `ui_render` | 50301, 40400 |
| O16-X | AC-O16X | `ui.open` | `POST /open/{path}` | `open_file` | 50301, 40301, 40400 |

**v2 格（无入口）**：O5-M、O6-M、O8-Q、O9-X、O11-X、O11-M/D、O16-M、O14-X（负向）。

---

## 9. 扩展入口契约（E1–E8）

### 9.1 E1 Multica skill（无插件新入口）

- 入口 = 本契约 §5 的 MCP 工具名与 REST 路径；发现入口 = `GET /capabilities` / `tools/list`。
- 约束（可被 CI 扫描）：skill 文本只出现 MCP 工具名或 `BASE` 相对路径；**禁止**出现 Ignis 管理面 URL（`/api/fs`、`/api/vault`、`/api/settings`、`/api/plugins`、`/api/exec`、`/api/proxy`）；不写死 vault/目录/用户；不携带密钥；步骤注释标注矩阵格（如 `O2-W folder_create`）。AC-E1 的“零代码”= 插件 catalog 不变。

### 9.2 E2 适配器协议

- **服务端描述符**（`adapters/<id>.js` 注册进 `adapters/registry.js`）：
  ```text
  AdapterDescriptor = {
    id, name, sourcePlugin, requiresBridge: boolean,
    operations: [{
      op, mcp, cells, mutating, confirmGate, mcpDestructiveHint,
      rest: { method, path }, input: <JSON Schema>, output: <shape>,
      availability(state) -> ok | "PLUGIN_NOT_ENABLED" | "PLUGIN_NOT_INSTALLED" | "BRIDGE_OFFLINE"
    }]
  }
  ```
- **浏览器端**：companion `AdapterHost` 按 vault 注册 `{ adapterId: { opId: async (args, app) => result } }`，经既有 WS 通道（`ignis-local-rest-api`）上报 `adapter-register`；服务端调用走 `rpc.call(vaultId, 'adapter.invoke', {adapterId, op, args})`。
- **契约**：新增适配器 = 一个描述符 + 一个 companion 注册调用；不改路由、不改 MCP switch、不改门管道（AC-E2）。适配器 op 在 `capabilities.adapters[].operations` 自述（AC-O13E）；`available=false` 时附 `unavailableReason`。写能力默认不提供；若提供，必须声明 `mutating:true` 并自动走只读门/审计。
- **v1 内置 Dataview**：`dataview.detect`（O10-R）与 `dataview.query`（O10-Q/O10-E）；可用性错误码 `50301`/`50303`/`50304`（§6.10）。

### 9.3 E3 ExtensionBridge（`getPublicApi`）

- 链路原样保留（架构 D4）：第三方 Obsidian 插件调 `getPublicApi(manifest)` 得到 `apiVersion: 2` 的 API：`addRoute(path)`、`addPublicRoute(path)`、`addMcpTool(name, description, zodSchema, cb, annotations)`、`unregister()`；经 WS 上报；服务端 `ExtensionBridge` 保存并按 vault 匹配。
- **REST**：`{METHOD} {BASE}{path}`；`path` 相对 `BASE`（上游行为），不得占用 §1.1 保留前缀（冲突时内置路由优先）。`addPublicRoute` 默认 `40305`（`allowPublicRoutes=true` 才放行，DEV-149 决策 7）。只读模式 fail-closed：`40301`。
- **MCP**：`addMcpTool` 注册的工具并入 `tools/list`（核心工具优先，同名去重），`tools/call` 按名路由；只读模式仅 `annotations.readOnlyHint === true` 放行。
- **隔离与审计**：扩展处理器运行在浏览器端，服务端仅透传；调用写审计（`extensionId` + 路由/工具名，无参数）；超时 15s → `50401`；未匹配 → `40400`。`GET /extensions`（`extension.list`）与 `GET /capabilities`（`extensions`）提供枚举（AC-O13R/AC-O13E）。
- AC-E3 与 AC-O13X 同测：测试扩展注册后 REST 路由与 MCP 工具均可见可调。

### 9.4 E4 Obsidian 命令

入口 = `command.list` / `command.execute`（§6.12）：`GET/POST /commands/…` 与 `command_list`/`command_execute`；白名单 + 只读门 + 交互检测。AC-E4 与 AC-O12X 同测。

### 9.5 E5 MCP 客户端入口

- 端点：`POST {BASE}/mcp/`（JSON-RPC 2.0，Streamable HTTP）；`GET` SSE；`DELETE` 会话关闭。支持的 `MCP-Protocol-Version`：`2026-07-28`、`2025-11-25`、`2025-06-18`、`2025-03-26`、`2024-11-05`、`2024-10-07`（沿用上游）。
- 鉴权：HTTP 头 `Authorization: Bearer ${IGNIS_API_KEY}`；多 vault 时 `X-Ignis-Vault: <vault-id>`（也可每调用传 `vault` 参数）。密钥交付链路按 DEV-149 决策 2（Ignis env `IGNIS_LOCAL_REST_API_KEY` + 每 agent `custom_env: IGNIS_API_KEY` + workspace MCP library 条目）。配置示例（占位符，非真实密钥）：
  ```json
  {
    "type": "http",
    "url": "https://<ignis-host>/api/ext/local-rest-api/mcp/",
    "headers": {
      "Authorization": "Bearer ${IGNIS_API_KEY}",
      "X-Ignis-Vault": "<vault-id>"
    }
  }
  ```
- 方法：`initialize`（返回 `protocolVersion`、`capabilities.tools`/`resources`、`serverInfo`、`Mcp-Session-Id` 头）、`ping`、`tools/list`、`tools/call`、`resources/list`、`resources/read`（`obsidian://local-rest-api/openapi.yaml`）、`resources/templates/list`、`prompts/list`、`notifications/*`；JSON-RPC 错误码见 §1.4。
- `tools/list` = 核心 catalog 工具 + 可用适配器 op + ExtensionBridge 工具（去重，核心优先）。AC-E5：按 README 配为 workspace MCP 并挂 agent 后 `tools/list` 可见且至少一次调用成功（`${IGNIS_API_KEY}` 展开在 AC-E5 实测）。

### 9.6 E6 Multica autopilot（无插件新入口）

示例 autopilot 仅经 Multica 平台触发，再调用 §9.5 的 MCP 工具（或 REST）；插件不新增入口、不感知 autopilot。AC-E6 走平台命令验证。

### 9.7 E7 Ignis server-plugin 契约

- 插件 `id: "local-rest-api"`，`index.js` 导出 `id/name/register(ctx)`；Ignis 挂载于 `/api/ext/:pluginId`；无已启用 vault 时 Ignis 不加载插件（D5）。
- 使用的 `ctx`：`config`、`wss`、`watcher`、`router`、`log`、`dataDir`、`getEnabledVaults()`。companion（virtual plugin）从 `obsidian/dist/` 随启用经 WS 广播到 vault 的 Ignis 标签页，不写 `.obsidian/plugins/`。
- 不修改任何 Ignis 文件；O14 仅经 `127.0.0.1:${ctx.config.port}` 固定白名单回环（D5）。
- AC-E7：真实 Ignis 上经 `/api/ext/local-rest-api` 挂载并按 vault 启停；上游 `tests/` 8 文件全过。

### 9.8 E8 禁止入口（负向）

见 §11。

---

## 10. 每个 op 的失败模式速查（运维 3 a.m. 视角）

| 失败 | 表现 | 检测 | 恢复 |
|---|---|---|---|
| 鉴权缺失/错误 | `40101` | 日志/审计 `errorCode=40101` | 修正 `IGNIS_API_KEY` |
| 浏览器标签页关闭 | 依赖桥的 op `50301`；`capabilities.adapters[].available=false` | 同上 + 审计 | 打开该 vault 的 Ignis 标签页；核心文件操作不受影响 |
| 桥 RPC 卡死 | `50401`（op 超时：命令/扩展 15s，元数据 1s，其余按 `bridgeTimeoutMs`） | 日志 `durationMs` | 重试；检查标签页 |
| Ignis 回环不可达/超时 | `50302` / `50402`（O1 生命周期、O14、zip） | 日志 `errorCode` | 检查 Ignis 进程/端口/`ALLOWED_HOSTS`；不回退直连 |
| 审计写失败 | 写 op 被拒 `50305`；读不受影响 | 日志 | 检查 `dataDir` 磁盘/权限；修好后重试 |
| 备份失败 | 配置写被拒 `50050` | 日志/审计 | 检查 `dataDir/backups` 权限/空间 |
| 版本竞争 | `40930`（`ifMatch` 过期） | 审计 `errorCode` | 重新读 document map 后重试 |
| 目标冲突 | `40920`/`40900`/`40921`/`40922` | 审计 | 显式 `overwrite`/`allowOverwrite` 或改目标 |
| vault refresh 过热 | `42900` + `Retry-After` | 日志 | 按 `Retry-After` 重试 |
| 配置写后未生效 | 返回 `needsReload:true` | — | 按 Q7 重载插件/重启 Ignis；不自动重启 |
| 只读误开/路径/确认拒绝 | `40301`/`40302`/`40303`/`40304`；审计有拒绝记录 | 审计 `outcome=error` | 改配置（需 Operator 决策）或带正确 `confirm` 重试 |

---

## 11. 负向面（明文排除，AC-O14X、AC-E8）

- **无任意 JS eval**：插件 API 表面不存在 `eval`、`exec`、`runScript`、模板表达式求值或任何接受可执行代码的 op/MCP 工具；`canvas.validate`/`base.validate`/`dataview.query` 只做数据解析/查询（Dataview DQL 在 Obsidian 内由 Dataview 插件执行，不属于插件自身 eval 面，且 `O9-X` 表达式求值明确为 v2 不纳入）。
- **无 `/api/exec`**：`lib/admin.js` 回环白名单**不含** `/api/exec`；插件表面不存在 `/exec`、`/api/exec` 路由或 MCP 工具（调用 → `40400`）。Ignis 文档标注 experimental unsafe + 默认关闭，这不是防线——防线是它根本不在白名单表里（无通用转发函数）。
- **无 `/api/proxy`**：同上，回环白名单不含 `/api/proxy`；插件不提供任何代理/转发端点。
- **无通用管理面透传**：`admin.js` 只映射固定表（`GET/POST /api/settings`、`GET /api/plugins`、`POST /api/plugins/:id/enable|disable`、`GET /api/vault/info`、`POST /api/vault/refresh|create|rename`、`DELETE /api/vault/remove`、`GET /api/fs/download-zip`）；host/port 固定 `127.0.0.1:${ctx.config.port}`，不由调用方指定。
- **无 `/api/fs` 暴露**：`/api/fs` 仅内部用于 `download-zip` 导出；不存在 `/api/fs/*` 代理入口。
- **无插件市场安装/卸载/更新**（`O11-X` 为 v2）；**无属性/标签重命名**（`O5-M`/`O6-M` v2）；**无 Canvas 节点/边语义编辑**（`O8-Q` v2）；**无 Bases `view`/`evaluate`**（`O9-X` v2）；**无已保存工作区管理**（`O16-M` v2）。
- 验收方式：对插件表面调用 `/api/exec`、`/api/proxy`、`/api/ext/local-rest-api/exec`、`/api/ext/local-rest-api/proxy` → 全部 `40400`；源码评审确认 `lib/admin.js` 与 catalog 中无上述路径（AC-O14X、AC-E8）。

---

## 12. 评审结论与修订记录（@void 2026-12-27：有条件通过 → M1–M6 / N1–N6 / 附加条件已落实）

### 12.1 D-C1…D-C12 结论与落实

| ID | 结论 | 评审意见 / 条件 | 落实位置 |
|---|---|---|---|
| D-C1 | ✅ 同意（带条件） | `cells[]` 取代架构 D2/§3.3 单值 `cell`（@void 确认）；cells 仅含 73 个 v1 矩阵格；契约测试断言 73/73 覆盖、无 v2 格；日志/审计字段统一 | §1.8、§1.9、§3.5、§8 |
| D-C2 | ✅ 同意（带条件） | 传输层单点映射 `PreconditionFailedError` → 409/40930；lib 保持 412、上游测试不动；REST `PATCH` 与 MCP `vault_patch` 均加传输层测试（409 且文件不变）；FORK.md 记录 | §3.4、§7 #2 |
| D-C3 | ✅ 同意 | offset 分页 + 无 `Idempotency-Key` 符合 DEV-149 D9 与 PRD Q6；响应形状按 N4 修正 | §1.7、§3.4 |
| D-C4 | ❌ 否决 200 → 已改 | 保留上游 `204` + `X-Awaiting-User-Interaction` 响应头（REST）；MCP 仍返回 `awaitingUserInteraction` 字段（M3） | §1.6、§6.12 |
| D-C5 | ✅ 同意 | `ui.open` mutating=true；`vault.refresh` mutating=false；refresh 可选留管理员审计（`audit.reads=true` 时记录） | §3.1、§6.1 |
| D-C6 | ✅ 同意 | 只读下扩展 route 全拒、tool 仅 `readOnlyHint===true` 放行（缺注解即拒） | §3.1、§9.3 |
| D-C7 | ✅ 同意 | `commandAllowlist` 默认 `[]`；补入配置键清单与 FORK 说明（DEV-149 D9 未列）；README 写开启方式（DEV-156）；不影响 S3 首写 | §3.7、§7 #11 |
| D-C8 | ✅ 同意 | 与架构 D5/§6 O11 一致；离线 enable/disable 走 config 写守护 + `needsReload:true`；桥依赖 op 离线统一 50301 | §3.6、§6.2、§6.11 |
| D-C9 | ✅ 确认 73/72 | §8.2 实点 73 v1 格 / 72 v1 AC（`AC-O6W` 覆盖 `O6-W`+`O6-D`）+ 1 负向 `AC-O14X` + 7 v2 行；PRD §15/DEV-148 由 @wire 勘误，架构 §2.1 由 @index 在 RFC 落地；§8 导语措辞已改 | §8 |
| D-C10 | ✅ 同意 | MCP 1 MiB + 41310 + hint 走 REST；README 说明（DEV-156） | §1.7、§6.1、§6.2 |
| D-C11 | ✅ 同意 | best-effort 启发式可接受；限制写明；AC-O15R 覆盖普通名与 ` 1` 冲突后缀；显式 `destination` 兜底 | §6.15 |
| D-C12 | ✅ 同意（带条件） | JSON 失败不落盘、旧字节备份、原子写、`X-Needs-Reload`；`.obsidian/plugins/<id>/data.json` 经通用写时备份落 `backups/plugins/<id>/`（`plugin.backup.list` 可见）；`note.patch` 对 JSON 配置直接 `40091` | §3.2、§3.8、§7 #9 |

### 12.2 阻塞必改（M1–M6）与随修订项（N1–N6）落实对照

| 编号 | 评审项 | 改动位置 |
|---|---|---|
| M1 | `/active/*` 写路由纳入契约 | 新增 §6.3.1（`/active` 与 `/active/{target}` 按方法映射到 `note.read`/`note.document_map`/`note.write`/`note.append`/`note.patch`/`file.delete`/`ui.render`，同门同审计；MOVE/COPY `40500`）；§1.1、§5.3、§8 O3 行 |
| M2 | 门顺序：schema 校验移到只读门后 | §2 管道重排（1 鉴权 → 2 vault → 3 op 解析 → 4 只读门 → 5 参数/schema 校验 → 6 路径 → 7 确认 → 8 功能策略 → 9–12）；只读确定性说明 |
| M3 | D-C4：保留 204 + 响应头 | §1.6 新增 `X-Awaiting-User-Interaction`；§6.12 改为 `204` + 头 / MCP 字段；§7 移除原 200 偏离行 |
| M4 | 确认门标志与 MCP `destructiveHint` 拆分；上游 18 工具注解原样保留 | §1.1 工具注解声明位；新增 §1.10 上游 18 工具注解表；§5 图例（D = 确认门）；§6.13 capabilities 字段 `confirmGate`/`mcpDestructiveHint`；§7 #8 |
| M5 | JSON 字段命名统一 | §1.1 改为 **camelCase** 并新增覆盖标志命名规则；全文改齐：`hasMore`、`trashPath`、`originalPath`、`restoredTo`、`displacedTo`、`exportedAt`、`createdAt`、`apiVersion`、`sourcePlugin`、`unavailableReason`、`unknownKeys`、`requestId`、`allowBrokenLinks`/`overwrite`、`folder.move/copy` |
| M6 | `admin.enabled` 作用域与回环 op 错误码一致 | §3.6 补充段、§3.7 `admin` 行（总开关：O1 W/M/D/X/E、O2-E、O4-E、O14 → `40306`）；§6.1 每个 vault op 补齐 `40306`/`50302`/`50402`；§6.2 `folder.export`；§6.14 `server.plugins.list/enable/disable` 补 `50402` |
| N1 | `attachment.write` 错误列表自相矛盾 | §6.4：非法 base64 只归 `40091`，删除 `40094` |
| N2 | `property.delete` REST 缺 `ifMatch` | §3.4；§6.5 加 `If-Match` 头（或 `?ifMatch=`）；§1.6 CORS 允许/暴露头 |
| N3 | `audit.read` 的 `cells:["G4"]` 非矩阵格；日志 `cell` 与审计 `cells` 不一致 | §1.8 约束（`cells` 仅 73 格；非矩阵格 `cells: []` + `ac: "AC-G4"`）；§1.9/§2/§3.5 统一 `cells: string[]`；§5.17、§6.17 `audit.read` |
| N4 | 分页形状不一致 | §1.7 统一 `items` 信封 + `{total, limit, offset, hasMore}`；§6.2 `folder.tree` 改 `items`；§6.15 `trash.find` 补 `total/limit/offset/hasMore` 与 `offset` 参数；§5.15 行 |
| N5 | AC-O2M `overwrite=true` vs 契约 `allow_overwrite` | §1.1 覆盖标志规则；§6.2 `folder.move`/`folder.copy` 用 `overwrite`（对齐 AC-O2M）；`file.move`/`file.copy` 保留上游 `allowOverwrite`（AC-O3M） |
| N6 | 过滤漏 `node_modules`；`vault.rename` 也返回 `path` | §3.2 #7、§6.1/6.2/6.4/6.7 过滤四项（`.obsidian`/`.trash`/`.git`/`node_modules`）；§6.1 路径例外改为 `vault.create` 与 `vault.rename` |

**未验证/推断标注**

- verified：上游 R1/R2 的 18 个 MCP 工具名与 schema/注解（`mcp.js:3-26`）、`/vault/*`、`/active` 为 `router.all`（`routes.js:108`）、`/vaults`、`/tags/`、`/commands/`（`POST /commands/:id/` 204）、`/search/*`、错误码表、`markdown.js` 的 `ifMatch` 412 与 `tests/markdown.test.js:15`、`tests/mcp-rpc.test.js:34`（`vault_list` 返回 `{files}`）、`routes.js:75` 调用未定义的 `service.renderHtml`、`vault.js:4,72` 的 `SKIP_DIRS`（`.git`/`.trash`/`node_modules` 与 `.obsidian` 跳过）、R2 `vault.js`/`settings.js`/`plugins.js`/`fs.js:718` 的校验规则与字段（固定 ref 浅克隆读取；@void 复核一致）。
- inferred：Obsidian `app.plugins.enablePlugin/disablePlugin` 与 `MarkdownRenderer` 在 Ignis 浏览器标签页内可用（与 PRD 源 A/C7 的依据一致）；`awaitingUserInteraction` 的检测实现（A 的语义移植）；Backup 目录权限继承 `dataDir`。
- assumed：单 vault 或少量 vault（统计与列表规模小）；单小队串行写为主（offset 分页与 last-write-wins 的取舍前提）；`${IGNIS_API_KEY}` 展开由 AC-E5 实测，不在本契约验证范围。
- 待 DEV-152 实测：`yaml.js`（上游自研 YAML 子集解析器）对 Obsidian Bases 实际 `.base` 语法（可能含更丰富 YAML）的覆盖度；若不足，需在 fork 内补足（不改上游测试）。
