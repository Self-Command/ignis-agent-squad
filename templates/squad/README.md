# 小队模板 — Ignis Agent Squad

4 个 agent + 1 个 squad：把 Ignis 的操作矩阵按操作族分给唯一 owner，由队长分派与汇总。

**验证状态**（2026-12-28，真实工作区 `项目开发` `c966b9f9-0709-456b-b1f9-80b16ecd9b61`，`multica 0.14.1`）：
- **verified（默认路径，owner 会话）**：2026-12-27 `--dry-run` 与 `--apply` 在工作区运行。`--apply` 创建 3 个 skill、4 个 agent（含 skill 绑定）、squad `ignis-agent-squad`（4 名成员 + instructions）、E6 autopilot 与 schedule 触发器，校验 17 项 PASS；第二次 `--apply` 创建 0、更新 0（无重复对象）。
- **verified（`--agent-provision`，仅 agent 会话）**：2026-12-28（DEV-164）在工作区以 agent 会话运行——`workspace mcp add` 与 `agent env get/set` 均为 403。`--apply --agent-provision` 归档旧 4 个 agent（不删除）并用 `agent create --custom-env-file --mcp-config-file` 重建同名 agent，下发 `IGNIS_API_KEY` 与每 agent 的 `mcp_config`（`mcpServers.ignis`），迁移 skill 绑定与 squad 成员 / role / leader，移除旧成员；校验全部 PASS。第二次 `--apply`（不带密钥）创建 0、更新 0。随后真实 `ignis-analyst` 运行可见 79 个 Ignis MCP 工具，`vaults_list`（`ignis-qa-vault` / `ignis-qa-second`）与 `capabilities_list`（`apiVersion=1`，79 coreOps）均成功，Ignis 服务端日志 requestId `1edc9ec0-444e-43da-bbb7-e5a67c05fa65`、`2a8fe094-2e00-4941-a13f-3c1c9ea70733`。真实密钥值未出现在仓库、日志或输出中，仓库 secret scan 0 命中。
- **blocked（默认路径在 agent 会话下）**：agent 会话调用 `workspace mcp add/update`、`agent env get/set`、`agent update --mcp-config-file` 返回 exit 3（403）——workspace MCP 库需要 workspace owner/admin，custom_env 需要 agent owner 或 workspace owner/admin。agent 会话请用 `--agent-provision`；默认路径可在 owner/admin 会话重跑同一 `--apply` 补齐（脚本幂等）。
- 手工命令参数按 `multica 0.14.1 --help` 核对；agent instructions 引用的工具名与 `ignis-operations` 已对照 PR #10 实现（`d5931dd`）。AC-E5 端到端实测证据见 `docs/qa/acceptance-report.md`（DEV-164）。

## 一键创建（推荐）

仓库自带编排脚本 `scripts/multica/provision-ignis-squad.mjs`（仓库根目录运行；Node.js 20+，零依赖）。一条命令完成：

1. 导入 `skills/` 下 3 个 skill：`ignis-operations`、`ignis-vault-init`、`ignis-vault-audit`
2. 创建/复用 workspace MCP 服务器 `ignis`（`Authorization: Bearer ${IGNIS_API_KEY}`，形状见 `templates/e5-mcp/ignis-mcp.json`）
3. 创建/更新 4 个 agent（instructions 取 `templates/squad/agents/*.md`；`--runtime-id` 为参数）
4. 绑定 skill、挂载 MCP、注入 `IGNIS_API_KEY`（agent `custom_env`）
5. 创建/复用 squad `ignis-agent-squad`，写入 squad instructions 与 3 名成员 role（队长创建时自动加入）
6. 加 `--with-autopilot` 时创建/更新 E6 巡检 autopilot 与 schedule 触发器
7. 结束时校验并打印 squad 成员、每个 agent 的 skill 绑定 / MCP 挂载 / custom_env、autopilot

### 前置

1. 已按根目录 README「快速开始」部署插件并对目标 vault 启用；Ignis 容器的 `IGNIS_LOCAL_REST_API_KEY` 已设置。
2. 本机有 `multica` CLI 并已登录：`multica auth status`。**权限**：workspace MCP 库（`workspace mcp add/update`）需要 workspace owner/admin 会话；agent `custom_env`（`agent env get/set`）需要 agent owner 或 workspace owner/admin 会话。agent 自身会话调用这两处会返回 403。
3. 一个可用 runtime 的 id：`multica runtime list --output json`。MCP header 里的 `${IGNIS_API_KEY}` 展开在 Claude Code 与 Codex runtime 上已核实（见 `templates/e5-mcp/README.md`）。
4. 插件 API Key：放进仅属主可读的文件（POSIX `chmod 600`；内容为密钥本身，或含 `IGNIS_API_KEY=...` 行），或临时放进环境变量 `IGNIS_API_KEY`。**不要写进仓库、命令行参数、issue 或日志。**

### 用法

```bash
# 1) 预览：读取当前工作区并打印计划，不修改任何对象
node scripts/multica/provision-ignis-squad.mjs --dry-run \
  --runtime-id <runtime-id> \
  --ignis-url https://ignis.example.com \
  --vault <vault-id>

# 2) 执行：创建/更新小队并校验（含 E6 巡检 autopilot）
node scripts/multica/provision-ignis-squad.mjs --apply \
  --runtime-id <runtime-id> \
  --ignis-url https://ignis.example.com \
  --vault <vault-id> \
  --ignis-key-file ./ignis.env \
  --with-autopilot

# 3) 仅 agent 会话（workspace MCP / agent env 端点 403）：改走 agent create 的 custom_env + mcp_config
node scripts/multica/provision-ignis-squad.mjs --apply --agent-provision \
  --runtime-id <runtime-id> \
  --ignis-url https://ignis.example.com \
  --vault <vault-id> \
  --ignis-key-file ./ignis.env

# 全部参数与退出码
node scripts/multica/provision-ignis-squad.mjs --help
```

`--ignis-url` 只填 Ignis 源地址（`scheme://host[:port]`），脚本拼接 `/api/ext/local-rest-api/mcp/`。`--vault` 可选，写入 MCP 配置的 `X-Ignis-Vault` 头（多 vault 时使用）。未给 `--apply` 时默认按 `--dry-run` 运行。

| 参数 | 说明 |
|---|---|
| `--dry-run` / `--apply` | 只打印计划 / 真正修改工作区（只有 `--apply` 会创建对象） |
| `--runtime-id <id>` | 必填；新建 agent 使用的 runtime id |
| `--ignis-url <origin>` | 必填；Ignis 源地址（http/https） |
| `--vault <vault-id>` | 可选；MCP 配置的 `X-Ignis-Vault` 头 |
| `--ignis-key-file <path>` | 可选；读取 `IGNIS_API_KEY` 的 0600 文件（优先于环境变量） |
| `--with-autopilot` | 创建/校验 E6 巡检 autopilot 与 schedule 触发器 |
| `--autopilot-cron` / `--autopilot-timezone` | 默认 `"0 9 * * 1"` / `Asia/Shanghai` |
| `--project-id <id>` | 可选；autopilot 创建的 issue 归属项目 |
| `--mcp-name` / `--squad-name` | 默认 `ignis` / `ignis-agent-squad` |
| `--visibility` | `workspace`（默认，小队成员可被 workspace 内调用）或 `private` |
| `--update-mcp` | 同名 MCP 已存在时用当前参数替换配置（默认复用、不改配置） |
| `--update-skills` | 同名 skill 已存在时用本地 `SKILL.md` 更新内容与描述 |
| `--force-key` | agent 已有 `IGNIS_API_KEY` 时也重新写入 |
| `--skip-env` | 跳过 custom_env 注入与校验（密钥由 owner 另行设置时使用） |
| `--agent-provision` | 仅用 agent 会话可用的路径：不写 workspace MCP 库，也不调用 `agent env set` / `agent update --mcp-config-file`；改为在 `multica agent create` 时用 `--custom-env-file` 与 `--mcp-config-file` 下发 `IGNIS_API_KEY` 与每 agent 的 `mcp_config`（`mcpServers.ignis`）。已有 agent 缺少 custom_env 或 mcp_config 时：先归档旧 agent（`agent archive`，不删除），再创建同名新 agent，随后迁移 skill 绑定、squad 成员 role 与 leader，并移除指向旧成员的 squad 行 |
| `--workspace-id <id>` | 指定工作区（默认用 CLI 当前工作区） |

### 幂等、失败与退出码

- **幂等**：按名称复用/更新已有对象；重复运行不产生重复 skill、MCP、agent、squad、成员、skill 绑定、autopilot 或 schedule 触发器。`agent skills add` 只补缺失绑定（不删除其它绑定）；`agent mcp add` 重复调用无副作用。`--agent-provision` 下已带 `custom_env` 与 `mcp_config` 的 agent 视为最新、不再重建；缺其一的 agent 会被替换（旧 agent 归档保留，可 `multica agent restore`）。替换时先归档旧 agent 再创建同名新 agent；若创建失败会自动 `agent restore` 回滚旧 agent。
- **失败行为**：某一步失败时，依赖它的动作标为 `blocked`，无关步骤继续执行；结束时打印未完成项与校验结果，退出码 `1`。修复原因（如换成 workspace owner 会话）后重跑同一命令即可补齐。
- **校验（`--agent-provision`）**：不使用 `agent mcp list` / `agent env get`（per-agent `mcp_config` 与 workspace MCP 挂载是两层，后者在 agent 会话下 403）；改为校验每个名册 agent 的 `mcp_config_redacted=true`、`has_custom_env=true` / `custom_env_key_count≥1`（`multica agent list --include-archived`）、唯一 active 实例、skill 绑定（`agent skills list`）与 squad 成员 / role / leader。
- **退出码**：`0` 成功（或 `--dry-run` 成功）；`1` 有步骤或校验失败；`2` 参数错误或预检失败（未登录、runtime 不存在、模板缺失、`--apply` 缺密钥），此时未修改工作区。
- **安全**：密钥只从环境变量或 0600 文件读取；输出中遮盖为 `****`，不出现在命令行参数、仓库或日志。MCP 配置只写占位符 `Bearer ${IGNIS_API_KEY}`；custom_env 经 0600 临时文件传给 `agent env set`（或 `agent create --custom-env-file`），调用后立即删除。

## 名册与挂载

| Agent | 角色 | `--role`（squad 名册显示） | 绑定 skill | MCP | custom_env |
|---|---|---|---|---|---|
| `ignis-lead` | 队长：分派、汇总、直接执行只读巡检 | `leader`（创建 squad 时自动加入） | `ignis-operations`、`ignis-vault-audit` | `ignis` | `IGNIS_API_KEY` |
| `ignis-vault-ops` | 内容操作（O2–O9, O15） | `Vault content operations` | `ignis-operations`、`ignis-vault-init` | `ignis` | `IGNIS_API_KEY` |
| `ignis-analyst` | 只读查询与报表（O1-R, O3-Q, O6-R, O7-Q/E, O9-Q/E, O10） | `Read-only queries and reports` | `ignis-operations`、`ignis-vault-audit` | `ignis` | `IGNIS_API_KEY` |
| `ignis-admin` | 配置与执行（O11–O14） | `Plugin/server configuration and commands` | `ignis-operations` | `ignis` | `IGNIS_API_KEY` |

Agent 指令在 `templates/squad/agents/<name>.md`；squad 协作策略在 `templates/squad/squad-instructions.md`。脚本按本表创建；手工执行时同样以本表为准。

`--agent-provision` 下 `MCP` 列是每个 agent 自己的 `mcp_config`（`{"mcpServers":{"ignis":{...}}}`，`multica agent create --mcp-config-file`），不是 workspace MCP 库条目；因此 `multica agent mcp list` 为空是预期，校验以 `multica agent list` 的 `mcp_config_redacted=true` 为准。

## 手工步骤（排障用）

脚本不可用、需要逐步核对或排障时，按下面的命令手工执行。命令在 bash 中运行；先把尖括号占位符替换成真实值（不要提交填好的文件）。

### 前置

1. 已按根目录 `templates/README.md` 完成：插件部署并启用；`IGNIS_LOCAL_REST_API_KEY` 已设置。
2. 已按 `skills/README.md` 导入三个 skill，并记下各自的 skill id。
3. 已按 `templates/e5-mcp/README.md` 添加 workspace MCP 服务器 `ignis`，并记下 server id。
4. 从 `multica runtime list --output json` 取一个可用 runtime 的 `runtime_id`。

### 1. 准备变量

```bash
RUNTIME_ID="<runtime id>"
SKILL_OPS="<ignis-operations 的 skill id>"
SKILL_INIT="<ignis-vault-init 的 skill id>"
SKILL_AUDIT="<ignis-vault-audit 的 skill id>"
IGNIS_MCP_SERVER_ID="<workspace mcp list 中 ignis 的 server id>"
```

### 2. 创建 4 个 agent

`--instructions` 从文件读取；`--description` 是目录摘要，运行时行为由 `--instructions` 决定。`--visibility workspace` 让小队成员可被 workspace 内调用（脚本默认同样如此）。

```bash
multica agent create --name ignis-lead --runtime-id "$RUNTIME_ID" --visibility workspace \
  --description "Ignis 小队队长：拆解任务、按操作族分派、汇总交付；只读巡检直接执行" \
  --instructions "$(cat templates/squad/agents/ignis-lead.md)" --output json

multica agent create --name ignis-vault-ops --runtime-id "$RUNTIME_ID" --visibility workspace \
  --description "Ignis vault 内容操作：笔记、文件夹、附件、属性、标签、链接、Canvas、Bases、回收站" \
  --instructions "$(cat templates/squad/agents/ignis-vault-ops.md)" --output json

multica agent create --name ignis-analyst --runtime-id "$RUNTIME_ID" --visibility workspace \
  --description "Ignis 只读查询与分析：搜索、链接图、Bases/Dataview 报表、vault 巡检" \
  --instructions "$(cat templates/squad/agents/ignis-analyst.md)" --output json

multica agent create --name ignis-admin --runtime-id "$RUNTIME_ID" --visibility workspace \
  --description "Ignis 配置与执行：插件设置与备份、命令、扩展、服务器设置" \
  --instructions "$(cat templates/squad/agents/ignis-admin.md)" --output json
```

从每条返回的 JSON 里取 `id`，设为 `LEAD_ID`、`VAULT_OPS_ID`、`ANALYST_ID`、`ADMIN_ID`。创建 agent 不会自动绑定任何 skill 或 MCP，下面两步单独做。

### 3. 绑定 skill（`add` 为追加）

```bash
multica agent skills add "$LEAD_ID" --skill-ids "$SKILL_OPS,$SKILL_AUDIT" --output json
multica agent skills add "$VAULT_OPS_ID" --skill-ids "$SKILL_OPS,$SKILL_INIT" --output json
multica agent skills add "$ANALYST_ID" --skill-ids "$SKILL_OPS,$SKILL_AUDIT" --output json
multica agent skills add "$ADMIN_ID" --skill-ids "$SKILL_OPS" --output json
```

不要用 `skills set`：它会清空并替换全部绑定。

### 4. 挂载 workspace MCP

workspace MCP 条目不会自动下发给任何 agent：

```bash
for ID in "$LEAD_ID" "$VAULT_OPS_ID" "$ANALYST_ID" "$ADMIN_ID"; do
  multica agent mcp add "$ID" "$IGNIS_MCP_SERVER_ID" --output json
done
```

### 5. 注入 `IGNIS_API_KEY`（Operator / agent owner 执行）

对 4 个 agent 分别按 `templates/e5-mcp/README.md` 步骤 2 操作：`agent env get <agent-id> --output json`（掩码 `****`）→ 合并已有键与 `IGNIS_API_KEY` 写入 0600 文件 → `multica agent env set <agent-id> --custom-env-file ./ignis-agent-env.json --output json` → 删除临时文件。

若每个 agent 都没有其他自定义变量，同一份 `env` 文件可复用；若某个 agent 已有其它键，先合并它自己的 `****` 项再写。agent 自身无法读取或写入 env（403），这一步只能由人类 owner 或 workspace owner/admin 执行。

### 6. 创建 squad 并设置策略

```bash
multica squad create --name ignis-agent-squad --leader "$LEAD_ID" \
  --description "操作自托管 Ignis/Obsidian vault 的 Multica 小队" --output json
```

从返回里取 `id` 设为 `SQUAD_ID`。创建时会自动把队长加为成员（role `leader`）。

```bash
multica squad update "$SQUAD_ID" --instructions "$(cat templates/squad/squad-instructions.md)" --output json

multica squad member add "$SQUAD_ID" --member-id "$VAULT_OPS_ID" --type agent --role "Vault content operations" --output json
multica squad member add "$SQUAD_ID" --member-id "$ANALYST_ID" --type agent --role "Read-only queries and reports" --output json
multica squad member add "$SQUAD_ID" --member-id "$ADMIN_ID" --type agent --role "Plugin/server configuration and commands" --output json
```

### 7. 核对

```bash
multica squad get "$SQUAD_ID" --output json
multica squad member list "$SQUAD_ID" --output json
multica agent skills list "$LEAD_ID" --output json
multica agent mcp list "$LEAD_ID" --output json
```

预期：squad 有 4 名成员；每个 agent 的 skill 绑定与 MCP 分配与本页名册一致。`squad briefs "$SQUAD_ID"` 可查看队长与成员收到的简报。

## 下一步

- 创建巡检 autopilot：`templates/e6-autopilot/README.md`（脚本 `--with-autopilot` 会自动创建，并添加默认 schedule 触发器 `"0 9 * * 1"` `Asia/Shanghai`）。
- 验收实测：按 `skills/README.md` 与 `templates/e5-mcp/README.md` 步骤 5 跑一次真实任务，记录 `git diff` 为空（AC-E1）与 `tools/list` / `tools/call` 结果（AC-E5；2026-12-28 已用 `--agent-provision` + `ignis-analyst` 运行验证，见 `docs/qa/acceptance-report.md`）。
