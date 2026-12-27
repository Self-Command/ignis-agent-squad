# 验收报告：Ignis Agent Squad v1

> 逐 AC 状态与证据记录（AC-G6）。AC ↔ 格 ↔ 入口 ↔ 测试 ID 的 1:1 绑定见 `docs/qa/acceptance-matrix.md`；逐格（74 格）CI 门禁记录见 `docs/acceptance/v1-acceptance-report.md`；本报告由 @filter 维护。
> 最近更新：2026-12-27（对照实现：PR #10 `agent/valve/d41989cf391f` @ `14f94e9`，CI run `52106305295` 9/9 绿）

**Status: 进行中** — 实现 PR #10 已交付并通过全部 CI（含 `Upstream tests (AC-G5)`、`Fork tests` 43/43），非 Ignis 检查已复跑；真实 Ignis + 专用 QA vault 尚未提供（Operator 已选 A，环境待就绪），**73 个 v1 矩阵格仍为 `blocked`，无运行时通过声明**。已通过：`AC-G5`、`AC-O14X`、`AC-E8`（仅依赖非运行时证据，见 §4）。

阻塞代号：

| 代号 | 含义 | 当前状态 |
|---|---|---|
| `DEV-152` | 插件 fork 实现 `plugins/obsidian-ignis-rest-api/`（@valve） | **PR #10 已开、非 draft、CI 9/9 绿 @ `14f94e9`**；待 Operator 合并（fork 尚未进 `main`） |
| `DEV-154` | skill 包、模板与 E5/E6 接入示例（@quill） | `main` / PR #10 均无 `skills/` |
| `DEV-156` | `docs/research/source-map.md`（@quill） | 文件不存在 |
| `ENV` | 真实 Ignis 实例 + 专用测试 vault（`IGNIS_QA_VAULT=ignis-qa-*`）+ workspace MCP `ignis` + agent `custom_env` | 不可用（见 §2）；环境到位后运行 `R-AC-*` |

## 1. 结论摘要

| 项 | 数值 |
|---|---|
| 总 AC | 88 |
| pass | 3 |
| fail | 0 |
| blocked | 85 |
| pending | 0 |
| na | 0 |
| incomplete | 0 |

## 2. 验收环境矩阵（2026-12-27，verified）

| 项 | 结果 | 证据 |
|---|---|---|
| 真实 Ignis 实例（`IGNIS_ORIGIN`） | ❌ 不可用 | 环境变量未设置；`node tests/acceptance/runtime/preflight.mjs` → `missing env: IGNIS_ORIGIN, IGNIS_API_KEY, IGNIS_QA_VAULT`；本机探测 `127.0.0.1:8080/8081/3000/5173` 连接超时；Docker daemon 未运行 |
| 测试 vault（`IGNIS_QA_VAULT`） | ❌ 不可用 | 无 `IGNIS_ORIGIN`/`IGNIS_API_KEY`，无法读取 `/vaults`；运行时安全门要求专用 vault 名以 `ignis-qa` 开头（`tests/acceptance/runtime/config.mjs`） |
| Multica workspace MCP `ignis` | ❌ 未注册 | `multica workspace mcp list --output json` → 仅 `context7`（http）、`doop`（http）、`playwright`（stdio）（2026-12-27，`preflight.mjs`） |
| Agent `custom_env`（`IGNIS_API_KEY` 交付） | ❌ 未配置 | `multica agent list --output json` → 12 个 agent 中仅 `repo-ops` 有 custom_env；NIGHTSHIFT 成员（含 `filter`）均 `has_custom_env=false`（2026-12-27） |
| 插件 fork（`plugins/obsidian-ignis-rest-api/`） | 🔶 在 PR #10 分支 | `main` 无 `plugins/`；PR #10 head `14f94e9` 含 fork（83 文件），CI run `52106305295` 全绿（Upstream tests / Fork tests / syntax / companion-dist / secret / hardcode / acceptance-records / gate self-test / title lint） |
| skill 包（`skills/`） | ❌ 不存在 | `main` 与 PR #10 均无 `skills/`（DEV-154） |
| source map（`docs/research/source-map.md`） | ❌ 不存在 | `main` 与 PR #10 均无 `docs/research/`（DEV-156） |

**判定**：运行时逐格验收（`R-AC-*`）不满足前提；按指示保持 `blocked`，不写成通过。非 Ignis 可验证项已按 PR #10 实际实现复跑并回填（§3–§5）。

## 3. 静态 / 契约检查现状

| 检查 ID | 状态 | 证据 |
|---|---|---|
| S-MATRIX | pass | `node --test tests/acceptance/matrix.test.mjs` → 通过；88 AC / 73 v1 格 / 72 v1 AC / 1 负向 / 7 v2；对 `main` 与 PR #10 树（含契约 R1–R6 修订）均通过（2026-12-27） |
| S-CONTRACT | pass | `node --test tests/acceptance/contract.test.mjs` → 3 suites 通过；81 ops、74 行覆盖（73 v1 + O14-X）、§5⇄§8 一致、上游 18 工具注解保留、§11 负向面明确（2026-12-27） |
| S-IMPL-CONFORMANCE | pass | PR #10 `14f94e9` 树 `node --test tests/acceptance/impl-conformance.test.mjs` → 6/6 通过：81/81 ops、73/73 格、cells/MCP/mutating/confirmGate 逐 op 一致、72 条单端点 REST 绑定 0 差异（2026-12-27） |
| S-IMPL-NEGATIVE | pass | PR #10 `14f94e9` 树 `node --test tests/acceptance/impl/negative-surface.test.mjs` → 3/3 通过：9 条路径（含 `/api/exec`、`{BASE}/proxy`）404/40400；capabilities 79 coreOps 无 eval/exec/proxy；MCP `tools/list` 79 工具无禁名（2026-12-27） |
| S-G1-admin-plane | incomplete | PR #10 树 `run-static.mjs` → 40 runtime files 0 findings；`admin.js` 固定白名单 11 条（无 exec/proxy）；`skills/` 未落地（DEV-154） |
| S-G2-hardcoding | incomplete | PR #10 树 → 40 runtime files 0 canary 命中；CI `Hardcode and skill scan (AC-G2, E1)` SUCCESS @ `14f94e9`（38 files，8 denylist）；`skills/` 未落地 |
| S-G3-source-map | blocked | `docs/research/source-map.md` 未落地（DEV-156）；检查器与自测通过（2026-12-27） |
| S-G4-secret-scan | pass | PR #10 合并树 → 0 findings / 136 text files（15 个未改动上游文件按 sha256 跳过）；CI `Secret scan` SUCCESS @ `14f94e9`（2026-12-27） |
| S-G5-upstream-tests | incomplete | 8/8 上游测试 + 7/7 署名文件 sha256 与 `a0e793f` 一致；`--run` 本机 Windows 仅 `config-security.test.js:37` NTFS mode 断言失败（上游既有，文件未改）；Linux CI `Upstream tests (AC-G5)` SUCCESS（run `52106305295` @ `14f94e9`） |
| S-E1-skill-constraints | blocked | `skills/` 未落地（DEV-154）；扫描逻辑随 S-G1 自测通过（2026-12-27） |
| S-ACCEPTANCE-RECORDS | pass | `node scripts/ci/acceptance-records.mjs` → `74/74 cells recorded — PASS 1, FAIL 0, BLOCKED 73`（`docs/acceptance/v1-acceptance-report.md`，2026-12-27） |
| S-REPORT-integrity | pass | `node --test tests/acceptance/report.test.mjs` → 通过：88 AC 行 ↔ 矩阵、逐格记录 ↔ 报告状态一致、CI 门禁调用通过（2026-12-27） |
| S-ENV-preflight | blocked | `node tests/acceptance/runtime/preflight.mjs` → `not ready`：env 3 键缺失、workspace MCP `ignis` 未注册（2026-12-27） |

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
| AC-O10R | blocked | 部分：fork `rest-semantic.test.js` Dataview 适配器测试通过 @ `14f94e9`；待 ENV | ENV |
| AC-O10Q | blocked | — | ENV |
| AC-O10E | blocked | — | ENV |
| AC-O11R | blocked | — | ENV |
| AC-O11W | blocked | — | ENV |
| AC-O11E | blocked | — | ENV |
| AC-O12R | blocked | 部分：fork `rest-system.test.js` offline → 50301 测试通过 @ `14f94e9`；待 ENV | ENV |
| AC-O12X | blocked | 部分：fork `rest-system.test.js` command allowlist/awaitingUserInteraction 测试通过 @ `14f94e9`；待 ENV | ENV |
| AC-O13R | blocked | — | ENV |
| AC-O13Q | blocked | — | ENV |
| AC-O13X | blocked | — | ENV |
| AC-O13E | blocked | 部分：S-IMPL-NEGATIVE 探针（`GET /capabilities` → 79 coreOps + adapters 自述）通过 @ `14f94e9`；待 ENV 运行 R-AC-O13E | ENV |
| AC-O14R | blocked | — | ENV |
| AC-O14W | blocked | — | ENV |
| AC-O14E | blocked | — | ENV |
| AC-O14X | pass | 进程内真实路由实测 `/api/exec`、`/api/proxy`、`/exec`、`/proxy`、`{BASE}/exec`、`{BASE}/proxy` → 404/40400；catalog 81 ops 无 eval/exec/proxy；`admin.js` 固定白名单 11 条无 exec/proxy 且无通用转发（2026-12-27，`tests/acceptance/impl/negative-surface.test.mjs` + `impl-conformance.test.mjs` @ PR #10 `14f94e9`；fork tests 43/43） | — |
| AC-O15R | blocked | — | ENV |
| AC-O15Q | blocked | — | ENV |
| AC-O15D | blocked | — | ENV |
| AC-O15E | blocked | — | ENV |
| AC-O16R | blocked | 部分：fork `rest-system.test.js` ui ops（offline 50301、render）通过 @ `14f94e9`；待 ENV | ENV |
| AC-O16X | blocked | — | ENV |
| AC-E1 | blocked | — | DEV-154, ENV |
| AC-E2 | blocked | 部分：fork `rest-semantic.test.js` Dataview 适配器测试通过 @ `14f94e9`；待 ENV 运行 R-AC-E2 | ENV |
| AC-E3 | blocked | — | ENV |
| AC-E4 | blocked | — | ENV |
| AC-E5 | blocked | 部分：preflight → workspace MCP `ignis` 未注册、NIGHTSHIFT 成员无 `custom_env`（2026-12-27） | DEV-154, ENV |
| AC-E6 | blocked | — | DEV-154, ENV |
| AC-E7 | blocked | 部分：上游 8 测试 sha256 一致 + Linux CI SUCCESS；真实 Ignis 挂载待 ENV | ENV |
| AC-E8 | pass | 进程内探针（`capabilities` 79 coreOps、MCP `tools/list` 79 工具）无 eval/exec/proxy；catalog 无 eval/exec/proxy op；源码无 `eval(`/`new Function`/`vm`；`admin.js` 白名单无 exec/proxy（2026-12-27，`tests/acceptance/impl/` @ PR #10 `14f94e9`） | — |
| AC-G1 | blocked | 部分：S-G1-admin-plane（PR #10 树，40 runtime files）0 findings；fork `tests-v1/{gates,admin,rest-system}.test.js` 通过；待 ENV 验收运行审计核对 | ENV |
| AC-G2 | blocked | 部分：S-G2-hardcoding（PR #10 树，40 runtime files）0 命中；CI `Hardcode and skill scan` SUCCESS @ `14f94e9`；`skills/` 未落地（DEV-154） | DEV-154 |
| AC-G3 | blocked | 部分：S-G3 检查器自测通过；`docs/research/source-map.md` 未落地（DEV-156） | DEV-156 |
| AC-G4 | blocked | 部分：secret scan 0 命中（S-G4 + CI）；fork `gates.test.js` 只读/路径/确认/审计 43/43 通过 @ `14f94e9`；运行时拒绝用例与审计核对待 ENV | ENV |
| AC-G5 | pass | Linux CI `Upstream tests (AC-G5)` SUCCESS（run 52106305295，PR #10 `14f94e9`，2026-12-27）；8/8 上游测试 + 7/7 署名文件 sha256 与上游 `a0e793f` 一致（`check-g5-upstream-tests.mjs`）；本机 Windows 仅 `config-security.test.js:37` NTFS mode 断言失败（上游既有） | — |
| AC-G6 | blocked | 部分：矩阵 88 行 + `docs/acceptance/v1-acceptance-report.md` 74/74 被 CI 门禁接受（PASS 1 / BLOCKED 73）；逐格 PASS 证据待 ENV | ENV |
| AC-G7 | blocked | — | DEV-154, ENV |

## 5. 额外必测（架构 §7 hand-off）

23 项：PASS 4 · BLOCKED 19。逐项证据见下表；`X-*` 的运行时部分仍待 ENV。

| 测试 ID | 关联 AC | 状态 | 证据 | 阻塞 |
|---|---|---|---|---|
| `X-E5-1` | AC-E5 | blocked | 部分：preflight → workspace MCP `ignis` 未注册（2026-12-27）；待 ENV | DEV-154, ENV |
| `X-RO-1` | AC-G4 | blocked | 部分：fork `tests-v1/gates.test.js` 只读门进程内覆盖通过 @ `14f94e9`；待 ENV | ENV |
| `X-RO-2` | AC-G4 | blocked | 部分：fork `tests-v1/gates.test.js` 只读扩展 fail-closed 进程内覆盖通过 @ `14f94e9`；待 ENV | ENV |
| `X-RO-3` | AC-G4 | blocked | 部分：fork `tests-v1/gates.test.js` 只读读路径未受影响进程内覆盖通过 @ `14f94e9`；待 ENV | ENV |
| `X-PATH-1` | AC-G4 | blocked | 部分：fork `tests-v1/gates.test.js` 结构非法路径 40021 进程内覆盖通过 @ `14f94e9`；待 ENV | ENV |
| `X-PATH-2` | AC-G4 | blocked | 部分：fork `tests-v1/gates.test.js` 保留区/白名单/allow-deny 进程内覆盖通过 @ `14f94e9`；待 ENV | ENV |
| `X-PATH-3` | AC-G4 | blocked | 部分：fork `tests-v1/rest-system.test.js` config 写守护/白名单进程内覆盖通过 @ `14f94e9`；待 ENV | ENV |
| `X-PATH-4` | AC-G4 | blocked | 部分：fork `tests-v1/gates.test.js` allow/deny 策略进程内覆盖通过 @ `14f94e9`；待 ENV | ENV |
| `X-CONFIRM-1` | AC-G4 | blocked | 部分：fork `tests-v1/gates.test.js` 确认门进程内覆盖通过 @ `14f94e9`；待 ENV | ENV |
| `X-CONFIRM-2` | AC-O1D | blocked | 部分：fork `tests-v1/rest-core.test.js` vault delete confirm 测试通过 @ `14f94e9`；待 ENV | ENV |
| `X-CONFIRM-3` | AC-O15D | blocked | 部分：fork `tests-v1/rest-semantic.test.js` trash restore/export 测试通过 @ `14f94e9`；待 ENV | ENV |
| `X-AUDIT-1` | AC-G4 | blocked | 部分：fork `tests-v1/gates.test.js` 审计 intent/result、无 body、fail-closed 50305 进程内覆盖通过 @ `14f94e9`；待 ENV | ENV |
| `X-AUDIT-2` | AC-G4 | blocked | 部分：fork `tests-v1/rest-semantic.test.js` audit.read 测试通过 @ `14f94e9`；待 ENV | ENV |
| `X-AUTH-1` | AC-G4 | blocked | 部分：fork `tests-v1/rest-core.test.js` 40101/requestId/CORS/root 隐私 进程内覆盖通过 @ `14f94e9`；待 ENV | ENV |
| `X-NEG-1` | AC-O14X | pass | 进程内真实路由 9 条路径 → 404/40400；MCP `tools/list` 79 工具无 exec/eval/proxy；`admin.js` 白名单无 exec/proxy 且无通用转发（2026-12-27，`tests/acceptance/impl/negative-surface.test.mjs` + `tests-v1/{catalog,admin,rest-system}.test.js` @ `14f94e9`） | — |
| `X-NEG-2` | AC-E8 | pass | capabilities 79 coreOps 无 eval/exec/proxy；catalog 无 eval/exec/proxy op；源码无 `eval(`/`new Function`/`vm`（2026-12-27，`tests/acceptance/impl-conformance.test.mjs` + `negative-surface.test.mjs` @ `14f94e9`） | — |
| `X-SECRET-1` | AC-G4 | blocked | 部分：仓库 secret scan 0 命中（S-G4 + CI `Secret scan` SUCCESS @ `14f94e9`）；运行时日志/审计抽查待 ENV | ENV |
| `X-IFMATCH-1` | AC-O3W | blocked | 部分：fork `tests-v1/{rest-core,mcp}.test.js` ifMatch 40930 测试通过 @ `14f94e9`；待 ENV | ENV |
| `X-OFFLINE-1` | AC-O12R | blocked | 部分：fork `tests-v1/rest-system.test.js` offline → 50301 测试通过 @ `14f94e9`；待 ENV | ENV |
| `X-G2-1` | AC-G2 | blocked | 部分：S-G2-hardcoding PR #10 树 0 命中（40 runtime files）+ CI Hardcode scan SUCCESS @ `14f94e9`；`skills/` 未落地 | DEV-154 |
| `X-G3-1` | AC-G3 | blocked | 部分：检查器自测通过；`docs/research/source-map.md` 未落地（DEV-156） | DEV-156 |
| `X-G5-1` | AC-G5 | pass | 8/8 上游测试 + 7/7 署名文件 sha256 与 `a0e793f` 一致（2026-12-27，`check-g5-upstream-tests.mjs`）；Linux CI `Upstream tests (AC-G5)` SUCCESS @ `14f94e9`；本机 Windows 仅 NTFS mode 断言失败（上游既有） | — |
| `X-DIST-1` | AC-G5 | pass | CI `Companion dist == src` SUCCESS（run `52106305295` @ `14f94e9`）；本地 `node scripts/ci/companion-dist.mjs` → PASS（29363 bytes，sha256 `82e4f9217713`，2026-12-27） | — |

## 6. 失败项（回 @valve 修复）

- 已复位：PR #10 曾于 `1459d58` 失败 1/42（`tests-v1/rest-core.test.js:237`，期望 200 实得 500）；`14f94e9` 修复后本机 fork tests **43/43 pass**、CI `Fork tests` SUCCESS（run `52106305295`，2026-12-27）。无未决失败项。
- 说明（非缺陷）：本机 Windows 上上游 `tests/config-security.test.js:37` 的 `mode & 0o777 === 0o600` 断言在 NTFS 上失败（438 ≠ 384）；该文件与上游 `a0e793f` 逐字节一致，Linux CI 通过。AC-G5 以 Linux CI 为准。

## 7. 下一轮动作

1. **Operator 环境就绪（A）后**：`node tests/acceptance/runtime/preflight.mjs` 应为 `pass`（`IGNIS_ORIGIN`、`IGNIS_API_KEY`、`IGNIS_QA_VAULT=ignis-qa-*`、workspace MCP `ignis`、agent `custom_env`）。
2. **PR #10 合并并部署到 QA Ignis 后**：逐格运行 `R-AC-*` 与 `X-*`（先只读/路径/确认拒绝 → 再各对象 CRUD），回填 §4/§5 与 `tests/acceptance/data/cell-results.json` → 重新生成 `docs/acceptance/v1-acceptance-report.md`；AC-E5 另需真实 Multica MCP 会话实测 `${IGNIS_API_KEY}` 展开。
3. **失败项**：每一项附最小复现（请求/响应 + `requestId` + 对应审计行）回本 issue，由 @trigger 转 @valve 修复，再按原用例复验。
4. 建议 @merge 将 `node --test tests/acceptance/*.test.mjs tests/acceptance/runtime/*.test.mjs tests/acceptance/impl-conformance.test.mjs tests/acceptance/impl/*.test.mjs`（或 `node --test` 排除插件根测试）接入 CI，使契约/矩阵/负向面守卫随 PR 自动运行。
