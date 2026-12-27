# Acceptance suite — Ignis Agent Squad v1

AC 1:1 验收的**证据与回归守护**层：矩阵绑定（`docs/qa/acceptance-matrix.md`）、逐 AC 状态与证据（`docs/qa/acceptance-report.md`）、逐格 CI 记录（`docs/acceptance/v1-acceptance-report.md`）、契约/静态检查与运行时测试夹具。零依赖，使用 Node 内置 `node:test`（Node ≥ 22）。

## 运行

```bash
# CI 使用的入口（只跑 tests/acceptance 下的 *.test.mjs）
node scripts/ci/acceptance-suite.mjs
# 或显式指定文件（注意：Node 24 不接受目录参数；仓库根裸 `node --test` 会连插件自带测试一起跑）
node --test "tests/acceptance/*.test.mjs" "tests/acceptance/runtime/*.test.mjs" "tests/acceptance/impl/*.test.mjs"

# 静态检查汇总（G1/G2/G3/G4-secret/G5）；--strict 让 blocked/incomplete 也退出 1
node tests/acceptance/run-static.mjs [--json]
node tests/acceptance/run-static.mjs --check-refs --run-upstream

# 生成 / 校验 1:1 矩阵文档
node tests/acceptance/generate-matrix.mjs
node tests/acceptance/generate-matrix.mjs --check

# 生成 / 校验逐格验收记录（CI AC-G6 门禁读取 docs/acceptance/v1-acceptance-report.md）
node tests/acceptance/generate-acceptance-records.mjs
node tests/acceptance/generate-acceptance-records.mjs --check
node scripts/ci/acceptance-records.mjs

# 验收环境预检（只读；不打印密钥）与 AC-E5 真实 MCP 会话
node tests/acceptance/runtime/preflight.mjs [--json]
node tests/acceptance/runtime/e5-mcp.mjs [--json] [--agent-mcp]
```

## 目录

| 路径 | 作用 |
|---|---|
| `generate-matrix.mjs` + `lib/matrix.mjs` | 从 PRD §7.1/§8.2/§9/§10 与契约 §5/§8 派生 88 行 1:1 矩阵，写入 `docs/qa/acceptance-matrix.md` |
| `generate-acceptance-records.mjs` | 从 `data/cell-results.json` 生成 `docs/acceptance/v1-acceptance-report.md`（CI 门禁 `scripts/ci/acceptance-records.mjs` 期望的 `Cell / AC / Result / Evidence` 表，74 行 = 73 v1 + O14-X） |
| `data/cell-results.json` | 逐格结果（`PASS` / `FAIL` / `BLOCKED`）+ 证据；运行验收后先改这里再重新生成记录 |
| `data/extra-acs.json` | AC-E1–E8、AC-G1–G7 的验收绑定（格、op、机制、检查 ID） |
| `data/extra-tests.json` | 架构 §7 hand-off 的额外必测（`X-*`），全部关联到某个 AC |
| `data/static-checks.json` | 静态/契约检查登记表（`S-*`），供报告 guard 校验 |
| `data/upstream-tests-manifest.json` | 上游 `Sxin0v0/obsidian-ignis-rest-api@a0e793f` 的 8 个测试 + 7 个许可证/署名文件的 sha256 清单 |
| `lib/` | PRD / 契约解析器、矩阵构建与渲染 |
| `static/secret-scan.mjs` | `S-G4-secret-scan`：仓库级 secret scan（命中值只输出掩码预览；sha256 未改的上游文件跳过） |
| `static/scan-g1-admin-plane.mjs` | `S-G1-admin-plane` / `S-E1-skill-constraints`：管理面直连、`lib/admin.js` 白名单、`/exec`·`/proxy` 负向面、skill 管理面 URL（跳过 `tests/`、`tests-v1/` 夹具） |
| `static/scan-g2-hardcoding.mjs` | `S-G2-hardcoding`：核心代码/skill 的验收 canary（测试 vault/目录/用户名）扫描 |
| `static/check-g3-source-map.mjs` | `S-G3-source-map`：`docs/research/source-map.md`（§1 固定 ref / §4 逐格 / §5 新建证据 / §6 v2）与 PRD §8.2 逐格一致、ref 解析（`--check-refs`）、许可证、新建格 ≥2 检索链接 |
| `static/check-g5-upstream-tests.mjs` | `S-G5-upstream-tests`：上游 8 测试与署名文件 sha256 未改动；`--run` 跑 `npm test`（Windows 仅 NTFS mode 断言失败 → `incomplete` + note） |
| `runtime/config.mjs` | 配置加载（进程 env + `IGNIS_QA_ENV_FILE`）与**安全门**：破坏性验收只允许专用 QA vault（`ignis-qa` 前缀），拒绝对 `IGNIS_VAULT` 执行，拒绝仓库内 env 文件 |
| `runtime/client.mjs` | 零依赖 REST + MCP（JSON-RPC 2.0 over Streamable HTTP，含 SSE 解析）客户端 |
| `runtime/preflight.mjs` | `S-ENV-preflight`：Ignis 可达 / 鉴权 / QA vault / MCP `/mcp/` 工具列表；Multica workspace MCP 与 `custom_env` 仅 advisory |
| `runtime/e5-mcp.mjs` | `S-E5-MCP`：AC-E5 直连 MCP 会话（`initialize → tools/list → tools/call`）；`--agent-mcp` 可选自挂 `mcp-config` 做真实 `claude -p` 调用并始终 `--mcp-config null` 清理（403 记为平台限制证据） |
| `runtime/v1-cells.mjs` + `runtime/suite/*.mjs` | 逐格 `R-AC-*` 运行器与按对象分组的验收用例（离线全量 + `--only bridge-online` 在线轮） |
| `runtime/client.test.mjs` | 客户端、env 文件、预检、AC-E5 的单元测试（本地 mock server；不产生任何 Ignis 证据） |
| `matrix.test.mjs` | `S-MATRIX`：73/72/1/7 计数、§10↔§8.2↔§9↔§7.1 一致、矩阵文档防漂移 |
| `contract.test.mjs` | `S-CONTRACT`：§5⇄§8 三向一致、无 v2/负向 op、MCP 名唯一、上游 18 工具注解、§11 负向面 |
| `impl-conformance.test.mjs` | `S-IMPL-CONFORMANCE`：实现 catalog（81 ops）⇄ 契约 §5/§8 逐 op 一致；fork 不存在时 skip |
| `impl/negative-surface.test.mjs` | `S-IMPL-NEGATIVE`：进程内真实路由负向面探针（`/api/exec`、`/api/proxy` 等 → 40400；`capabilities`/`tools/list` 无 eval/exec/proxy）；fork 不存在时 skip |
| `static.test.mjs` | 各静态 guard 的自测（正/负样例）与当前仓库 0 findings 断言 |
| `report.test.mjs` | `S-REPORT-integrity` / `S-ACCEPTANCE-RECORDS`：报告 88 AC 与矩阵 1:1、状态词表、pass/fail 必须有带日期的证据；逐格记录与报告状态一致并执行 CI 门禁 |

## 状态词表（报告）

`pass` · `fail` · `blocked` · `pending` · `na` · `incomplete`

- `pass` / `fail` 必须写**带日期**的证据（`` `命令或文件路径` `` + `YYYY-MM-DD`），否则 `report.test.mjs` 失败。
- `blocked` 必须写阻塞代号（`ENV` 等；`DEV-152` / `DEV-154` / `DEV-156` 已于 2026-12-27 合入 `main`）。
- 目标未落地时静态 guard 返回 `blocked`，**不是** `pass`——不得把「暂无目标」写成通过。
- `pass` / `fail` / `blocked` 只在真实运行后修改；禁止臆造证据（AC-G6）。

## 验收环境（运行时，小队自办）

配置来自**本地 QA env 文件**（推荐，路径由 DEV-159 交付）或进程环境变量；**不依赖** Multica `custom_env` / workspace MCP（写入是 owner/admin 权限，agent 调 403）。

```bash
# 推荐：用本地 QA env 文件（JSON 或 dotenv；必须在仓库之外，路径被拒绝在仓库内）
IGNIS_QA_ENV_FILE=/abs/path/to/qa-env node tests/acceptance/runtime/preflight.mjs --json
# 或注入进程 env（不落盘、不打印值）
set -a; . /abs/path/to/qa-env; set +a; node tests/acceptance/runtime/preflight.mjs
```

| 变量 / 文件 | 用途 |
|---|---|
| `IGNIS_QA_ENV_FILE` | 本地 QA env 文件路径（JSON 对象或 `KEY=VALUE` dotenv；须在仓库外）。显式进程 env 覆盖文件值 |
| `IGNIS_ORIGIN` | Ignis 实例 origin（如 `http://localhost:8080`） |
| `IGNIS_API_KEY` | 插件 Bearer key（与 Ignis 容器 `IGNIS_LOCAL_REST_API_KEY` 同值）；永不进日志/评论/仓库 |
| `IGNIS_QA_VAULT` | **专用**测试 vault id，须以 `ignis-qa` 开头（如 `ignis-qa-vault`） |

安全门（`runtime/config.mjs`）：

- 任何不以 `ignis-qa` 开头的 vault 会被拒绝，除非显式设置 `IGNIS_QA_ALLOW_VAULT_OVERRIDE=confirmed`（需 Operator 在 issue 线程批准）。
- vault id 与 `IGNIS_VAULT`（生产 vault）相同 → 拒绝；`IGNIS_QA_ENV_FILE` 指向仓库内 → 拒绝。
- 报告/预检只输出 `maskSecret`（`**** (len=N)`）与布尔状态；单测断言输出不含明文 key。
- 运行时测试必须只在这一个 QA vault 内创建/删除数据；夹具命名以 `ignis-qa` / `QA-Acceptance` 为 canary，核心代码与 skill 不得出现这些字符串（`S-G2-hardcoding`）。

## AC-E5：直连 MCP 会话（+ 可选自挂 agent `mcp-config`）

1. `node tests/acceptance/runtime/e5-mcp.mjs --json` — 直连 `{origin}/api/ext/local-rest-api/mcp/`：`initialize` → `tools/list`（要求 79 工具含 `vault_list`/`vault_read`/`folder_create`/`capabilities_list`/`trash_list`，无 exec/eval/proxy 禁名）→ `tools/call`（`capabilities_list`、`vault_list`，记录 `requestId`），Bearer 鉴权。
2. `--agent-mcp`（可选）：`multica agent update <自己的 agent id> --mcp-config-file <tmp>` 把 `ignis` 条目挂到自身（本地测试密钥按字面量写入、只存 Multica 存储）→ `multica agent get` 确认已存 → 真实 `claude -p --mcp-config <tmp> --strict-mcp-config` 调用 `mcp__ignis__vault_list` → **无论成功与否** `--mcp-config null` 清理并复核 `mcp_config === null`。`multica agent update` 返回 403 等错误时记为 `blocked-platform` 证据，不再列为 Operator 待办。临时配置文件在系统临时目录、用完即删。

## 逐格验收（`v1-cells.mjs`，已接入真实 Ignis）

```bash
# 离线轮（不需要浏览器标签页；bridge 依赖格记 50301 → BLOCKED）
IGNIS_QA_ENV_FILE=<qa-runtime.env> \
IGNIS_QA_VAULTS_DIR=<.ignis-qa/vaults> \
IGNIS_QA_DATA_DIR=<.ignis-qa/data/plugins/local-rest-api> \
  node tests/acceptance/runtime/v1-cells.mjs --out ./results-offline.json

# 在线轮（先用 Playwright 打开 http://localhost:8080/?vault=ignis-qa-vault，待 /commands/ 返回 200）
node tests/acceptance/runtime/v1-cells.mjs --only bridge-online --out ./results-online.json
```

- 运行器清空 `QA-Acceptance/` 夹具工作区后顺序执行 `runtime/suite/*.mjs`（vault-folder、note-attachment、property-tag、link-canvas-base、plugin-server、bridge-extension-ui），逐格输出 `PASS / FAIL / BLOCKED` + 证据（含 `requestId`），退出码 0（无 FAIL）或 1。
- 在线轮 `--only bridge-online` 只跑需要 Obsidian 标签页的格（O11-R、O12-R、O16-X、O16-R），结果覆盖离线轮的 BLOCKED；其余 bridge 依赖格在环境条件不满足时仍如实 BLOCKED（`50301/50303/50304`）。
- 其它可选环境变量：`IGNIS_QA_VAULTS_DIR`（磁盘夹具/校验 `.obsidian`、`.git` 等）、`IGNIS_QA_DATA_DIR`（backup 字节比对）。
- 每格结果写入 `tests/acceptance/data/cell-results.json`（`PASS`/`FAIL`/`BLOCKED` + 证据）→ `node tests/acceptance/generate-acceptance-records.mjs` 更新 `docs/acceptance/v1-acceptance-report.md` → 回填 `docs/qa/acceptance-report.md` §4/§5 → `node scripts/ci/acceptance-records.mjs` 必须通过。
- 失败项保留最小复现（请求/响应 + `requestId` + 对应审计行），回本 issue 由 @trigger 转 @valve。
- 注意：`server.plugins.disable local-rest-api` 会关闭插件自身路由（勿在 QA 实例上对自身做启停测试，用 `headless-sync` 验证 O14-W）。

## 重新生成上游清单

```bash
gh api 'repos/Sxin0v0/obsidian-ignis-rest-api/contents/<path>?ref=a0e793f' --jq .content | base64 -d | sha256sum
```
