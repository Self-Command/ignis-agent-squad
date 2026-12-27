# 验收报告：Ignis Agent Squad v1

> 逐 AC 状态与证据记录（AC-G6）。AC ↔ 格 ↔ 入口 ↔ 测试 ID 的 1:1 绑定见 `docs/qa/acceptance-matrix.md`；本报告只记录运行状态与证据，由 @filter 维护。
> 最近更新：2026-12-27

**Status: 进行中** — 实现（DEV-152）、skill 包（DEV-154）、source map（DEV-156）未落地，且验收环境（真实 Ignis 实例 + 专用测试 vault + Multica MCP `ignis`）不可用。本轮已交付：AC 1:1 矩阵、契约/静态回归检查、环境预检与客户端测试夹具；**88/88 AC 均为 `blocked`，无任何未运行的 `pass` 声明**。

阻塞代号：

| 代号 | 含义 | 当前状态 |
|---|---|---|
| `DEV-152` | 插件 fork 实现 `plugins/obsidian-ignis-rest-api/`（@valve） | 进行中，PR 未开；`main` 无 `plugins/` |
| `DEV-154` | skill 包、模板与 E5/E6 接入示例（@quill） | Todo/进行中；`main` 无 `skills/` |
| `DEV-156` | `docs/research/source-map.md`（@quill） | 进行中；文件不存在 |
| `ENV` | 真实 Ignis 实例 + 专用测试 vault（`IGNIS_QA_VAULT`）+ Multica workspace MCP `ignis` + agent `custom_env` | 不可用（见 §2） |

## 1. 结论摘要

| 项 | 数值 |
|---|---|
| 总 AC | 88 |
| pass | 0 |
| fail | 0 |
| blocked | 88 |
| pending | 0 |
| na | 0 |
| incomplete | 0 |

## 2. 验收环境矩阵（2026-12-27，verified）

| 项 | 结果 | 证据 |
|---|---|---|
| 真实 Ignis 实例（`IGNIS_ORIGIN`） | ❌ 不可用 | 环境变量未设置；`node tests/acceptance/runtime/preflight.mjs` → `missing env: IGNIS_ORIGIN, IGNIS_API_KEY, IGNIS_QA_VAULT`；本机探测 `127.0.0.1:8080/8081/3000/5173` 连接超时；`docker ps` 失败（Docker daemon 未运行） |
| 测试 vault（`IGNIS_QA_VAULT`） | ❌ 不可用 | 无 `IGNIS_ORIGIN`/`IGNIS_API_KEY`，无法读取 `/vaults`；运行时安全门要求专用 vault 名以 `ignis-qa` 开头（`tests/acceptance/runtime/config.mjs`） |
| Multica workspace MCP `ignis` | ❌ 未注册 | `multica workspace mcp list --output json` → 仅 `context7`（http）、`doop`（http）、`playwright`（stdio）（2026-12-27，`preflight.mjs` 输出） |
| Agent `custom_env`（`IGNIS_API_KEY` 交付） | ❌ 未配置 | `multica agent list --output json` → 12 个 agent 中仅 `repo-ops` 有 custom_env；NIGHTSHIFT 成员（含 `filter`）均 `has_custom_env=false`（2026-12-27） |
| 插件 fork（`plugins/obsidian-ignis-rest-api/`） | ❌ 不存在 | `git ls-files plugins` 为空；`main` HEAD `7fa336a`（PR #4） |
| skill 包（`skills/`） | ❌ 不存在 | `main` 无 `skills/` 目录（DEV-154） |
| source map（`docs/research/source-map.md`） | ❌ 不存在 | `main` 无 `docs/research/`（DEV-156） |

**判定**：不满足 AC-G6「每格独立记录」的运行前提，逐格验收无法启动。按指示早报本阻塞，不臆造证据。

## 3. 静态 / 契约检查现状

| 检查 ID | 状态 | 证据 |
|---|---|---|
| S-MATRIX | pass | `node --test tests/acceptance/matrix.test.mjs` → 通过；88 AC / 73 v1 格 / 72 v1 AC / 1 负向 / 7 v2，PRD §8.2↔§9↔§10↔§7.1 与契约 §8 一致（2026-12-27） |
| S-CONTRACT | pass | `node --test tests/acceptance/contract.test.mjs` → 3 suites 通过；81 个 op、74 行覆盖（73 v1 + O14-X）、§5⇄§8 三向一致、上游 18 工具注解保留、§11 负向面明确（2026-12-27） |
| S-G1-admin-plane | blocked | `plugins/`、`skills/` 未落地；`node tests/acceptance/static/scan-g1-admin-plane.mjs` → 0 findings，扫描器自测通过（2026-12-27） |
| S-G2-hardcoding | blocked | `plugins/`、`skills/` 未落地；`node tests/acceptance/static/scan-g2-hardcoding.mjs` → 0 findings，canary 扫描器自测通过（2026-12-27） |
| S-G3-source-map | blocked | `docs/research/source-map.md` 未落地（DEV-156）；检查器与自测通过（2026-12-27，`tests/acceptance/static/check-g3-source-map.mjs`） |
| S-G4-secret-scan | pass | `node tests/acceptance/static/secret-scan.mjs` → 0 findings / 53 个文本文件（2026-12-27） |
| S-G5-upstream-tests | blocked | `plugins/obsidian-ignis-rest-api/` 未落地（DEV-152）；上游 8 测试 + 7 署名文件 sha256 清单已固化（2026-12-27，`tests/acceptance/data/upstream-tests-manifest.json`） |
| S-E1-skill-constraints | blocked | `skills/` 未落地（DEV-154）；扫描逻辑随 S-G1 自测通过（2026-12-27） |
| S-REPORT-integrity | pass | `node --test tests/acceptance/report.test.mjs` → 通过；88 AC 行与矩阵 1:1、状态词表与证据约束生效（2026-12-27） |
| S-ENV-preflight | blocked | `node tests/acceptance/runtime/preflight.mjs` → `not ready (2 blockers)`：环境变量缺失、workspace MCP `ignis` 未注册（2026-12-27） |

## 4. AC 逐格状态

| AC | 状态 | 证据 | 阻塞 |
|---|---|---|---|
| AC-O1R | blocked | — | DEV-152, ENV |
| AC-O1W | blocked | — | DEV-152, ENV |
| AC-O1M | blocked | — | DEV-152, ENV |
| AC-O1D | blocked | — | DEV-152, ENV |
| AC-O1X | blocked | — | DEV-152, ENV |
| AC-O1E | blocked | — | DEV-152, ENV |
| AC-O2R | blocked | — | DEV-152, ENV |
| AC-O2Q | blocked | — | DEV-152, ENV |
| AC-O2W | blocked | — | DEV-152, ENV |
| AC-O2M | blocked | — | DEV-152, ENV |
| AC-O2D | blocked | — | DEV-152, ENV |
| AC-O2E | blocked | — | DEV-152, ENV |
| AC-O3R | blocked | — | DEV-152, ENV |
| AC-O3Q | blocked | — | DEV-152, ENV |
| AC-O3W | blocked | — | DEV-152, ENV |
| AC-O3M | blocked | — | DEV-152, ENV |
| AC-O3D | blocked | — | DEV-152, ENV |
| AC-O3E | blocked | — | DEV-152, ENV |
| AC-O4R | blocked | — | DEV-152, ENV |
| AC-O4Q | blocked | — | DEV-152, ENV |
| AC-O4W | blocked | — | DEV-152, ENV |
| AC-O4M | blocked | — | DEV-152, ENV |
| AC-O4D | blocked | — | DEV-152, ENV |
| AC-O4E | blocked | — | DEV-152, ENV |
| AC-O5R | blocked | — | DEV-152, ENV |
| AC-O5Q | blocked | — | DEV-152, ENV |
| AC-O5W | blocked | — | DEV-152, ENV |
| AC-O5D | blocked | — | DEV-152, ENV |
| AC-O5X | blocked | — | DEV-152, ENV |
| AC-O5E | blocked | — | DEV-152, ENV |
| AC-O6R | blocked | — | DEV-152, ENV |
| AC-O6Q | blocked | — | DEV-152, ENV |
| AC-O6W | blocked | — | DEV-152, ENV |
| AC-O6E | blocked | — | DEV-152, ENV |
| AC-O7R | blocked | — | DEV-152, ENV |
| AC-O7Q | blocked | — | DEV-152, ENV |
| AC-O7W | blocked | — | DEV-152, ENV |
| AC-O7M | blocked | — | DEV-152, ENV |
| AC-O7D | blocked | — | DEV-152, ENV |
| AC-O7E | blocked | — | DEV-152, ENV |
| AC-O8R | blocked | — | DEV-152, ENV |
| AC-O8W | blocked | — | DEV-152, ENV |
| AC-O8M | blocked | — | DEV-152, ENV |
| AC-O8D | blocked | — | DEV-152, ENV |
| AC-O8E | blocked | — | DEV-152, ENV |
| AC-O9R | blocked | — | DEV-152, ENV |
| AC-O9Q | blocked | — | DEV-152, ENV |
| AC-O9W | blocked | — | DEV-152, ENV |
| AC-O9M | blocked | — | DEV-152, ENV |
| AC-O9D | blocked | — | DEV-152, ENV |
| AC-O9E | blocked | — | DEV-152, ENV |
| AC-O10R | blocked | — | DEV-152, ENV |
| AC-O10Q | blocked | — | DEV-152, ENV |
| AC-O10E | blocked | — | DEV-152, ENV |
| AC-O11R | blocked | — | DEV-152, ENV |
| AC-O11W | blocked | — | DEV-152, ENV |
| AC-O11E | blocked | — | DEV-152, ENV |
| AC-O12R | blocked | — | DEV-152, ENV |
| AC-O12X | blocked | — | DEV-152, ENV |
| AC-O13R | blocked | — | DEV-152, ENV |
| AC-O13Q | blocked | — | DEV-152, ENV |
| AC-O13X | blocked | — | DEV-152, ENV |
| AC-O13E | blocked | — | DEV-152, ENV |
| AC-O14R | blocked | — | DEV-152, ENV |
| AC-O14W | blocked | — | DEV-152, ENV |
| AC-O14E | blocked | — | DEV-152, ENV |
| AC-O14X | blocked | — | DEV-152 |
| AC-O15R | blocked | — | DEV-152, ENV |
| AC-O15Q | blocked | — | DEV-152, ENV |
| AC-O15D | blocked | — | DEV-152, ENV |
| AC-O15E | blocked | — | DEV-152, ENV |
| AC-O16R | blocked | — | DEV-152, ENV |
| AC-O16X | blocked | — | DEV-152, ENV |
| AC-E1 | blocked | — | DEV-154, ENV |
| AC-E2 | blocked | — | DEV-152, ENV |
| AC-E3 | blocked | — | DEV-152, ENV |
| AC-E4 | blocked | — | DEV-152, ENV |
| AC-E5 | blocked | — | DEV-154, ENV |
| AC-E6 | blocked | — | DEV-154, ENV |
| AC-E7 | blocked | — | DEV-152, ENV |
| AC-E8 | blocked | — | DEV-152 |
| AC-G1 | blocked | — | DEV-152 |
| AC-G2 | blocked | 部分：canary 扫描器自测通过；目标 `plugins/`、`skills/` 未落地（2026-12-27，`tests/acceptance/static.test.mjs`） | DEV-152, DEV-154 |
| AC-G3 | blocked | 部分：检查器与自测通过（2026-12-27，`tests/acceptance/static/check-g3-source-map.mjs`）；`docs/research/source-map.md` 未落地 | DEV-156 |
| AC-G4 | blocked | 部分：secret scan 0 命中（2026-12-27，`tests/acceptance/static/secret-scan.mjs`）；只读/路径/确认/审计/运行时待 DEV-152 + ENV | DEV-152, ENV |
| AC-G5 | blocked | 部分：上游 8 测试 + 7 署名文件 sha256 清单已固化（2026-12-27，`tests/acceptance/data/upstream-tests-manifest.json`）；fork 未落地 | DEV-152 |
| AC-G6 | blocked | 部分：1:1 矩阵 88 行 + 报告证据 guard 就绪（2026-12-27，`docs/qa/acceptance-matrix.md`）；逐格证据待运行 | DEV-152, ENV |
| AC-G7 | blocked | — | DEV-152, DEV-154, ENV |
## 5. 额外必测（架构 §7 hand-off）

| 测试 ID | 关联 AC | 状态 | 证据 | 阻塞 |
|---|---|---|---|---|
| `X-E5-1` | AC-E5 | blocked | — | DEV-154, ENV |
| `X-RO-1` | AC-G4 | blocked | — | DEV-152, ENV |
| `X-RO-2` | AC-G4 | blocked | — | DEV-152, ENV |
| `X-RO-3` | AC-G4 | blocked | — | DEV-152, ENV |
| `X-PATH-1` | AC-G4 | blocked | — | DEV-152, ENV |
| `X-PATH-2` | AC-G4 | blocked | — | DEV-152, ENV |
| `X-PATH-3` | AC-G4 | blocked | — | DEV-152, ENV |
| `X-PATH-4` | AC-G4 | blocked | — | DEV-152, ENV |
| `X-CONFIRM-1` | AC-G4 | blocked | — | DEV-152, ENV |
| `X-CONFIRM-2` | AC-O1D | blocked | — | DEV-152, ENV |
| `X-CONFIRM-3` | AC-O15D | blocked | — | DEV-152, ENV |
| `X-AUDIT-1` | AC-G4 | blocked | — | DEV-152, ENV |
| `X-AUDIT-2` | AC-G4 | blocked | — | DEV-152, ENV |
| `X-AUTH-1` | AC-G4 | blocked | — | DEV-152, ENV |
| `X-NEG-1` | AC-O14X | blocked | — | DEV-152 |
| `X-NEG-2` | AC-E8 | blocked | — | DEV-152 |
| `X-SECRET-1` | AC-G4 | blocked | — | DEV-152, ENV |
| `X-IFMATCH-1` | AC-O3W | blocked | — | DEV-152, ENV |
| `X-OFFLINE-1` | AC-O12R | blocked | — | DEV-152, ENV |
| `X-G2-1` | AC-G2 | blocked | — | DEV-152, DEV-154 |
| `X-G3-1` | AC-G3 | blocked | — | DEV-156 |
| `X-G5-1` | AC-G5 | blocked | — | DEV-152 |
| `X-DIST-1` | AC-G5 | blocked | — | DEV-152 |

## 6. 失败项（回 @valve 修复）

暂无 — 逐格验收尚未运行（阻塞见 §2）。

## 7. 下一轮动作

1. **DEV-152 PR 落地后**：运行 `node --test tests/acceptance/`（矩阵/契约/静态/报告 guard）与 `node tests/acceptance/run-static.mjs --run-upstream`（S-G1/G2/G3/G5 + 上游 8 测试），结果回填 §3；随后按矩阵 `R-AC-*` 逐格运行并回填 §4/§5。
2. **环境就绪后**：`node tests/acceptance/runtime/preflight.mjs` 应为 `pass`（`IGNIS_ORIGIN`、`IGNIS_API_KEY`、`IGNIS_QA_VAULT=ignis-qa-*`、workspace MCP `ignis`、agent `custom_env`）。AC-E5 另需真实 Multica MCP 会话实测 `${IGNIS_API_KEY}` 展开（`X-E5-1`）。
3. **失败项**：每一项附最小复现（请求/响应 + requestId + 审计行）回本 issue，由 @trigger 转 @valve 修复，再按原用例复验。
