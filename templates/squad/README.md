# 小队模板 — Ignis Agent Squad

4 个 agent + 1 个 squad：把 Ignis 的操作矩阵按操作族分给唯一 owner，由队长分派与汇总。

**验证状态**：命令参数按 `multica 0.14.1 --help` 核对（verified）；agent instructions 引用的工具名与 `ignis-operations` 均已对照 PR #10 实现（`1459d58`）。**blocked（真实环境）**：本模板未在真实工作区执行创建（会创建 agent/squad，属工作区变更，由 Operator 按需执行）；端到端验证并入 AC-E5 / AC-E6。

## 名册与挂载

| Agent | 角色 | `--role`（squad 名册显示） | 绑定 skill | MCP | custom_env |
|---|---|---|---|---|---|
| `ignis-lead` | 队长：分派、汇总、直接执行只读巡检 | `Squad leader`（创建 squad 时自动加入） | `ignis-operations`、`ignis-vault-audit` | `ignis` | `IGNIS_API_KEY` |
| `ignis-vault-ops` | 内容操作（O2–O9, O15） | `Vault content operations` | `ignis-operations`、`ignis-vault-init` | `ignis` | `IGNIS_API_KEY` |
| `ignis-analyst` | 只读查询与报表（O1-R, O3-Q, O6-R, O7-Q/E, O9-Q/E, O10） | `Read-only queries and reports` | `ignis-operations`、`ignis-vault-audit` | `ignis` | `IGNIS_API_KEY` |
| `ignis-admin` | 配置与执行（O11–O14） | `Plugin/server configuration and commands` | `ignis-operations` | `ignis` | `IGNIS_API_KEY` |

Agent 指令在 `templates/squad/agents/<name>.md`；squad 协作策略在 `templates/squad/squad-instructions.md`。

## 前置

1. 已按根目录 `templates/README.md` 完成：插件部署并启用；`IGNIS_LOCAL_REST_API_KEY` 已设置。
2. 已按 `skills/README.md` 导入三个 skill，并记下各自的 skill id。
3. 已按 `templates/e5-mcp/README.md` 添加 workspace MCP 服务器 `ignis`，并记下 server id。
4. 从 `multica runtime list --output json` 取一个可用 runtime 的 `runtime_id`。

## 创建步骤

以下命令在 bash 中执行。先把尖括号占位符替换成真实值（不要提交填好的文件）。

### 1. 准备变量

```bash
RUNTIME_ID="<runtime id>"
SKILL_OPS="<ignis-operations 的 skill id>"
SKILL_INIT="<ignis-vault-init 的 skill id>"
SKILL_AUDIT="<ignis-vault-audit 的 skill id>"
IGNIS_MCP_SERVER_ID="<workspace mcp list 中 ignis 的 server id>"
```

### 2. 创建 4 个 agent

`--instructions` 从文件读取；`--description` 是目录摘要，运行时行为由 `--instructions` 决定。

```bash
multica agent create --name ignis-lead --runtime-id "$RUNTIME_ID" \
  --description "Ignis 小队队长：拆解任务、按操作族分派、汇总交付；只读巡检直接执行" \
  --instructions "$(cat templates/squad/agents/ignis-lead.md)" --output json

multica agent create --name ignis-vault-ops --runtime-id "$RUNTIME_ID" \
  --description "Ignis vault 内容操作：笔记、文件夹、附件、属性、标签、链接、Canvas、Bases、回收站" \
  --instructions "$(cat templates/squad/agents/ignis-vault-ops.md)" --output json

multica agent create --name ignis-analyst --runtime-id "$RUNTIME_ID" \
  --description "Ignis 只读查询与分析：搜索、链接图、Bases/Dataview 报表、vault 巡检" \
  --instructions "$(cat templates/squad/agents/ignis-analyst.md)" --output json

multica agent create --name ignis-admin --runtime-id "$RUNTIME_ID" \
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

### 5. 注入 `IGNIS_API_KEY`（Operator 执行）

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

- 创建巡检 autopilot：`templates/e6-autopilot/README.md`。
- 验收实测（**blocked**，需真实环境）：按 `skills/README.md` 与 `templates/e5-mcp/README.md` 步骤 5 跑一次真实任务，记录 `git diff` 为空（AC-E1）与 `tools/list` 结果（AC-E5）。
