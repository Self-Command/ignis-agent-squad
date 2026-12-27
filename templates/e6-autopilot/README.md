# E6 — 示例 autopilot：周期巡检 vault

目标（AC-E6）：创建一个 autopilot → `trigger` 立即运行 → `autopilot runs` 显示成功且有结果；依赖缺失时错误可见、不静默失败。

模式：`create_issue`，周期触发（cron），由小队队长加载 `ignis-vault-audit` 执行只读巡检，并把报告留在新建的 issue 里。插件不感知 autopilot，也不新增入口（契约 §9.6）。

**验证状态**：命令参数按 `multica 0.14.1 --help` 核对（verified）。已对照 PR #10 实现（`d5931dd`）核对静态项：`run-prompt.md` 与 `ignis-vault-audit` 引用的工具名（`capabilities_list`、`vault_info`、`link_broken`、`trash_list`、`trash_export`、`graph_query`）均存在且为服务端 op；巡检字段与错误码一致。**blocked（真实环境）**：`create` / `trigger` / `runs` 的端到端执行**未运行**——会创建真实 autopilot 与运行，需在 PR #10 插件部署、E5 与小队模板安装后由 Operator 在真实工作区执行并记录 AC-E6 证据。

## 前置

- `templates/e5-mcp/README.md` 已完成：workspace MCP `ignis` 已挂到小队各 agent，`IGNIS_API_KEY` 已注入。
- `templates/squad/README.md` 已完成：squad 已创建，队长绑定了 `ignis-operations` 与 `ignis-vault-audit`。
- 记下 squad id（`multica squad list --output json` 或 `squad get`）。

## 步骤 1 — 创建 autopilot

```bash
SQUAD_ID="<squad id>"
RUN_PROMPT="$(cat templates/e6-autopilot/run-prompt.md)"

multica autopilot create \
  --title "Ignis vault 健康巡检" \
  --description "$RUN_PROMPT" \
  --squad-id "$SQUAD_ID" \
  --mode create_issue \
  --issue-title-template "Ignis vault 巡检 {{date}}" \
  --output json
```

说明：

- `--description` 就是运行提示词（run prompt）；内容来自 `templates/e6-autopilot/run-prompt.md`。
- `--squad-id` 与 `--agent`、`--squad` 三选一，必须且只能给一个；用 UUID 避免重名歧义。
- `--mode create_issue` 让每次运行创建一个分配给小队的 issue，报告有固定落点、可在看板追溯。若改用 `run_only`，不会创建 issue，必须在 run prompt 里写明报告写到哪里。
- `--issue-title-template` 只支持 `{{date}}`（UTC，`YYYY-MM-DD`）；其它 `{{...}}` 会在创建时被拒绝。
- 可选：`--project <project-id>` 把生成的 issue 放进指定项目；`--subscriber <member>` 通知某位成员。

从返回的 JSON 取 autopilot `id`，设为 `AP_ID`。

## 步骤 2 — 添加定时触发器

```bash
multica autopilot trigger-add "$AP_ID" \
  --kind schedule \
  --cron "0 9 * * 1" \
  --timezone Asia/Shanghai \
  --output json
```

- `"0 9 * * 1"` 表示每周一 09:00；按需要改 cron。
- 必须显式传 IANA 时区（如 `Asia/Shanghai`）；不传时按 UTC 运行。
- webhook 替代：`multica autopilot trigger-add "$AP_ID" --kind webhook --label "<label>" --output json`。未配置事件过滤的 webhook 会接受每个事件，建议用 `--event-filters-file <file>` 限定。

## 步骤 3 — 立即触发一次（AC-E6）

```bash
multica autopilot trigger "$AP_ID" --output json
```

- 只有返回状态为 `issue_created` 或 `running` 才算已派发；`skipped` 表示没有派发，读返回里的 `failure_reason`。未启动时命令以非零退出。
- `trigger` 是真实副作用（会启动一次运行），只在要验收或需要立即执行时使用。

## 步骤 4 — 查看运行结果

```bash
multica autopilot runs "$AP_ID" --output json
multica autopilot list --output json
```

预期：

- `autopilot runs` 出现一次成功运行并带有结果；`create_issue` 模式下对应 issue 已创建并分配给小队。
- 该 issue 里是 `ignis-vault-audit` 的报告（概况、断链、回收站、链接图、错误表、建议）；失败时是明确的 FAILED 报告，含 `errorCode`、`message`、`requestId`。
- `autopilot list` 的 `LAST_STATUS` 为成功；`STATUS=active` 但 `LAST_STATUS=failed` 说明 autopilot 在失败，去看 `runs` 里的失败原因。

## 依赖缺失时如何可见（不静默失败）

| 依赖缺失 | 表现 | 在哪里看到 |
|---|---|---|
| runtime 离线 / 队长不可用 / 配额不足 | 运行未派发（`skipped` 或失败，带 `failure_reason`） | `multica autopilot runs "$AP_ID" --output json` |
| `ignis` MCP 未挂到小队 agent | agent 没有 Ignis 工具；run prompt 要求把不可用写进 issue 并标 FAILED | 新建的 issue |
| `IGNIS_API_KEY` 缺失或与插件不一致 | 工具返回 `40101`；issue 报告含错误码与 `requestId` | 新建的 issue |
| 插件未加载 / 无已启用 vault | `50300` 或连接失败；issue 报告标 FAILED | 新建的 issue |
| 某小节所用能力失败（如 `41310`、`50301`） | 该小节标 FAILED，错误表记录错误码；其余小节继续 | 新建的 issue |

巡检使用的 `capabilities_list`、`vault_info`、`link_broken`、`trash_list`、`trash_export`、`graph_query` 都是服务端 op，不依赖打开的 Ignis 浏览器标签页；标签页关闭不影响巡检完成。

## 管理

```bash
# 暂停 / 恢复
multica autopilot update "$AP_ID" --status paused --output json
multica autopilot update "$AP_ID" --status active --output json

# 查看触发器
multica autopilot trigger-list "$AP_ID" --output json
```

修改提示词用 `multica autopilot update "$AP_ID" --description "$(cat templates/e6-autopilot/run-prompt.md)" --output json`。
