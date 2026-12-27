# 验收报告：Ignis Agent Squad v1

> 逐 AC 状态与证据记录（AC-G6）。AC ↔ 格 ↔ 入口 ↔ 测试 ID 的 1:1 绑定见 `docs/qa/acceptance-matrix.md`；逐格（74 格）CI 门禁记录见 `docs/acceptance/v1-acceptance-report.md`；本报告由 @filter 维护。
> 最近更新：2026-12-27（`main` @ `1a0dd5f`：PR #10 插件 fork、PR #6 skills/模板、PR #7 source-map 已合入；QA 环境改为小队自办——本地 QA env 文件 + 直连 MCP，见 §2/§7）

**Status: 进行中** — 非运行时验收已全部重跑：PASS **4**（AC-G5、AC-O14X、AC-E8、AC-G3）+ 额外必测 PASS **5**；**73 个 v1 矩阵格仍为 `blocked`**——本机 Ignis QA 环境由 DEV-159 搭建中，`preflight.mjs` 仍缺 QA env 三键（或 `IGNIS_QA_ENV_FILE`）。无运行时通过声明。

阻塞代号：

| 代号 | 含义 | 当前状态 |
|---|---|---|
| `DEV-152` | 插件 fork 实现 `plugins/obsidian-ignis-rest-api/`（@valve） | ✅ 已合入 `main`（PR #10 → `464399a`）；CI 9/9 绿 |
| `DEV-154` | skill 包、模板与 E5/E6 接入示例（@quill） | ✅ 已合入 `main`（PR #6：`skills/` 3 个 skill + `templates/`） |
| `DEV-156` | `docs/research/source-map.md`（@quill） | ✅ 已合入 `main`（PR #7）；S-G3 pass、AC-G3 pass |
| `ENV` | 本机 Ignis QA 环境（DEV-159：实例 + `ignis-qa-*` vault + fork 插件 + 本地 QA 密钥文件） | 🔄 搭建中；配置方式已改为本地 QA env 文件（`IGNIS_QA_ENV_FILE`）或进程 env，**不再依赖 Multica `custom_env` / workspace MCP** |

## 1. 结论摘要

| 项 | 数值 |
|---|---|
| 总 AC | 88 |
| pass | 4 |
| fail | 0 |
| blocked | 84 |
| pending | 0 |
| na | 0 |
| incomplete | 0 |

## 2. 验收环境矩阵（2026-12-27，verified）

| 项 | 结果 | 证据 |
|---|---|---|
| 插件 fork（`plugins/obsidian-ignis-rest-api/`） | ✅ 已合入 `main` | `464399a`（PR #10）；CI run `52106305295` 9/9 绿 @ `14f94e9`；本地 fork tests `npm run test:v1` 43/43 |
| skill 包（`skills/`） | ✅ 已合入 `main` | `98504f4`（PR #6）：`skills/{ignis-operations,ignis-vault-audit,ignis-vault-init}/SKILL.md` + `templates/{squad,e5-mcp,e6-autopilot}/`；S-G1/G2 扫描 4 skill 文件 0 findings |
| source map（`docs/research/source-map.md`） | ✅ 已合入 `main` | `5406c28`（PR #7）；`check-g3-source-map.mjs --check-refs` → 112 §4 行 / 73 v1 格 / 5 新建证据组 / 6 pinned ref 全部解析 |
| 本机 Ignis 实例（DEV-159） | 🔄 搭建中 | `node tests/acceptance/runtime/preflight.mjs` → `not ready (1 blocker): missing env: IGNIS_ORIGIN, IGNIS_API_KEY, IGNIS_QA_VAULT (or set IGNIS_QA_ENV_FILE …)`（2026-12-27） |
| QA vault（`IGNIS_QA_VAULT=ignis-qa-*`） | 🔄 待 DEV-159 | 同上；运行时安全门要求专用 vault 名以 `ignis-qa` 开头（`tests/acceptance/runtime/config.mjs`） |
| QA env 文件（`IGNIS_QA_ENV_FILE`） | ✅ 脚本就绪 | `config.mjs` 支持 JSON / dotenv 文件，须在仓库之外（仓库内路径被拒绝）；密钥不进日志/评论/仓库；`preflight.mjs`、`e5-mcp.mjs`、后续 `R-AC-*` 共用 |
| Multica workspace MCP `ignis` / agent `custom_env` | ⚠️ 不再作为前提（advisory） | 写入需 workspace owner/admin；改为小队自办：AC-E5 主路径 = 直连 `/api/ext/local-rest-api/mcp/`（`e5-mcp.mjs`），自挂 `mcp-config` 为可选附加验证（成功后 `--mcp-config null` 清理） |

**判定**：非运行时项已按 `main` 实现复跑并回填（§3–§5）；运行时逐格验收（`R-AC-*`）待 DEV-159 交付 QA env 文件后执行。

## 3. 静态 / 契约检查现状

| 检查 ID | 状态 | 证据 |
|---|---|---|
| S-MATRIX | pass | `node --test tests/acceptance/matrix.test.mjs` → 通过；88 AC / 73 v1 格 / 72 v1 AC / 1 负向 / 7 v2；对 `main` 与合并树均通过（2026-12-27） |
| S-CONTRACT | pass | `node --test tests/acceptance/contract.test.mjs` → 3 suites 通过；81 ops、74 行覆盖（73 v1 + O14-X）、§5⇄§8 一致、上游 18 工具注解保留、§11 负向面明确（2026-12-27） |
| S-IMPL-CONFORMANCE | pass | `impl-conformance.test.mjs` → 6/6 通过：实现 catalog 81/81 ops、73/73 格、cells/MCP/mutating/confirmGate 逐 op 一致、72 条单端点 REST 绑定 0 差异（2026-12-27） |
| S-IMPL-NEGATIVE | pass | `impl/negative-surface.test.mjs` → 3/3 通过：9 条路径（含 `/api/exec`、`{BASE}/proxy`）404/40400；capabilities 79 coreOps 无 eval/exec/proxy；MCP `tools/list` 79 工具无禁名（2026-12-27） |
| S-G1-admin-plane | pass | `run-static.mjs` → 40 runtime files + 4 skill files，0 findings；`admin.js` 固定白名单 11 条（无 exec/proxy）；skill 文本无管理面 URL（2026-12-27） |
| S-G2-hardcoding | pass | `run-static.mjs` → 40 runtime files + 4 skill files，0 canary 命中；CI `Hardcode and skill scan` 0 hits（38 files @ `14f94e9`，2026-12-27） |
| S-G3-source-map | pass | `docs/research/source-map.md`：112 §4 行覆盖 73 v1 格（来源 token 与 PRD §8.2 逐格一致；v2/负向在 §6）；5 组新建证据（各 ≥2 检索链接）；6 pinned ref 经 `--check-refs` `gh api` 解析（commit SHA 与 §1 完整 SHA 一致；R2/R3 spdx NOASSERTION 以 LICENSE 原文为准）（2026-12-27） |
| S-G4-secret-scan | pass | `run-static.mjs` → 0 findings / 158 text files（15 个未改动上游文件按 sha256 跳过）；CI `Secret scan` 0（2026-12-27） |
| S-G5-upstream-tests | incomplete | 8/8 上游测试 + 7/7 署名文件 sha256 与 `a0e793f` 一致；Linux CI `Upstream tests (AC-G5)` SUCCESS @ `14f94e9`；本机 Windows `--run` 仅 `config-security.test.js:37` NTFS mode 断言失败（上游既有，文件未改）（2026-12-27） |
| S-E1-skill-constraints | pass | `skills/` 4 files 扫描 0 管理面 URL / 密钥 / 用户硬编码（随 S-G1/G2，2026-12-27） |
| S-E5-MCP | blocked | `e5-mcp.mjs` 就绪：直连 MCP `initialize → tools/list → tools/call`（Bearer）+ 可选 `--agent-mcp` 自挂 `mcp-config` → 真实 `claude -p` 调用 → `--mcp-config null` 清理；`runE5` 单测 7/7 通过（mock）；QA 环境未就绪（2026-12-27） |
| S-ACCEPTANCE-RECORDS | pass | `node scripts/ci/acceptance-records.mjs` → `74/74 cells recorded — PASS 1, FAIL 0, BLOCKED 73`（`docs/acceptance/v1-acceptance-report.md`，2026-12-27） |
| S-REPORT-integrity | pass | `report.test.mjs` → 通过：88 AC 行 ↔ 矩阵、逐格记录 ↔ 报告状态一致、CI 门禁调用通过（2026-12-27） |
| S-ENV-preflight | blocked | `preflight.mjs` → `not ready (1 blocker): missing env: IGNIS_ORIGIN, IGNIS_API_KEY, IGNIS_QA_VAULT (or set IGNIS_QA_ENV_FILE …)`；Multica MCP/`custom_env` 为 advisory 不再阻塞（2026-12-27） |

## 4. AC 逐格状态

| AC | 状态 | 证据 | 阻塞 |
|---|---|---|---|
| AC-O1R | blocked | — | ENV |
| AC-O1W | blocked | — | ENV |
| AC-O1M | blocked | — | ENV |
| AC-O1D | blocked | — | ENV |
| AC-O1X | blocked | — | ENV |
| AC-O1E | blocked | — | ENV |
| AC-O2R | blocked | — | ENV |
| AC-O2Q | blocked | — | ENV |
| AC-O2W | blocked | — | ENV |
| AC-O2M | blocked | — | ENV |
| AC-O2D | blocked | — | ENV |
| AC-O2E | blocked | — | ENV |
| AC-O3R | blocked | — | ENV |
| AC-O3Q | blocked | — | ENV |
| AC-O3W | blocked | — | ENV |
| AC-O3M | blocked | — | ENV |
| AC-O3D | blocked | — | ENV |
| AC-O3E | blocked | — | ENV |
| AC-O4R | blocked | — | ENV |
| AC-O4Q | blocked | — | ENV |
| AC-O4W | blocked | — | ENV |
| AC-O4M | blocked | — | ENV |
| AC-O4D | blocked | — | ENV |
| AC-O4E | blocked | — | ENV |
| AC-O5R | blocked | — | ENV |
| AC-O5Q | blocked | — | ENV |
| AC-O5W | blocked | — | ENV |
| AC-O5D | blocked | — | ENV |
| AC-O5X | blocked | — | ENV |
| AC-O5E | blocked | — | ENV |
| AC-O6R | blocked | — | ENV |
| AC-O6Q | blocked | — | ENV |
| AC-O6W | blocked | — | ENV |
| AC-O6E | blocked | — | ENV |
| AC-O7R | blocked | — | ENV |
| AC-O7Q | blocked | — | ENV |
| AC-O7W | blocked | — | ENV |
| AC-O7M | blocked | — | ENV |
| AC-O7D | blocked | — | ENV |
| AC-O7E | blocked | — | ENV |
| AC-O8R | blocked | — | ENV |
| AC-O8W | blocked | — | ENV |
| AC-O8M | blocked | — | ENV |
| AC-O8D | blocked | — | ENV |
| AC-O8E | blocked | — | ENV |
| AC-O9R | blocked | — | ENV |
| AC-O9Q | blocked | — | ENV |
| AC-O9W | blocked | — | ENV |
| AC-O9M | blocked | — | ENV |
| AC-O9D | blocked | — | ENV |
| AC-O9E | blocked | — | ENV |
| AC-O10R | blocked | 部分：fork `rest-semantic.test.js` Dataview 适配器测试通过；待 QA 环境 | ENV |
| AC-O10Q | blocked | — | ENV |
| AC-O10E | blocked | — | ENV |
| AC-O11R | blocked | — | ENV |
| AC-O11W | blocked | — | ENV |
| AC-O11E | blocked | — | ENV |
| AC-O12R | blocked | 部分：fork `rest-system.test.js` offline → 50301 测试通过；待 QA 环境 | ENV |
| AC-O12X | blocked | 部分：fork `rest-system.test.js` command allowlist/awaitingUserInteraction 测试通过；待 QA 环境 | ENV |
| AC-O13R | blocked | — | ENV |
| AC-O13Q | blocked | — | ENV |
| AC-O13X | blocked | — | ENV |
| AC-O13E | blocked | 部分：S-IMPL-NEGATIVE 探针（`GET /capabilities` → 79 coreOps + adapters 自述）通过；待 QA 环境运行 R-AC-O13E | ENV |
| AC-O14R | blocked | — | ENV |
| AC-O14W | blocked | — | ENV |
| AC-O14E | blocked | — | ENV |
| AC-O14X | pass | 进程内真实路由实测 `/api/exec`、`/api/proxy`、`/exec`、`/proxy`、`{BASE}/exec`、`{BASE}/proxy` → 404/40400；catalog 81 ops 无 eval/exec/proxy；`admin.js` 固定白名单 11 条无 exec/proxy 且无通用转发（2026-12-27，`tests/acceptance/impl/negative-surface.test.mjs` + `impl-conformance.test.mjs`；fork tests 43/43） | — |
| AC-O15R | blocked | — | ENV |
| AC-O15Q | blocked | — | ENV |
| AC-O15D | blocked | — | ENV |
| AC-O15E | blocked | — | ENV |
| AC-O16R | blocked | 部分：fork `rest-system.test.js` ui ops（offline 50301、render）通过；待 QA 环境 | ENV |
| AC-O16X | blocked | — | ENV |
| AC-E1 | blocked | 部分：`skills/` 3 个核心 skill + 模板落地（PR #6）；S-E1 扫描 0 管理面 URL；零代码新任务演示待 QA 环境 | ENV |
| AC-E2 | blocked | 部分：fork `rest-semantic.test.js` Dataview 适配器测试通过；待 QA 环境运行 R-AC-E2 | ENV |
| AC-E3 | blocked | — | ENV |
| AC-E4 | blocked | — | ENV |
| AC-E5 | blocked | 部分：`e5-mcp.mjs` 就绪（直连 MCP 会话 + 可选自挂 agent `mcp-config`/真实 agent 调用/清理，单测 7/7）；QA env 未就绪（2026-12-27 preflight） | ENV |
| AC-E6 | blocked | 部分：`templates/e6-autopilot/` 示例已落地（PR #6）；autopilot 运行验证待 QA 环境 | ENV |
| AC-E7 | blocked | 部分：上游 8 测试 + 署名 sha256 一致 + Linux CI SUCCESS；真实 Ignis 挂载待 QA 环境 | ENV |
| AC-E8 | pass | 进程内探针（`capabilities` 79 coreOps、MCP `tools/list` 79 工具）无 eval/exec/proxy；catalog 无 eval/exec/proxy op；源码无 `eval(`/`new Function`/`vm`；`admin.js` 白名单无 exec/proxy（2026-12-27，`tests/acceptance/impl/`） | — |
| AC-G1 | blocked | 部分：S-G1 pass（40 runtime + 4 skill files，0 findings）；fork `tests-v1/{gates,admin,rest-system}.test.js` 通过；待 QA 环境验收运行审计核对 | ENV |
| AC-G2 | blocked | 部分：S-G2 pass（40 runtime + 4 skill files 0 命中）+ CI Hardcode scan 0；「新增 skill 零代码」演示待 QA 环境 | ENV |
| AC-G3 | pass | main `docs/research/source-map.md` 与 PRD §8.2 逐格一致（112 §4 行覆盖 73 v1 格，来源 token 全匹配；v2/负向见 §6）；6 个 pinned ref 经 `gh api` 解析且 commit SHA 与 §1 完整 SHA 一致（`check-g3-source-map.mjs --check-refs`，2026-12-27）；R2 AGPL-3.0-or-later / R3 Apache-2.0+附加条件以 LICENSE 原文为准（GitHub spdx NOASSERTION）；5 组新建证据 N-01…N-05 各 ≥2 检索链接与理由 | — |
| AC-G4 | blocked | 部分：secret scan 0（S-G4 158 files + CI）；fork `gates.test.js` 只读/路径/确认/审计 43/43 通过；运行时拒绝用例与审计核对待 QA 环境 | ENV |
| AC-G5 | pass | Linux CI `Upstream tests (AC-G5)` SUCCESS（run 52106305295，PR #10 `14f94e9`，2026-12-27）；8/8 上游测试 + 7/7 署名文件 sha256 与上游 `a0e793f` 一致（`check-g5-upstream-tests.mjs`）；本机 Windows 仅 `config-security.test.js:37` NTFS mode 断言失败（上游既有） | — |
| AC-G6 | blocked | 部分：矩阵 88 行 + `docs/acceptance/v1-acceptance-report.md` 74/74 被 CI 门禁接受（PASS 1 / BLOCKED 73）；逐格 PASS 证据待 QA 环境 | ENV |
| AC-G7 | blocked | — | ENV |

## 5. 额外必测（架构 §7 hand-off）

23 项：PASS 5 · BLOCKED 18。逐项证据见下表；`X-*` 的运行时部分待 QA 环境（DEV-159）。

| 测试 ID | 关联 AC | 状态 | 证据 | 阻塞 |
|---|---|---|---|---|
| `X-E5-1` | AC-E5 | blocked | 部分：`e5-mcp.mjs`（直连 MCP initialize→tools/list→tools/call + 可选自挂 agent `mcp-config` 真实 agent 调用与 `--mcp-config null` 清理）就绪；workspace MCP/`custom_env` 不再作为前提；待 QA 环境（DEV-159） | ENV |
| `X-RO-1` | AC-G4 | blocked | 部分：fork `tests-v1/gates.test.js` 只读门进程内覆盖通过；待 QA 环境 | ENV |
| `X-RO-2` | AC-G4 | blocked | 部分：fork `tests-v1/gates.test.js` 只读扩展 fail-closed 进程内覆盖通过；待 QA 环境 | ENV |
| `X-RO-3` | AC-G4 | blocked | 部分：fork `tests-v1/gates.test.js` 只读读路径未受影响进程内覆盖通过；待 QA 环境 | ENV |
| `X-PATH-1` | AC-G4 | blocked | 部分：fork `tests-v1/gates.test.js` 结构非法路径 40021 进程内覆盖通过；待 QA 环境 | ENV |
| `X-PATH-2` | AC-G4 | blocked | 部分：fork `tests-v1/gates.test.js` 保留区/白名单/allow-deny 进程内覆盖通过；待 QA 环境 | ENV |
| `X-PATH-3` | AC-G4 | blocked | 部分：fork `tests-v1/rest-system.test.js` config 写守护/白名单进程内覆盖通过；待 QA 环境 | ENV |
| `X-PATH-4` | AC-G4 | blocked | 部分：fork `tests-v1/gates.test.js` allow/deny 策略进程内覆盖通过；待 QA 环境 | ENV |
| `X-CONFIRM-1` | AC-G4 | blocked | 部分：fork `tests-v1/gates.test.js` 确认门进程内覆盖通过；待 QA 环境 | ENV |
| `X-CONFIRM-2` | AC-O1D | blocked | 部分：fork `tests-v1/rest-core.test.js` vault delete confirm 测试通过；待 QA 环境 | ENV |
| `X-CONFIRM-3` | AC-O15D | blocked | 部分：fork `tests-v1/rest-semantic.test.js` trash restore/export 测试通过；待 QA 环境 | ENV |
| `X-AUDIT-1` | AC-G4 | blocked | 部分：fork `tests-v1/gates.test.js` 审计 intent/result、无 body、fail-closed 50305 进程内覆盖通过；待 QA 环境 | ENV |
| `X-AUDIT-2` | AC-G4 | blocked | 部分：fork `tests-v1/rest-semantic.test.js` audit.read 测试通过；待 QA 环境 | ENV |
| `X-AUTH-1` | AC-G4 | blocked | 部分：fork `tests-v1/rest-core.test.js` 40101/requestId/CORS/root 隐私 进程内覆盖通过；待 QA 环境 | ENV |
| `X-NEG-1` | AC-O14X | pass | 进程内真实路由 9 条路径 → 404/40400；MCP `tools/list` 79 工具无 exec/eval/proxy；`admin.js` 白名单无 exec/proxy 且无通用转发（2026-12-27，`tests/acceptance/impl/negative-surface.test.mjs` + `tests-v1/{catalog,admin,rest-system}.test.js`） | — |
| `X-NEG-2` | AC-E8 | pass | capabilities 79 coreOps 无 eval/exec/proxy；catalog 无 eval/exec/proxy op；源码无 `eval(`/`new Function`/`vm`（2026-12-27，`tests/acceptance/impl-conformance.test.mjs` + `negative-surface.test.mjs`） | — |
| `X-SECRET-1` | AC-G4 | blocked | 部分：仓库 secret scan 0 命中（S-G4 158 files + CI Secret scan）；运行时日志/审计抽查待 QA 环境 | ENV |
| `X-IFMATCH-1` | AC-O3W | blocked | 部分：fork `tests-v1/{rest-core,mcp}.test.js` ifMatch 40930 测试通过；待 QA 环境 | ENV |
| `X-OFFLINE-1` | AC-O12R | blocked | 部分：fork `tests-v1/rest-system.test.js` offline → 50301 测试通过；待 QA 环境 | ENV |
| `X-G2-1` | AC-G2 | blocked | 部分：S-G2 pass（main：40 runtime + 4 skill 0 命中）+ CI Hardcode scan 0；新增 skill `git diff` 为空演示待 QA 环境 | ENV |
| `X-G3-1` | AC-G3 | pass | source-map 与 §8 逐格一致（112 §4 行 / 73 v1 格）、6 pinned ref `gh api` 解析、许可证一致（NOASSERTION 以 LICENSE 原文为准）、15 个新建格 → N-01…N-05 各 ≥2 检索链接（2026-12-27，`check-g3-source-map.mjs --check-refs`） | — |
| `X-G5-1` | AC-G5 | pass | 8/8 上游测试 + 7/7 署名文件 sha256 与 `a0e793f` 一致（2026-12-27，`check-g5-upstream-tests.mjs`）；Linux CI `Upstream tests (AC-G5)` SUCCESS @ `14f94e9`；本机 Windows 仅 NTFS mode 断言失败（上游既有） | — |
| `X-DIST-1` | AC-G5 | pass | CI `Companion dist == src` SUCCESS（run `52106305295` @ `14f94e9`）；本地 `node scripts/ci/companion-dist.mjs` → PASS（29363 bytes，sha256 `82e4f9217713`，2026-12-27） | — |

## 6. 失败项（回 @valve 修复）

- 已复位：PR #10 曾于 `1459d58` 失败 1/42（`tests-v1/rest-core.test.js:237`）；`14f94e9` 修复后 fork tests 43/43、CI `Fork tests` SUCCESS。无未决失败项。
- 说明（非缺陷）：本机 Windows 上上游 `tests/config-security.test.js:37` 的 `mode & 0o777 === 0o600` 断言在 NTFS 上失败（438 ≠ 384）；文件与上游 `a0e793f` 逐字节一致，Linux CI 通过。AC-G5 以 Linux CI 为准。

## 7. 下一轮动作（小队自办，不依赖 Operator）

1. **DEV-159 交付后**：把其报告的 QA env 文件路径传入 `IGNIS_QA_ENV_FILE=<路径> node tests/acceptance/runtime/preflight.mjs`（或 `set -a; . <file>; set +a` 注入进程 env，密钥不入日志/评论/仓库）→ 期望 `pass`（Ignis 可达、鉴权通过、QA vault 已启用、MCP `/mcp/` 返回工具列表）。
2. **AC-E5**：`node tests/acceptance/runtime/e5-mcp.mjs --json`（直连 MCP 会话）；随后 `--agent-mcp` 尝试自挂 `mcp-config` + 真实 `claude -p` 调用 + `--mcp-config null` 清理；若平台 403，记录为平台权限限制证据，不再列为 Operator 待办。
3. **逐格 `R-AC-*`**：按矩阵逐格运行 REST + MCP 用例，结果写入 `tests/acceptance/data/cell-results.json` → `node tests/acceptance/generate-acceptance-records.mjs` → 回填 §4/§5。需要在线浏览器标签页的格（O12/O16/O10/O11 的桥依赖 op、Bases query）：用本机 Playwright 打开 Ignis 页面使 companion 在线；不可行则如实标 `BLOCKED` 并写原因与证据。
4. **失败项**：附最小复现（请求/响应 + `requestId` + 对应审计行）回本 issue，由 @trigger 转 @valve 修复，再按原用例复验。
