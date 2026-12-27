# E5 — 把插件 `/mcp/` 配为 workspace MCP 并挂到 agent

目标（AC-E5）：按本说明把 Ignis 插件的 `/mcp/` 端点配成 Multica workspace MCP 服务器，挂到 agent，并在一次真实运行中确认 `tools/list` 可见且至少一次调用成功。

**验证状态**：CLI 参数按 `multica 0.14.1 --help` 核对（verified）。已对照 PR #10 实现（`d5931dd`）核对静态项：MCP 端点路径 `/api/ext/local-rest-api/mcp/`（`routes.js` 在 `BASE = /api/ext/local-rest-api` 下挂载 `/mcp`）、Bearer 鉴权头名（`Authorization`，可按 `authorizationHeaderName` 配置）、Ignis 侧 env `IGNIS_LOCAL_REST_API_KEY`（`config.js` 读取，不落 `config.json`）、`X-Ignis-Vault` 解析（`policy/engine.js`）；本地 harness 的 `tools/list` 返回 79 个固定工具（18 上游 + 61 新），上游 18 工具的 `inputSchema` 已附加声明可选 v1 参数。**blocked（真实环境）**：`${IGNIS_API_KEY}` 在真实 MCP 会话中的展开与 AC-E5 端到端未执行——需要运行中的 Ignis（部署 PR #10 插件）+ Multica runtime + 真实工作区；ADR-003 的展开结论仅来自 Multica 源码核实。

## 前置

- 本仓库的插件 fork（`plugins/obsidian-ignis-rest-api/`，v1.1.0，PR #10）已部署到 Ignis，并对目标 vault 启用（安装步骤见 DEV-156 的 README）。
- Ignis 经 HTTPS 可达（反代或直连 TLS），MCP 端点路径为 `/api/ext/local-rest-api/mcp/`。
- 工作区有可用 runtime；agent 运行在 Claude Code 或 Codex 上（其他 runtime 的 `${VAR}` 展开未核实，见「故障排查」的回退方案）。
- 以下步骤 1、2 由 Operator（agent 的人类 owner 或 workspace owner/admin）执行——agent 自身调用 env 端点会被拒（403）。

## 密钥链路

```text
Ignis 容器 env  IGNIS_LOCAL_REST_API_KEY=<随机长密钥>
        │ 同一值
        ▼
每个 agent 的 custom_env  IGNIS_API_KEY=<同一密钥>
        │ 由 MCP 配置 header 引用
        ▼
workspace MCP 条目 ignis  Authorization: Bearer ${IGNIS_API_KEY}
```

变量名固定为 `IGNIS_API_KEY`（所有 agent 同名，共享 MCP 条目才能复用）。密钥不入库、不入 skill、不进 issue 或日志。

## 步骤 1 — 在 Ignis 侧设置插件密钥（Operator）

1. 生成一个随机长密钥（本机执行，例如 `openssl rand -hex 32`），只写入 Ignis 容器的环境变量 `IGNIS_LOCAL_REST_API_KEY`。
   - 插件优先读这个环境变量，不落 `dataDir/config.json`。
2. 重启或重载插件使密钥生效；确认插件已对目标 vault 启用。
3. 不要把密钥值粘贴到 issue、评论、PR、仓库文件或截图里。

## 步骤 2 — 把密钥注入每个 agent 的 `custom_env`（Operator）

对每个需要 Ignis 的 agent 重复：

1. 读出现有变量（默认掩码为 `****`；不要加 `--show-values`）：

   ```bash
   multica agent env get <agent-id> --output json
   ```

2. 把输出里的 `****` 占位与新增的 `IGNIS_API_KEY` 合在一个 JSON 对象里，写入一个仅自己可读的临时文件（权限 0600），例如 `ignis-agent-env.json`：

   ```json
   {"EXISTING_KEY": "****", "IGNIS_API_KEY": "<与 Ignis 侧相同的密钥>"}
   ```

   没有其他已有键时只保留 `IGNIS_API_KEY`。`env set` 是整表替换；`****` 在**同一 agent** 上表示保留原值。

3. 写入并清理临时文件：

   ```bash
   multica agent env set <agent-id> --custom-env-file ./ignis-agent-env.json --output json
   rm ./ignis-agent-env.json
   multica agent env get <agent-id> --output json
   ```

   预期：`agent env get` 能看到 `IGNIS_API_KEY`，值显示为 `****`。`env set` 与 `env get` 每次调用都会留审计。

## 步骤 3 — 添加 workspace MCP 服务器 `ignis`

1. 复制 `templates/e5-mcp/ignis-mcp.json` 到一个不在 git 跟踪范围内的本地文件（如仓库外的 `ignis-mcp.json`），替换占位符：
   - `<ignis-host>`：Ignis 主机（非 443 端口时写 `host:port`）。
   - `<vault-id>`：vault id；单 vault 或插件配置了 `defaultVault` 时，**可以删掉整个 `X-Ignis-Vault` 头**。多 vault 时保留该头并填一个已启用 vault id；需要按 agent 区分 vault 时，建多个条目（如 `ignis-<vault-id>`）分别挂载。
   - 保留 `"Authorization": "Bearer ${IGNIS_API_KEY}"` 原样；不要写默认值或夹杂其他文本（`${NAME:-default}` 或混合文本不会被展开，见 ADR-003）。
2. 添加。`--server-config-file` 的 payload 是**单个 server 条目**（`mcpServers.<name>` 下的对象），不是 `{"mcpServers":{...}}` 包装：

   ```bash
   multica workspace mcp add ignis --server-config-file ./ignis-mcp.json --output json
   multica workspace mcp list --output json
   ```

   从 `workspace mcp list` 的 `[{"id","name","transport"}]` 里取 `name` 为 `ignis` 的 `id`，即下面的 `<server-id>`。已存配置只写不回显：`list` 只返回名称与传输方式，不会回显 URL 或 header，请自行保留填好的本地文件（且不要提交）。

## 步骤 4 — 挂到每个 agent

workspace MCP 条目本身不下发给任何 agent，必须显式分配：

```bash
multica agent mcp add <agent-id> <server-id> --output json
multica agent mcp list <agent-id> --output json
```

预期：`agent mcp list` 列出 `ignis` 且为启用状态。它与 agent 自己的 `mcp_config`（`multica agent update --mcp-config-file`）是两层，claim 时合并，同名冲突时 agent 自己的条目胜出——把 `ignis` 只放在 workspace 库，不要同时在 `mcp_config` 里写同名条目。

## 步骤 5 — 验证（AC-E5）

1. 在一个已挂载 `ignis` 的 agent 上发起一次运行（issue 或对话），提示词例如：

   ```text
   调用 capabilities_list 与 vaults_list，回复你看到的 Ignis 工具名（至少列出 5 个）和你解析到的 vault id。不要输出任何环境变量或密钥。
   ```

2. 预期结果：
   - `tools/list` 可见 79 个固定工具（18 个上游工具 + 61 个新工具；有已注册扩展时另计扩展工具），例如 `capabilities_list`、`vaults_list`、`vault_list`、`vault_read`、`folder_create`、`trash_list`。
   - 至少一次 `tools/call` 成功（如 `capabilities_list` 返回 `apiVersion: "1"`、`policy`、`coreOps`（79 项））。
   - 回复中没有出现密钥值。
3. 记录证据供 AC-E5 验收：agent 回复、运行时间、`requestId`（可用 `audit_list` 或 `GET /audit?requestId=` 对照审计）。

## 故障排查

| 现象 | 可能原因 | 处理 |
|---|---|---|
| 调用返回 `401` / `40101` | `IGNIS_API_KEY` 与 Ignis 的 `IGNIS_LOCAL_REST_API_KEY` 不一致；或变量未注入 | 用 `multica agent env get <agent-id>` 确认键存在（值为 `****`）；按步骤 1–2 写入同一密钥 |
| 请求里出现字面量 `${IGNIS_API_KEY}` 或鉴权失败 | runtime 不展开 `${VAR}`（非 Claude Code/Codex）；或 header 写成 `${NAME:-default}`、夹杂文本 | 换受支持的 runtime；或回退为在存储配置里写密钥字面量（只存在于 Multica 存储，不入库、不写评论；轮换需整份替换） |
| 端点 404 | 插件未对目标 vault 启用；URL 路径写错（需 `/api/ext/local-rest-api/mcp/`） | 检查插件启用状态与 URL |
| `40401 VAULT_NOT_FOUND` | `X-Ignis-Vault` 不是已启用 vault id | 用 `vaults_list` 取正确的 vault id |
| `40097 VAULT_AMBIGUOUS` | 多 vault 且未指定 vault | 加 `X-Ignis-Vault`，或每次工具调用传 `vault` 参数 |
| agent 看不到 `ignis` 工具 | 未执行 `agent mcp add`、被 `agent mcp disable`、或 agent 自身 `mcp_config` 同名覆盖 | `agent mcp list <agent-id>` 检查；移除同名私有条目 |
| 缺少新对象工具（如 `folder_create`） | 运行的是未合入 fork 的旧插件 | 确认部署的是 PR #10 的插件 fork（v1.1.0；`tools/list` 应为 79 个固定工具） |
| `50301 BRIDGE_OFFLINE` | 该 vault 没有打开的 Ignis 浏览器标签页 | 打开 Ignis 标签页后重试；核心文件操作不受影响 |
