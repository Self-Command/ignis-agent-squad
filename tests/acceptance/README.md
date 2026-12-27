# Acceptance suite — Ignis Agent Squad v1

AC 1:1 验收的**证据与回归守护**层：矩阵绑定（`docs/qa/acceptance-matrix.md`）、逐 AC 状态与证据（`docs/qa/acceptance-report.md`）、契约/静态检查与运行时测试夹具。零依赖，使用 Node 内置 `node:test`（Node ≥ 22）。

## 运行

```bash
# 全量测试（规格↔契约↔矩阵↔报告 guard + 静态检查自测 + 运行时客户端夹具）
node --test
# 或显式指定文件（注意：Node 24 不接受目录参数）
node --test "tests/acceptance/*.test.mjs" "tests/acceptance/runtime/*.test.mjs"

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

# 验收环境预检（只读；不打印密钥）
node tests/acceptance/runtime/preflight.mjs [--json]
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
| `static/secret-scan.mjs` | `S-G4-secret-scan`：仓库级 secret scan（命中值只输出掩码预览） |
| `static/scan-g1-admin-plane.mjs` | `S-G1-admin-plane` / `S-E1-skill-constraints`：管理面直连、`lib/admin.js` 白名单、`/exec`·`/proxy` 负向面、skill 管理面 URL |
| `static/scan-g2-hardcoding.mjs` | `S-G2-hardcoding`：核心代码/skill 的验收 canary（测试 vault/目录/用户名）扫描 |
| `static/check-g3-source-map.mjs` | `S-G3-source-map`：source map 与 §8 矩阵逐格一致、ref/许可证/新建格证据 |
| `static/check-g5-upstream-tests.mjs` | `S-G5-upstream-tests`：上游 8 测试与署名文件未改动；`--run` 时跑 `npm test` |
| `runtime/config.mjs` | 环境变量与**安全门**：破坏性验收只允许专用 QA vault（`ignis-qa` 前缀），拒绝对 `IGNIS_VAULT` 执行 |
| `runtime/client.mjs` | 零依赖 REST + MCP（JSON-RPC 2.0 over Streamable HTTP，含 SSE 解析）客户端 |
| `runtime/preflight.mjs` | `S-ENV-preflight`：真实 Ignis / QA vault / workspace MCP `ignis` / agent `custom_env` 就绪度 |
| `runtime/client.test.mjs` | 客户端、安全门、预检的单元测试（本地 mock server；不产生任何 Ignis 证据） |
| `matrix.test.mjs` | `S-MATRIX`：73/72/1/7 计数、§10↔§8.2↔§9↔§7.1 一致、矩阵文档防漂移 |
| `contract.test.mjs` | `S-CONTRACT`：§5⇄§8 三向一致、无 v2/负向 op、MCP 名唯一、上游 18 工具注解、§11 负向面 |
| `impl-conformance.test.mjs` | `S-IMPL-CONFORMANCE`：实现 catalog（81 ops）⇄ 契约 §5/§8 逐 op 一致；fork 不存在时 skip |
| `impl/negative-surface.test.mjs` | `S-IMPL-NEGATIVE`：进程内真实路由负向面探针（`/api/exec`、`/api/proxy` 等 → 40400；`capabilities`/`tools/list` 无 eval/exec/proxy）；fork 不存在时 skip |
| `static.test.mjs` | 各静态 guard 的自测（正/负样例）与当前仓库 0 findings 断言 |
| `report.test.mjs` | `S-REPORT-integrity` / `S-ACCEPTANCE-RECORDS`：报告 88 AC 与矩阵 1:1、状态词表、pass/fail 必须有带日期的证据；逐格记录与报告状态一致并执行 CI 门禁 |

## 状态词表（报告）

`pass` · `fail` · `blocked` · `pending` · `na` · `incomplete`

- `pass` / `fail` 必须写**带日期**的证据（`` `命令或文件路径` `` + `YYYY-MM-DD`），否则 `report.test.mjs` 失败。
- `blocked` 必须写阻塞代号（`DEV-152` / `DEV-154` / `DEV-156` / `ENV`）。
- 目标未落地时静态 guard 返回 `blocked`，**不是** `pass`——不得把「暂无目标」写成通过。
- `pass` / `fail` / `blocked` 只在真实运行后修改；禁止臆造证据（AC-G6）。

## 验收环境（运行时）

需要的环境变量（不写入仓库；由 Operator 通过 agent `custom_env` / 部署注入）：

| 变量 | 用途 |
|---|---|
| `IGNIS_ORIGIN` | Ignis 实例 origin（如 `https://ignis.example`） |
| `IGNIS_API_KEY` | 插件 Bearer key（`IGNIS_LOCAL_REST_API_KEY` 的同一值） |
| `IGNIS_QA_VAULT` | **专用**测试 vault id，须以 `ignis-qa` 开头（如 `ignis-qa-vault`） |

安全门（`runtime/config.mjs`）：

- 任何不以 `ignis-qa` 开头的 vault 会被拒绝，除非显式设置 `IGNIS_QA_ALLOW_VAULT_OVERRIDE=confirmed`（需 Operator 在 issue 线程批准）。
- vault id 与 `IGNIS_VAULT`（生产 vault）相同 → 拒绝。
- 运行时测试必须只在这一个 QA vault 内创建/删除数据；夹具命名以 `ignis-qa` / `QA-Acceptance` 为 canary，核心代码与 skill 不得出现这些字符串（`S-G2-hardcoding`）。

## 接入 DEV-152 之后的状态（PR #10 已开）

1. `node --test` — 矩阵/契约/静态/报告 guard 全绿；fork 在树时 `impl-conformance` 与 `impl/negative-surface` 自动执行（fork 不在时以明确原因 skip）。
2. `node tests/acceptance/run-static.mjs --run-upstream` — G1/G2/G5 由 `blocked` 转为 `pass`/`fail`；上游 8 测试须全绿（AC-G5；Windows 上 `config-security.test.js:37` 的 NTFS mode 断言为上游既有失败，以 Linux CI 为准）。
3. 逐 AC 编写运行时用例（命名 `R-AC-<AC>`，与矩阵「验证 / 测试 ID」列一致），从 `runtime/client.mjs` 发起 REST 与 MCP 调用；把每格结果写入 `tests/acceptance/data/cell-results.json` → 运行 `node tests/acceptance/generate-acceptance-records.mjs` 更新 `docs/acceptance/v1-acceptance-report.md`，并在 `docs/qa/acceptance-report.md` §4/§5 回填状态与证据。
4. 失败项保留最小复现（请求/响应 + `requestId` + 对应审计行），回本 issue 由 @trigger 转 @valve。

## 重新生成上游清单

```bash
gh api 'repos/Sxin0v0/obsidian-ignis-rest-api/contents/<path>?ref=a0e793f' --jq .content | base64 -d | sha256sum
```
