# Ignis Agent Squad 接入模板（E5 / E6 / 小队）

把 Ignis 插件接到 Multica 小队并按周期巡检的可复制模板。全部使用占位符，不含真实密钥。命令参数按 `multica 0.14.1 --help` 核对；静态项（工具名、REST 路径、错误码、env/header 名）已对照 PR #10 实现（`d5931dd`）校订；真实环境实测结果见各目录的「验证状态」与 AC-E5 / AC-E6（AC-E5 于 2026-12-28 由 DEV-164 实测通过）。

## 目录

| 路径 | 内容 | 对应验收 |
|---|---|---|
| `e5-mcp/` | workspace MCP 服务器条目（`${IGNIS_API_KEY}` 占位）与配置、挂载、验证步骤 | AC-E5 |
| `squad/` | 4 个 agent 的 instructions、squad instructions、创建与 skill/MCP 挂载命令 | 小队模板 |
| `e6-autopilot/` | 巡检 autopilot 的 run prompt 与 create / trigger / runs 命令 | AC-E6 |

skill 包在仓库根的 `skills/` 目录（`skills/README.md`）。

## 安装顺序

> 推荐用一条命令完成第 2–5 步（以及可选的 E6）：`node scripts/multica/provision-ignis-squad.mjs --apply --runtime-id <id> --ignis-url <origin> --ignis-key-file <0600 文件> --with-autopilot`。仅 agent 会话（`workspace mcp` / `agent env` 端点 403）时加 `--agent-provision`：改为在 `agent create` 时下发 `custom_env` 与每 agent 的 `mcp_config`。参数、权限与排障见 `squad/README.md`（脚本用法在前，手工步骤保留为排障）。

1. **Ignis 侧**：插件已安装并对目标 vault 启用；容器环境变量 `IGNIS_LOCAL_REST_API_KEY` 已设为随机长密钥（Operator 操作，不入库、不粘贴到评论）。
2. **导入 skill**：按 `skills/README.md` 导入 `ignis-operations`、`ignis-vault-init`、`ignis-vault-audit`。
3. **配置 E5**：按 `e5-mcp/README.md` 添加 workspace MCP 服务器 `ignis`。
4. **创建 agent 与小队**：按 `squad/README.md` 创建 4 个 agent、绑定 skill、挂载 MCP、注入 `IGNIS_API_KEY`，再创建 squad 并设置 instructions。
5. **创建 E6 autopilot**：按 `e6-autopilot/README.md` 创建、手动触发一次，确认 `autopilot runs` 成功且 issue 中有报告。

## 验收对照（静态已验证；真实环境 blocked）

| AC | 验收步骤 | 说明文档 | 静态核对（PR #10 `d5931dd`） | 真实环境 |
|---|---|---|---|---|
| AC-E1 | 导入一个新 skill（或 `ignis-vault-init`）并绑定到 agent → 用现有工具完成一次任务 → `git diff` 为空；`multica skill list --output json` 可见；硬编码扫描 0 命中 | `skills/README.md` | 已完成：工具名、73/73 格、扫描 0 命中、打包、`tests-v1` 45/45 | **blocked**：需真实工作区 + 运行中的插件 |
| AC-E5 | 配好 workspace MCP 并挂到 agent → 真实运行中 `tools/list` 可见且至少一次调用成功 | `templates/e5-mcp/README.md` 步骤 5 | 已完成：端点/header/env 名一致；harness `tools/list` 79 工具 | **verified（2026-12-28，DEV-164）**：agent 会话经 `agent create --custom-env-file --mcp-config-file` 下发 `IGNIS_API_KEY` + per-agent `mcp_config`；真实 `ignis-analyst` 运行可见 79 工具，`vaults_list` / `capabilities_list` 成功（requestId `1edc9ec0…` / `2a8fe094…`）；`${IGNIS_API_KEY}` 在真实运行中展开 |
| AC-E6 | 创建 autopilot → `trigger` → `autopilot runs` 成功且有结果；依赖缺失时错误可见 | `templates/e6-autopilot/README.md` | 已完成：run prompt 工具名均存在；巡检 op 为服务端 op | **blocked**：需真实工作区 + autopilot 创建/触发 |

