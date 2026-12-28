# ignis-agent-squad

通过一个插件入口，让 Multica agent 小队操作自托管的 [Ignis](https://github.com/Nystik-gh/ignis)（Obsidian web）实例：读写笔记、文件夹、附件、属性、标签、链接图、Canvas、Bases、Dataview、插件设置、命令、回收站、Vault 生命周期和 Ignis 服务器设置。

入口只有插件 `plugins/obsidian-ignis-rest-api/`（`Sxin0v0/obsidian-ignis-rest-api` v1.0.0 的 fork，fork 版本 `1.1.0`，MIT）。它同时提供 REST 与 MCP，二者共用同一张 Operation Catalog 和同一套安全门。v1 覆盖 16 个对象 × 7 个操作族（73 个 v1 矩阵格）；完整的对象、操作与验收标准见 [PRD](docs/product/0001-ignis-agent-squad.md) §8。

## 目录

- [工作原理](#工作原理)
- [前置条件](#前置条件)
- [快速开始：安装并完成第一次写入](#快速开始安装并完成第一次写入)
- [接入 Multica（MCP）](#接入-multica-mcp)
- [一键创建 Obsidian 智能体小队](#一键创建-obsidian-智能体小队)
- [配置参考](#配置参考)
- [安全默认与命令白名单](#安全默认与命令白名单)
- [常用操作速查](#常用操作速查)
- [在线与离线](#在线与离线)
- [故障排查](#故障排查)
- [开发与测试](#开发与测试)
- [文档与记录](#文档与记录)
- [许可证与归属](#许可证与归属)

## 工作原理

```text
Multica agent ──MCP (POST /mcp/, Bearer)──┐
                                          ├─► Ignis  /api/ext/local-rest-api
curl / REST 客户端 ──REST (Bearer)────────┘        │
                                                   ├─ Operation Catalog（REST 与 MCP 共用）
                                                   ├─ 门管道：auth → vault → readOnly → path → confirm → audit → handler
                                                   ├─ vault 文件系统（服务端直接读写，离线可用）
                                                   ├─ Ignis 回环管理面（127.0.0.1，固定白名单）
                                                   └─ 浏览器桥（需要该 vault 打开 Ignis 标签页）
```

- 插件是 Ignis server plugin（`id: local-rest-api`），挂载在 `/api/ext/local-rest-api`，按 vault 在 Ignis 中启用。
- 每个能力在 Operation Catalog 中只登记一次，REST 与 MCP 是同一张表的两个薄适配层；新操作登记后自动继承所有安全门。
- 写操作在 handler 之前必须经过门管道；写前写审计 `intent`，写后写 `result`。

## 前置条件

- 一台自托管的 Ignis（支持 server plugin），已有至少一个 vault。
- 能修改 Ignis 的 server-plugin 目录：Docker 卷挂载，或 Ignis 源码树。
- Node.js 20+（使用 Ignis 运行时自带的 Node.js 即可；本地运行插件测试也需要 Node.js 20+）。
- 接入 Multica：一个工作区与要使用 Ignis 的 agent；只做 REST 调用则 `curl` 即可。
- 对外暴露时经 HTTPS 或反向代理：插件不监听独立端口，不自己终止 TLS。

## 快速开始：安装并完成第一次写入

以下步骤在 Linux/macOS shell 与 Docker Compose 部署上完成；把 `<IGNIS_HOST>` 换成你的 Ignis 地址（如 `https://ignis.example.com`）。

### 1. 设置 API Key

生成一个长随机密钥，写入 Ignis 容器的环境变量 `IGNIS_LOCAL_REST_API_KEY`：

```bash
openssl rand -hex 32
```

不设置该变量时，插件首次启动会生成一个密钥并保存到 `ctx.dataDir/config.json`（权限 0600）。推荐显式设置，便于轮换并注入 Multica。不要把密钥写入仓库、skill、issue 或聊天记录。

### 2. 把插件挂载进 Ignis

Docker Compose（在仓库根目录的 Compose 文件中）：

```yaml
services:
  ignis:
    image: nobbe/ignis:latest
    environment:
      - IGNIS_LOCAL_REST_API_KEY=${IGNIS_LOCAL_REST_API_KEY}
    volumes:
      - ./vaults:/vaults
      - ./data:/app/data
      - obsidian-app:/app/obsidian-app
      - ./plugins/obsidian-ignis-rest-api/server-plugin:/app/apps/ignis-server/server/plugins/local-rest-api:ro
    restart: unless-stopped

volumes:
  obsidian-app:
```

示例里的挂载路径相对仓库根目录。仓库内 `plugins/obsidian-ignis-rest-api/docker-compose.mount.example.yml` 是放在插件目录下的等价示例（挂载路径写作 `./server-plugin`）。

从 Ignis 源码树运行 Ignis 时，用 fork 自带的安装脚本：

```bash
./plugins/obsidian-ignis-rest-api/install.sh /path/to/ignis
```

脚本把 `server-plugin/` 复制到 `/path/to/ignis/apps/ignis-server/server/plugins/local-rest-api`。

### 3. 重启 Ignis 并启用插件

```bash
docker compose up -d
```

打开 Ignis 托管的 Obsidian 界面，按 vault 启用插件：

```text
Settings → Ignis → Core plugins → Local REST API with MCP
```

没有任何已启用 vault 时，Ignis 不会加载该插件。

### 4. 健康检查与列出 vault

```bash
export IGNIS_HOST=https://ignis.example.com
export IGNIS_API_KEY=<你的密钥>

curl "$IGNIS_HOST/api/ext/local-rest-api/"
curl -H "Authorization: Bearer $IGNIS_API_KEY" "$IGNIS_HOST/api/ext/local-rest-api/vaults"
```

未鉴权的 `GET /` 只返回服务状态，不泄露 vault 名；带 `Authorization` 时追加 `enabledVaults` 与 `apiExtensions`。`GET /vaults` 返回已启用的 vault 与默认 vault：

```json
{"vaults":["demo"],"defaultVault":"demo"}
```

示例输出基于单 vault `demo` 的测试实例。多 vault 时用 `-H "X-Ignis-Vault: <vault-id>"` 或 `?vault=<vault-id>` 指定；未指定且没有默认 vault 时返回 `40097 VAULT_AMBIGUOUS`。

### 5. 写一篇笔记并读回

```bash
curl -X PUT \
  -H "Authorization: Bearer $IGNIS_API_KEY" \
  -H "Content-Type: text/markdown; charset=utf-8" \
  --data-binary $'# Hello from ignis-agent-squad\n\nCreated through the plugin.\n' \
  "$IGNIS_HOST/api/ext/local-rest-api/vault/hello.md"

curl -H "Authorization: Bearer $IGNIS_API_KEY" \
  "$IGNIS_HOST/api/ext/local-rest-api/vault/hello.md"
```

`PUT` 成功返回 `204`，父目录自动创建；`GET` 返回原文：

```text
# Hello from ignis-agent-squad

Created through the plugin.
```

多 vault 时加 `-H "X-Ignis-Vault: <vault-id>"` 或 `?vault=<vault-id>`；否则返回 `40097 VAULT_AMBIGUOUS`。

### 6. 删除到回收站并恢复

```bash
curl -X DELETE \
  -H "Authorization: Bearer $IGNIS_API_KEY" \
  "$IGNIS_HOST/api/ext/local-rest-api/vault/hello.md"

curl -H "Authorization: Bearer $IGNIS_API_KEY" \
  "$IGNIS_HOST/api/ext/local-rest-api/trash"

curl -X POST \
  -H "Authorization: Bearer $IGNIS_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"trashPath":".trash/hello.md"}' \
  "$IGNIS_HOST/api/ext/local-rest-api/trash/restore"
```

`DELETE` 返回 `204`；`GET /trash` 返回回收条目（示例为真实输出，时间与大小为当时值）：

```json
{"items":[{"trashPath":".trash/hello.md","originalPath":"hello.md","type":"file","size":60,"mtime":1798373581863.2534}],"total":1,"limit":100,"offset":0,"hasMore":false}
```

`POST /trash/restore` 返回：

```json
{"ok":true,"restoredTo":"hello.md","trashPath":".trash/hello.md"}
```

默认删除是可恢复的：文件移入 `.trash/`，不删除数据。把 `GET /trash` 返回的 `trashPath` 填进请求即可；`trash.restore` 冲突时返回 `40920`，带 `"overwrite":true` 时先把现有目标移到 `.trash/` 再恢复。永久删除需要 `permanent=true` 且 `confirm=<规范化后的相对路径>`。

## 接入 Multica（MCP）

链路：Ignis 容器环境变量 `IGNIS_LOCAL_REST_API_KEY` → 每个 agent 的 `custom_env` 变量 `IGNIS_API_KEY` → 一个 workspace MCP 条目，其 header 写 `Authorization: Bearer ${IGNIS_API_KEY}`。密钥不入库、不入 skill；MCP 配置只写不回显。

### 1. 在 Ignis 设置密钥

按快速开始第 1 步设置 `IGNIS_LOCAL_REST_API_KEY`。

### 2. 给每个 agent 添加 `IGNIS_API_KEY`

```bash
multica agent list --output json                       # 找到 agent id
multica agent env get <agent-id> --output json > agent-env.json
```

编辑 `agent-env.json`：加入 `"IGNIS_API_KEY": "<与 IGNIS_LOCAL_REST_API_KEY 相同的值>"`。不要删除已有的键；不想读出明文的键保留 `"****"`（`agent env set` 遇到 `****` 会保留原值）。

```bash
multica agent env set <agent-id> --custom-env-file ./agent-env.json
rm ./agent-env.json
```

`agent env set` 是整表替换：丢失的键会被清除。所有 agent 必须使用同一个变量名 `IGNIS_API_KEY`，共享的 MCP 条目才能复用。`multica agent env get` 默认把值显示为 `****`（加 `--show-values` 才显示明文），每次读写都会写审计。

### 3. 创建 workspace MCP 条目并分配给 agent

新建 `ignis-mcp.json`（这是单个 server 条目，不是外层 `{"mcpServers":{...}}` 包装）：

```json
{
  "type": "http",
  "url": "https://<IGNIS_HOST>/api/ext/local-rest-api/mcp/",
  "headers": {
    "Authorization": "Bearer ${IGNIS_API_KEY}",
    "X-Ignis-Vault": "<VAULT_ID>"
  }
}
```

- `Authorization` 必须写成 `Bearer ${IGNIS_API_KEY}`，不要写默认值或其他文本：Claude Code 原生展开 header 中的 `${NAME}`；Codex 由 Multica daemon 把 `Bearer ${NAME}` 翻译为 `bearer_token_env_var`。`${NAME:-default}` 与夹杂文本不会被解析。
- `X-Ignis-Vault` 仅多 vault 时需要；单 vault 或配置了 `defaultVault` 时可省略该行。
- 其他 runtime 是否展开 `${VAR}` 未核实。不支持时回退为把密钥字面量写进 MCP 配置（同样只写不回显、按 secret 存储），轮换时整份替换。

```bash
multica workspace mcp add ignis --server-config-file ./ignis-mcp.json
multica workspace mcp list --output json     # 取 name 为 ignis 的 id
multica agent mcp add <agent-id> <server-id> # 对小队里每个 agent 执行
```

workspace MCP 条目不会自动分配给任何 agent；必须逐个 `agent mcp add`。

### 4. 验证

在 agent 的下一次运行中，MCP `tools/list` 应包含插件工具，共 79 个：上游 18 个工具名原样保留（`vault_list`、`vault_read`、`vault_write`、`vault_patch`、`vault_delete`、`vault_move`、`vault_copy` 等），加新增 61 个（`folder_create`、`trash_list`、`capabilities_list` 等）。先调用 `capabilities_list` 或 `vaults_list` 确认连通。

也可以直接用 curl 检查 MCP 端点：

```bash
curl -sS -X POST \
  -H "Authorization: Bearer $IGNIS_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' \
  "$IGNIS_HOST/api/ext/local-rest-api/mcp/"
```

一次工具调用（`vaults_list`）：

```bash
curl -sS -X POST \
  -H "Authorization: Bearer $IGNIS_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"vaults_list","arguments":{}}}' \
  "$IGNIS_HOST/api/ext/local-rest-api/mcp/"
```

返回（示例）：

```json
{"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"{\n  \"vaults\": [\n    \"demo\"\n  ],\n  \"defaultVault\": \"demo\"\n}"}],"structuredContent":{"vaults":["demo"],"defaultVault":"demo"},"_meta":{"requestId":"7cb7267d-bdfc-4e98-a351-7c5259a9025e"}}}
```

部分 MCP 客户端要求先发 `initialize` 并携带 `Mcp-Session-Id`；按客户端要求处理。`tools/call` 失败时返回 `result.isError: true`，`content[0].text` 为含 `errorCode`、`message`、`hint`、`requestId` 的 JSON 文本。

### 5. 轮换密钥

1. 修改 Ignis 环境的 `IGNIS_LOCAL_REST_API_KEY`，重启 Ignis 或重载插件。
2. 对每个 agent 重新执行第 2 步，更新 `IGNIS_API_KEY`。
3. MCP 条目不需要改。

### 6. Multica 静态加密提示

自托管 Multica 若未配置 `MULTICA_DATA_KEY_KMS_KEY_ID`，`agent.custom_env`（含 `IGNIS_API_KEY`）与 MCP 配置在数据库中按明文存储，启动时会告警（[ADR-009](docs/adrs/009-multica-at-rest-encryption.md)）。要避免明文存储，请在 Multica 部署中配置 KMS key。

### 其他 MCP 客户端

使用 `mcpServers` 包装的客户端：

```json
{
  "mcpServers": {
    "ignis": {
      "type": "http",
      "url": "https://<IGNIS_HOST>/api/ext/local-rest-api/mcp/",
      "headers": {
        "Authorization": "Bearer <IGNIS_API_KEY>",
        "X-Ignis-Vault": "<VAULT_ID>"
      }
    }
  }
}
```

MCP 协议为 JSON-RPC 2.0 over Streamable HTTP：`POST` 调用，`GET` 为 SSE 流，`DELETE` 关闭会话。支持 `initialize`、`ping`、`tools/list`、`tools/call`、`resources/list`、`resources/read`（`obsidian://local-rest-api/openapi.yaml`）、`prompts/list`。

## 一键创建 Obsidian 智能体小队

`templates/squad/` 的 4 个 agent + 1 个 squad 与 E6 巡检 autopilot 可用仓库自带脚本在目标 Multica 工作区一条命令幂等创建（Node.js 20+，零依赖）：

```bash
# 预览：只打印计划，不修改工作区
node scripts/multica/provision-ignis-squad.mjs --dry-run \
  --runtime-id <runtime-id> --ignis-url https://ignis.example.com --vault <vault-id>

# 执行：导入 3 个 skill、创建 workspace MCP ignis、4 个 agent（绑定 skill、挂载 MCP、注入 IGNIS_API_KEY）、squad 名册、E6 autopilot，并校验结果
node scripts/multica/provision-ignis-squad.mjs --apply \
  --runtime-id <runtime-id> --ignis-url https://ignis.example.com --vault <vault-id> \
  --ignis-key-file ./ignis.env --with-autopilot

# 仅 agent 会话（workspace MCP 库 / agent env 端点为 403）：改在 agent create 时下发 custom_env 与每 agent 的 mcp_config
node scripts/multica/provision-ignis-squad.mjs --apply --agent-provision \
  --runtime-id <runtime-id> --ignis-url https://ignis.example.com --vault <vault-id> \
  --ignis-key-file ./ignis.env
```

脚本对已存在的对象复用或更新，重复运行不产生重复对象；密钥只从环境变量 `IGNIS_API_KEY` 或 0600 文件读取，不写入仓库、日志或命令行。默认路径下 workspace MCP 库与 agent `custom_env` 需要 workspace owner/admin（或 agent owner）会话，其余对象可用普通会话创建；受阻步骤会如实报告并以非零退出。`--agent-provision` 只使用 agent 会话可用的 `agent create --custom-env-file --mcp-config-file`：不写 workspace MCP 库；已有 agent 缺少 custom_env 或 mcp_config 时先归档（不删除）再重建同名 agent，并迁移 skill 绑定、squad 成员 / role / leader。全部参数、权限要求、退出码与排障用手工步骤见 [`templates/squad/README.md`](templates/squad/README.md)，或运行 `node scripts/multica/provision-ignis-squad.mjs --help`。

## 配置参考

配置来自 `ctx.dataDir/config.json` 与 `IGNIS_LOCAL_REST_API_*` 环境变量；环境变量优先于 `config.json`。数组与对象类键用 JSON 文本；JSON 解析失败时回退到 `config.json` 的值。配置在插件注册时加载：修改环境变量后重启 Ignis；修改 `config.json` 后重载插件或重启 Ignis。

### 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `IGNIS_LOCAL_REST_API_KEY` | 首次启动生成并写入 `ctx.dataDir/config.json` | Bearer API key。生产环境显式设置。 |
| `IGNIS_LOCAL_REST_API_AUTH_HEADER` | `Authorization` | 鉴权头名（config 键 `authorizationHeaderName`）。 |
| `IGNIS_LOCAL_REST_API_DEFAULT_VAULT` | 无 | 多 vault 时的默认 vault id。 |
| `IGNIS_LOCAL_REST_API_CORS_ORIGIN` | `*` | `Access-Control-Allow-Origin` 值。 |
| `IGNIS_LOCAL_REST_API_VERBOSE` | `false` | 详细诊断日志。 |
| `IGNIS_LOCAL_REST_API_BRIDGE_TIMEOUT_MS` | `5000` | 浏览器桥 RPC 超时（毫秒）。 |
| `IGNIS_LOCAL_REST_API_READ_ONLY` | `false` | 只读门：`true` 时所有 mutating op 返回 `40301 READ_ONLY_MODE`。 |
| `IGNIS_LOCAL_REST_API_ALLOW_VAULT_DELETE` | `false` | 允许 `vault.delete`；开启后仍须 `confirm=<vault 名>`。 |
| `IGNIS_LOCAL_REST_API_ALLOW_PUBLIC_ROUTES` | `false` | 允许 `addPublicRoute()` 注册的公共扩展路由。 |
| `IGNIS_LOCAL_REST_API_PATH_POLICY` | `{"allow":[],"deny":[]}` | 路径门 glob 列表（JSON）。 |
| `IGNIS_LOCAL_REST_API_COMMAND_ALLOWLIST` | `[]` | 允许执行的 Obsidian command id（JSON 字符串数组）；空列表 = 全部拒绝。 |
| `IGNIS_LOCAL_REST_API_AUDIT` | `{"enabled":true,"reads":false,"maxBytes":10485760,"maxFiles":10,"failClosed":true}` | 审计配置（JSON）。 |
| `IGNIS_LOCAL_REST_API_ADMIN_ENABLED` | `true` | 回环管理面适配器总开关。也接受 `IGNIS_LOCAL_REST_API_ADMIN` JSON 对象（如 `{"enabled":false}`）；两者都设置时 `IGNIS_LOCAL_REST_API_ADMIN_ENABLED` 优先。 |

布尔变量接受 `1`、`true`、`yes`、`on`（不区分大小写）为真，其余为假。`confirmDestructive` 没有环境变量映射，只能写在 `config.json`。

### `config.json` 键

| 键 | 默认 | 说明 |
|---|---|---|
| `apiKey` | 生成 | 未设置 `IGNIS_LOCAL_REST_API_KEY` 时使用的密钥。 |
| `authorizationHeaderName` | `Authorization` | 鉴权头名。 |
| `defaultVault` | `null` | 多 vault 时的默认 vault。 |
| `corsOrigin` | `*` | CORS 允许来源。 |
| `verbose` | `false` | 详细日志。 |
| `bridgeTimeoutMs` | `5000` | 浏览器桥 RPC 超时（毫秒）。 |
| `readOnly` | `false` | 只读门。 |
| `pathPolicy` | `{ "allow": [], "deny": [] }` | 路径允许/禁止 glob；判定顺序见 [API 契约](docs/api/plugin-api-contract.md) §3.2。 |
| `allowVaultDelete` | `false` | vault 删除总开关。 |
| `confirmDestructive` | `true` | 确认门开关；仅用于测试/诊断，无环境变量映射。 |
| `allowPublicRoutes` | `false` | 公共扩展路由开关。 |
| `admin` | `{ "enabled": true }` | 回环管理面总开关；`false` 时 `vault.info`、vault 生命周期（create/rename/delete/refresh/export）、`folder.export`、`/server/*` 全部返回 `40306 ADMIN_DISABLED`；`vault.list` 与本地文件操作不受影响。 |
| `commandAllowlist` | `[]` | 命令白名单；空表示全部拒绝。 |
| `audit` | `{ "enabled": true, "reads": false, "maxBytes": 10485760, "maxFiles": 10, "failClosed": true }` | 审计配置。 |

### 数据目录（`ctx.dataDir`）

`ctx.dataDir` 是 Ignis 为该 server plugin 分配的数据目录（`<DATA_ROOT>/plugins/local-rest-api`；`DATA_ROOT` 默认是 Ignis 仓库根下的 `data/`，Docker Compose 示例中即容器内 `/app/data/plugins/local-rest-api`，对应宿主 `./data/plugins/local-rest-api`）。它不在 vault 内。

```text
config.json                        插件配置（0600）
audit.jsonl · audit.1.jsonl …      追加式审计 JSONL（轮转）
backups/plugins/<pluginId>/<backupId>.json   插件 data.json 写前快照
backups/config/<fileName>/<backupId>.json    .obsidian 其余白名单配置写前快照
```

### 能力与审计查询

- `GET /capabilities`（MCP `capabilities_list`）：列出 `coreOps`、`adapters`（含 `available` / `unavailableReason`）与 `extensions`，以及当前生效的 `policy`。
- `GET /openapi.yaml`：上游 OpenAPI 文档；MCP 资源 `obsidian://local-rest-api/openapi.yaml`。
- `GET /audit`（MCP `audit_list`）：按 `op`、`vault`、`phase`、`outcome`、`requestId`、`from`、`to` 过滤；`format=json`（默认）或 `format=jsonl`。

## 安全默认与命令白名单

| 控制 | 默认 | 说明 |
|---|---|---|
| `readOnly` | `false` | `true` 时所有写/改/删/执行类操作在 handler 前返回 `40301`；读、搜索、导出、校验不受影响。 |
| `allowVaultDelete` | `false` | 默认禁止删除 vault；返回 `40303 VAULT_DELETE_DISABLED`。开启后仍须 `confirm=<vault 名>`。不可恢复，请先备份。 |
| 确认门 | 开启 | 不可逆操作必须带 `confirm`，值须与目标标识逐字节相等：`permanent=true` 删除 → 规范化相对路径；`trash.purge` → vault id 或 `trashPath`；`vault.delete` → vault 名。缺失 `40092`，不等 `40093`。 |
| 路径门 | 固定白名单 | `.git/**` 永远拒绝；`.trash/**` 只允许 `trash.*` 与删除落点；`.obsidian/**` 只允许 `community-plugins.json`、`core-plugins.json`、`appearance.json`、`types.json`、`plugins/<id>/data.json`。`../`、绝对路径、NUL 返回 `40021`。 |
| 审计 | 开启，fail-closed | 写前 `intent` 落盘失败则拒绝该写操作（`50305`）；不记录正文、请求体、header 原值、API Key 或提交的 `confirm` 值。 |
| `allowPublicRoutes` | `false` | 公共扩展路由返回 `40305`；需要时显式开启。 |
| 红线 | 无入口 | 不提供任意 JS eval；不代理 Ignis `/api/exec` 与 `/api/proxy`；插件表面调用 `/exec`、`/proxy` 返回 `40400`。 |
| 管理面 | 回环白名单 | vault 生命周期、`vault.info`、服务器设置、服务器插件与 zip 导出只经 `127.0.0.1:${ctx.config.port}` 的固定白名单转发，无通用转发函数。`admin.enabled=false` 时这些操作返回 `40306`。 |

### 命令白名单

`command.execute`（MCP `command_execute`）默认拒绝所有命令（`commandAllowlist` 为空，返回 `40304 COMMAND_NOT_ALLOWED`）。原因是命令可能改变 UI 或数据，必须显式列出。

开启方式二选一：

```bash
# 环境变量（JSON 字符串数组）
IGNIS_LOCAL_REST_API_COMMAND_ALLOWLIST='["editor:save-file","app:open-settings"]'
```

```json
// ctx.dataDir/config.json
{
  "commandAllowlist": ["editor:save-file", "app:open-settings"]
}
```

1. 在线（该 vault 的 Ignis 标签页已打开）时调用 `GET /commands/`（MCP `command_list`），从返回的 `commands[].id` 中选择允许的命令。
2. 写入白名单后重启 Ignis 或重载插件。
3. 不在白名单的命令返回 `40304`；只读模式下先返回 `40301`。需要用户交互的命令仍会返回结果，并在 REST 响应头 `X-Awaiting-User-Interaction: true` 或 MCP `awaitingUserInteraction: true` 中标记。

### 开启 vault 删除（不推荐）

```bash
IGNIS_LOCAL_REST_API_ALLOW_VAULT_DELETE=true
```

```bash
curl -X DELETE \
  -H "Authorization: Bearer $IGNIS_API_KEY" \
  "$IGNIS_HOST/api/ext/local-rest-api/vaults/<vault>?confirm=<vault>"
```

vault 删除调用 Ignis 的 `/api/vault/remove`（`fs.rm recursive force`），不可恢复。开启前先确认 `./vaults` 有备份。

## 常用操作速查

完整参数、返回与错误码见 [插件 API 契约](docs/api/plugin-api-contract.md) §5–§6。REST 路径均相对 `https://<IGNIS_HOST>/api/ext/local-rest-api`。下面的示例输出来自本地测试实例（vault `demo`）的真实运行结果；时间戳、大小、`requestId`、`version` 等值每次运行都不同。

| 任务 | REST | MCP 工具 |
|---|---|---|
| 能力发现 | `GET /capabilities` | `capabilities_list` |
| 列/查/建/改名/刷新/导出 vault | `GET /vaults`、`GET /vaults/{vault}`、`POST /vaults`、`POST /vaults/{vault}/rename`、`POST /vaults/{vault}/refresh`、`GET /vaults/{vault}/export` | `vaults_list`、`vault_info`、`vault_create`、`vault_rename`、`vault_refresh`、`vault_export` |
| 删除 vault | `DELETE /vaults/{vault}?confirm=` | `vault_remove` |
| 列目录 / 递归树 / stat | `GET /vault/{path}`、`GET /folders/tree?path=`、`GET /folders/stat?path=` | `vault_list`、`folder_tree`、`folder_stat` |
| 建/移/复制/删/导出文件夹 | `POST /folders`、`POST /folders/move`、`POST /folders/copy`、`DELETE /folders?path=`、`GET /folders/export?path=` | `folder_create`、`folder_move`、`folder_copy`、`folder_delete`、`folder_export` |
| 读/写/追加/结构化 patch 笔记 | `GET /vault/{path}`、`PUT /vault/{path}`、`POST /vault/{path}`、`PATCH /vault/{path}` | `vault_read`、`vault_write`、`vault_append`、`vault_patch` |
| 笔记元数据 / document map | `GET /vault/{path}` + `Accept: application/vnd.olrapi.note+json` / `application/vnd.olrapi.document-map+json` | `vault_read`、`vault_get_document_map` |
| 移动/复制/删除文件 | `MOVE /vault/{path}`、`COPY /vault/{path}`、`DELETE /vault/{path}` | `vault_move`、`vault_copy`、`vault_delete` |
| 附件 | `GET/PUT /vault/{path}`（二进制）、`POST /search/files` | `vault_read_binary`、`vault_write_binary`、`attachment_search` |
| 简单搜索 / 结构化搜索 | `POST /search/simple/?query=`、`POST /search` | `search_simple`、`search_query` |
| 属性读写 | `GET/PUT/POST/DELETE /properties?path=` | `property_list`、`property_set`、`property_add`、`property_delete` |
| 属性类型 | `GET/PUT /properties/types` | `property_types_get`、`property_types_set` |
| 标签 | `GET /tags/`、`POST /tags?path=`、`POST /tags/remove?path=`、`GET /tags/export` | `tag_list`、`tag_add`、`tag_remove`、`tag_export` |
| 链接 / 图 | `GET /graph/links?path=`、`POST /graph/query`、`GET /graph/broken-links` | `link_list`、`graph_query`、`link_broken` |
| Canvas | `GET /canvas?path=`、`PUT /canvas?path=`、`POST /canvas/validate` | `canvas_read`、`canvas_write`、`canvas_validate` |
| Bases | `GET /bases`、`GET /base?path=`、`POST /base/query?path=`、`POST /bases`、`GET /base/export?path=`、`POST /base/validate` | `base_list`、`base_read`、`base_query`、`base_create`、`base_export`、`base_validate` |
| Dataview | `GET /dataview`、`POST /dataview/query` | `dataview_detect`、`dataview_query` |
| Obsidian 插件 | `GET /plugins`、`POST /plugins/{id}/enable`、`POST /plugins/{id}/disable`、`GET/PUT /plugins/{id}/settings`、`GET/PUT /plugins/config?file=`、`GET /plugins/backups`、`POST /plugins/backups/restore` | `plugin_list`、`plugin_enable`、`plugin_disable`、`plugin_settings_get`、`plugin_settings_set`、`plugin_config_get`、`plugin_config_set`、`plugin_backup_list`、`plugin_backup_restore` |
| 命令 | `GET /commands/`、`POST /commands/{commandId}/` | `command_list`、`command_execute` |
| 扩展与能力 | `GET /extensions`、`GET /capabilities` | `extension_list`、`capabilities_list` |
| Ignis 服务器 | `GET/PATCH /server/settings`、`GET /server/plugins`、`POST /server/plugins/{id}/enable` / `/disable` | `server_settings_get`、`server_settings_update`、`server_plugins_list`、`server_plugin_enable`、`server_plugin_disable` |
| 回收站 | `GET /trash`、`GET /trash/find?path=`、`POST /trash/restore`、`POST /trash/purge`、`GET /trash/export` | `trash_list`、`trash_find`、`trash_restore`、`trash_purge`、`trash_export` |
| UI 状态 | `GET /ui/active`、`GET /vault/{path}` + `Accept: text/html`、`POST /open/{path}?newLeaf=` | `active_file_get_path`、`ui_render`、`open_file` |
| 审计 | `GET /audit` | `audit_list` |

### 例：创建文件夹

```bash
curl -X POST \
  -H "Authorization: Bearer $IGNIS_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"path":"Projects/2026"}' \
  "$IGNIS_HOST/api/ext/local-rest-api/folders"
```

返回 `201`：

```json
{"ok":true,"path":"Projects/2026","created":true}
```

### 例：设置 frontmatter 属性

```bash
curl -X PUT \
  -H "Authorization: Bearer $IGNIS_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"key":"status","value":"draft"}' \
  "$IGNIS_HOST/api/ext/local-rest-api/properties?path=hello.md"
```

返回 `200`（`version` 是新的文档版本，可用于 `ifMatch`）：

```json
{"ok":true,"path":"hello.md","key":"status","value":"draft","version":"7286a6"}
```

### 例：结构化搜索（JsonLogic）

```bash
curl -X POST \
  -H "Authorization: Bearer $IGNIS_API_KEY" \
  -H "Content-Type: application/vnd.olrapi.jsonlogic+json" \
  -d '{"==":[{"var":"frontmatter.status"},"draft"]}' \
  "$IGNIS_HOST/api/ext/local-rest-api/search"
```

返回 `200`：

```json
[{"filename":"hello.md","result":true}]
```

### 例：结构化 patch

目标 heading 用完整标题路径；先读 document map 确认结构（顶层 `# Log` 对应 `["Log"]`，嵌套的 `## Log` 需要写成 `["父标题","Log"]`）：

```bash
curl -H "Authorization: Bearer $IGNIS_API_KEY" \
  -H "Accept: application/vnd.olrapi.document-map+json" \
  "$IGNIS_HOST/api/ext/local-rest-api/vault/notes/daily.md"
```

返回 `200`：

```json
{"version":"e8ec1a","frontmatterFields":[],"headings":{"Log":{}},"blocks":[]}
```

对 `# Log` 追加列表项：

```bash
curl -X PATCH \
  -H "Authorization: Bearer $IGNIS_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"targetType":"heading","target":["Log"],"operation":"append","content":"- new item"}' \
  "$IGNIS_HOST/api/ext/local-rest-api/vault/notes/daily.md"
```

返回 `200` 与 patch 后的 Markdown 全文：

```markdown
# Log

- start


- new item
```

### 例：回收站

```bash
curl -H "Authorization: Bearer $IGNIS_API_KEY" \
  "$IGNIS_HOST/api/ext/local-rest-api/trash?limit=20"
```

清空整个回收站必须带确认：

```bash
curl -X POST \
  -H "Authorization: Bearer $IGNIS_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"all":true,"confirm":"<vault-id>"}' \
  "$IGNIS_HOST/api/ext/local-rest-api/trash/purge"
```

不可恢复。`confirm` 必须等于 vault id；缺失返回 `40092`，不等返回 `40093`。空回收站也返回成功：`{"ok":true,"purged":[],"count":0}`。

### 例：读取审计

```bash
curl -H "Authorization: Bearer $IGNIS_API_KEY" \
  "$IGNIS_HOST/api/ext/local-rest-api/audit?op=folder.create&limit=10"
```

返回（新→旧；每次写操作有 `intent` 与 `result` 两条）：

```json
{"items":[{"ts":"2026-12-27T12:13:01.965Z","requestId":"b35936a4-958f-49ae-9fa9-584f745b38d2","op":"folder.create","cells":["O2-W"],"vault":"demo","target":"Projects/2026","confirmUsed":false,"transport":"rest","auth":"bearer","outcome":"ok","errorCode":null,"durationMs":2,"phase":"result"},{"ts":"2026-12-27T12:13:01.963Z","requestId":"b35936a4-958f-49ae-9fa9-584f745b38d2","op":"folder.create","cells":["O2-W"],"vault":"demo","target":"Projects/2026","confirmUsed":false,"transport":"rest","auth":"bearer","outcome":"attempt","errorCode":null,"durationMs":null,"phase":"intent"}],"total":2,"limit":10,"offset":0,"hasMore":false}
```

### MCP 二进制上限

MCP 的二进制读写（`vault_read_binary`、`vault_write_binary`）上限为 1 MiB。超限返回 `41310 PAYLOAD_TOO_LARGE` 并带 `hint`；大文件改用 REST `GET/PUT /vault/{path}`（`Content-Type: application/octet-stream`）。zip 导出同理：MCP 返回 base64（≤1 MiB），大 vault 用 REST。

## 在线与离线

Ignis 浏览器标签页打开该 vault 时，插件经 WebSocket 桥调用 Obsidian 运行时能力；标签页关闭时，服务端文件操作仍可用，浏览器依赖的操作返回 `50301 BRIDGE_OFFLINE`（不静默降级）。

| 能力 | 在线（有 Ignis 标签页） | 离线（无标签页） |
|---|---|---|
| Vault / Folder / Note / Attachment / Property / Tag / Canvas / Base（文件级）/ Trash 的读写、搜索、图遍历、断链检查 | 可用 | 可用（服务端文件操作；`MOVE` 走服务端重命名 + 离线链接重写） |
| `note.read` 元数据 | 优先浏览器元数据 | 服务端扫描（数据一致） |
| `command.list` / `command.execute` | 可用 | `50301` |
| `ui.active_file` / `ui.render` / `ui.open` | 可用 | `50301` |
| `dataview.detect` / `dataview.query` | 可用（未安装 `50304`、未启用 `50303`） | `50301` |
| `base.query` / `base.export` | 可用 | `50301` |
| `plugin.list`、扩展路由/工具 | 可用 | `50301` |
| `plugin.enable` / `plugin.disable` | 经浏览器即时生效，`needsReload: false` | 写 `community-plugins.json`，`needsReload: true` |
| `plugin.settings.*` / `plugin.config.*` / `plugin.backup.*` | 磁盘直写，`needsReload: true` | 同样可用 |
| Vault 生命周期、`/server/*`、zip 导出（回环管理面） | 可用 | 可用（与标签页无关） |
| 配置写入（`data.json`、核心配置） | 返回 `needsReload: true` | 同左；需重载插件或重启 Ignis 才生效 |

## 故障排查

| 现象 / 错误码 | 原因 | 处理 |
|---|---|---|
| `401` / `40101` | 缺少或错误的 `Authorization: Bearer <key>` | 确认 `IGNIS_API_KEY`（REST 调用）与 Ignis 的 `IGNIS_LOCAL_REST_API_KEY` 一致；若改了头名，检查 `IGNIS_LOCAL_REST_API_AUTH_HEADER`。 |
| `40097 VAULT_AMBIGUOUS` | 启用了多个 vault 且未指定 | 加 `X-Ignis-Vault: <vault-id>`、`?vault=`、MCP `vault` 参数，或设置 `IGNIS_LOCAL_REST_API_DEFAULT_VAULT`。 |
| `50301 BRIDGE_OFFLINE` | 该 vault 没有打开的 Ignis 标签页 | 打开该 vault 的 Ignis 标签页；或改用服务端文件操作。 |
| `50303` / `50304` | Dataview / Bases 插件未启用 / 未安装 | 在 Obsidian 中安装并启用对应插件，打开标签页后重试。 |
| `40301 READ_ONLY_MODE` | `readOnly=true` | 关闭只读模式（需 Operator 决策）。 |
| `40302 PATH_FORBIDDEN` | 路径被路径门拒绝 | 检查 `details.reason`：`.git`、`.trash` 保留区、`.obsidian` 非白名单、`pathPolicy.allow/deny`。 |
| `40303 VAULT_DELETE_DISABLED` | `allowVaultDelete=false` | 需要时显式开启并带 `confirm`（见「开启 vault 删除」）。 |
| `40304 COMMAND_NOT_ALLOWED` | 命令不在 `commandAllowlist` | 用 `GET /commands/` 查 id 并加入白名单。 |
| `40306 ADMIN_DISABLED` | `admin.enabled=false` | 回环依赖操作（`vault.info`、vault 生命周期、`folder.export`、`/server/*`）不可用；除非刻意关闭，检查 `IGNIS_LOCAL_REST_API_ADMIN_ENABLED`。 |
| `40092` / `40093` | 缺少 `confirm` 或值不匹配 | 传与目标标识完全相等的 `confirm`。 |
| `40930 STALE_VERSION` | `ifMatch` 已过期 | 重新 `GET` document map 取新 `version` 后重试。 |
| `40920` / `40921` / `40922` | 目标已存在 / 文件夹非空 / vault 名冲突 | 显式 `overwrite`/`allowOverwrite`，或先处理目标。 |
| `41310 PAYLOAD_TOO_LARGE` | MCP 二进制超 1 MiB 或导出超上限 | 改用 REST 端点。 |
| `42900` | `vault.refresh` 10 秒冷却中 | 按 `Retry-After` 重试。 |
| `50302` / `50402` | Ignis 回环管理面不可达 / 超时 | 检查 Ignis 进程、端口与 `ALLOWED_HOSTS`；插件不会回退直连。 |
| `50305 AUDIT_UNAVAILABLE` | `ctx.dataDir` 不可写 | 修复数据目录权限/磁盘后重试。 |
| `50050 BACKUP_FAILED` | 写前备份失败 | 检查 `ctx.dataDir/backups` 权限与空间。 |
| `needsReload: true` | 配置写入尚未生效 | 重载插件或重启 Ignis（插件不会自动重启 Ignis）。 |
| `40400`（`/exec`、`/proxy`） | 红线路径不存在 | 设计如此：不代理 `/api/exec`、`/api/proxy`。 |

## 开发与测试

在 `plugins/obsidian-ignis-rest-api/` 下运行（Node.js 20+）：

```bash
cd plugins/obsidian-ignis-rest-api
npm run test:all       # 上游 tests/（8 个文件）+ fork tests-v1/
npm test               # 仅上游 tests/（AC-G5 基线）
npm run test:v1        # 仅 fork tests-v1/
npm run security:scan  # 密钥/隐私扫描
npm run check          # JS 语法检查（POSIX find；请在 Linux/macOS 下运行，Windows 的 npm 经 cmd.exe 执行会失败）
```

- 上游 `tests/` 的 8 个测试文件保持原样；`tests-v1/` 是 fork 新增测试（catalog、门管道、REST、MCP、admin）。
- Windows 上 `tests/config-security.test.js` 的 `0600` 权限断言会失败：NTFS 不报告 POSIX mode，上游同样如此（见 `plugins/obsidian-ignis-rest-api/FORK.md`）。AC-G5 以 Linux CI 结果为准。
- 验证记录（2026-12-27，Windows + Node 24）：`npm run test:v1` 43/43 通过；`npm test` 41 通过 / 1 失败（上述 Windows 权限断言）；`npm run security:scan` 通过。
- `npm run build:companion` 从 `server-plugin/obsidian/src/companion.js` 生成 `dist/obsidian-local-rest-api.js`；`npm run build` 打包 release。
- 与上游的差异（安全门、确认门、公共扩展路由默认关闭、`ifMatch` 409 映射等）与上游同步步骤记录在 `plugins/obsidian-ignis-rest-api/FORK.md`。
- `tests-v1/catalog.test.js` 断言：81 个 op（79 个固定 MCP 工具 = 上游 18 + 新增 61）、73/73 v1 矩阵格全覆盖、无 v2 或负向入口、无 eval/exec/proxy op。
- 浏览器侧新增的 companion 方法（Bases 查询、插件启停、命令交互检测、适配器宿主）在 `tests-v1/` 中经模拟桥验证；真实 Ignis 标签页的端到端验证由 DEV-153 负责。
- 小队编排脚本（`scripts/multica/provision-ignis-squad.mjs`）的离线测试在仓库根目录运行：`node --test scripts/multica/tests/*.test.mjs`（用假 `multica` CLI 验证 dry-run、创建、幂等、权限失败与密钥不外泄；CI 中为 `Provisioning script tests` 任务）。

## 文档与记录

| 文档 | 内容 |
|---|---|
| [PRD](docs/product/0001-ignis-agent-squad.md) | 需求规格：对象 × 操作覆盖矩阵（§8）、扩展入口（§9）、验收标准（§10） |
| [架构方案](docs/architecture/0001-ignis-agent-squad-v1.md) | Operation Catalog、门管道、适配器协议、密钥交付、管理面边界 |
| [插件 API 契约](docs/api/plugin-api-contract.md) | 字段级 REST 与 MCP 契约：op 表、参数、返回、错误码、分页 |
| [Source Map](docs/research/source-map.md) | 逐格来源、固定 ref、许可证与「新建」格的检索证据（AC-G3） |
| [RFC-0001](docs/rfcs/0001-ignis-agent-squad-v1.md) | 架构决策记录（已决） |
| [ADR 索引](docs/adrs/README.md) | 单向门决策：fork 位置、密钥交付、安全门默认集、`.obsidian` 白名单等 |
| [CHANGELOG](CHANGELOG.md) | 版本变更（Keep a Changelog / Conventional Commits） |
| `plugins/obsidian-ignis-rest-api/FORK.md` | 上游 pin、本地改动清单（4 个接缝）、与上游差异、同步步骤 |
| `plugins/obsidian-ignis-rest-api/README.md` · `README.zh-CN.md` | 插件 fork 自带的说明（继承自上游） |

## 许可证与归属

- `plugins/obsidian-ignis-rest-api/` 是 [`Sxin0v0/obsidian-ignis-rest-api`](https://github.com/Sxin0v0/obsidian-ignis-rest-api) v1.0.0（MIT）的 fork（fork 版本 `1.1.0`），保留上游 `LICENSE`、`AUTHORS.md`、`NOTICE.md`、`UPSTREAM_LICENSE.md`、`THIRD_PARTY_NOTICES.md`、`MARKDOWN_PATCH_LICENSE.md` 与署名；上游兼容目标为 `coddingtonbear/obsidian-local-rest-api` 5.1.x（MIT）。本地改动与上游同步步骤见 `plugins/obsidian-ignis-rest-api/FORK.md`。
- [Ignis](https://github.com/Nystik-gh/ignis) 是 AGPL-3.0-or-later 项目，不随本仓库分发。插件只经运行时 `ctx`、WebSocket 与回环 HTTP 管理接口消费 Ignis 能力，O14 走回环白名单适配器，不复制 Ignis 源码。
- [Multica](https://github.com/multica-ai/multica) 使用 Apache-2.0 附加条件许可（Multica License；`server/ee` 与 `packages/ee` 另有条款）。本仓库只通过 Multica CLI/API 使用其能力，不复制代码。
- 第三方来源与许可证逐项见 [Source Map](docs/research/source-map.md)。
