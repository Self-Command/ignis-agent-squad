# 发布与回滚 Runbook：插件 fork（`plugins/obsidian-ignis-rest-api/`）

> 版本：v1（2026-12-27）· Owner：@merge · 状态：流程与门禁已入库；标注 🔶 的步骤尚未实测（见 §9）。
> 适用范围：本仓库 `plugins/obsidian-ignis-rest-api/` 插件 fork 的版本发布（GitHub Release）与安装到 Ignis 实例后的升级/回滚。v1 没有自动部署；本小队不代替 Operator 操作生产 Ignis 实例。

## 0. 一句话

- **发布** = 门禁全绿 → Operator 合并发布 PR → Operator 手动触发 `Release` workflow 生成 **draft** Release（zip + SHA256SUMS）→ Operator 审核并点击 Publish。
- **回滚** = 恢复升级前备份的插件目录并重启 Ignis（§5.5，一条命令）；`ctx.dataDir` 与 vault 数据不受影响，v1 无数据迁移。

## 1. 角色与边界

| 角色 | 负责 | 不负责 |
|---|---|---|
| @merge | 维护门禁与 runbook、核验发布前置条件、在 issue 贴回滚行与发布/回滚记录 | 合并 PR、发布 GitHub Release、操作生产 Ignis |
| Operator | 合并 PR、触发 `Release` workflow、审核并发布 draft、决定回滚 | — |
| @filter | 真实 Ignis + 测试 vault 的验收证据与 §5.2 smoke 实测（DEV-153） | 改发布配置 |

## 2. 门禁（PR-blocking）

Workflow `CI`（`.github/workflows/ci.yml`，`ci-failure-alert.yml` 监听该名称）包含以下检查：

| Check 名 | 脚本 | 约束 | AC |
|---|---|---|---|
| `PR title lint` | `.github/workflows/pr-title-lint.yml` | PR 标题符合 Conventional Commits | — |
| `CI gate self-test` | `node --test scripts/ci/tests/*.test.mjs` | 门禁脚本自测 | — |
| `Upstream tests (AC-G5)` | `scripts/ci/upstream-tests.mjs` | 上游 `tests/` 8 个文件存在且通过 | AC-G5 |
| `Fork tests` | `scripts/ci/fork-tests.mjs` | 除 8 个上游文件外的全部 `*.test.{js,mjs,cjs}` 通过 | — |
| `Plugin syntax check` | `scripts/ci/syntax-check.mjs` | 插件 fork 全部 JS 通过 `node --check` | — |
| `Companion dist == src` | `scripts/ci/companion-dist.mjs` | `server-plugin/obsidian/src/companion.js` 与 `dist/obsidian-local-rest-api.js` 逐字节相等 | ADR-002 |
| `Secret scan` | `scripts/ci/secret-scan.mjs` | 全仓库密钥扫描 0 命中 | AC-G4 |
| `Hardcode and skill scan (AC-G2, E1)` | `scripts/ci/hardcode-scan.mjs` | 核心代码与 `skills/` 无 denylist 字面量；skill 不直接引用 Ignis 管理面路径 | AC-G2、契约 §9.1 |
| `Acceptance records (AC-G6)` | `scripts/ci/acceptance-records.mjs` | `docs/acceptance/v1-acceptance-report.md` 覆盖 73 个 v1 格 + `O14-X`，每格有结果与证据 | AC-G6 |
| `Acceptance suite` | `scripts/ci/acceptance-suite.mjs` | `tests/acceptance/` 下全部 `*.test.{mjs,js,cjs}` 通过（契约/矩阵/报告完整性/静态 guard/实现一致性/负向面/运行时客户端夹具） | 契约 §5/§8、AC-O14X、AC-E8、AC-G6 |

规则：

- **pre-fork 状态**：插件 fork 目录（或 `skills/`、验收报告、`tests/acceptance/`）尚不存在时，对应门禁打印 notice 并跳过；目录出现后即自动严格执行（`tests/acceptance/` 存在但没有任何测试文件同样失败）。DEV-152 / DEV-153 / DEV-154 合入后按实际文件布局校准脚本常量（见 §9）。
- **验收记录门禁**：报告存在后，PR 阶段要求 74 行齐全且证据非占位（FAIL/BLOCKED 照实记录不阻塞 PR）；`Release` workflow 以 `--require-report --require-pass` 运行，任一非 PASS 即阻止发布。
- **启用 required checks**：当前 branch protection 已要求上表全部 10 个 check（`PR title lint` + 9 个 CI 检查，含 `Acceptance suite`；`Provisioning script tests` 未列入 required，verified 2026-12-28）。

## 3. 发布前检查（preflight — 全勾才发）

- [ ] `main` 最新提交的 `CI` 全绿；无未处理的 quarantine/flake。
- [ ] 发布 PR 已由 Operator 合并（带 1 个 approval）。
- [ ] 版本：发布 PR 已将 `plugins/obsidian-ignis-rest-api/package.json` 与 `server-plugin/obsidian/manifest.json` 的 `version` 升为同一 SemVer（由 Conventional Commits 推导：feat→minor、fix→patch、breaking→major），并将根 `CHANGELOG.md` 的 `[Unreleased]` 切为 `[X.Y.Z] - YYYY-MM-DD`（留新的空 `[Unreleased]`）。
- [ ] 已按发布视角审阅 `git log v<prev>..main --oneline`：列出新配置键、审计/文件布局变化、安全门变化；v1 无数据库迁移。
- [ ] 验收报告 74/74 且全部 PASS：`node scripts/ci/acceptance-records.mjs --require-report --require-pass`。
- [ ] **回滚行已贴到 issue**（模板 §6），且备份路径已确认（§5.1）。
- [ ] Smoke 清单就绪（§5.2）；发布后 30 分钟有人盯（无人可盯 → 不发布，§8）。

## 4. 发布步骤（Release workflow：draft → Operator 发布）

1. Operator 触发：GitHub → Actions → `Release` → Run workflow（branch `main`，输入 `version`，不带 `v`）。等价 CLI：`gh workflow run release.yml --ref main -f version=X.Y.Z`（🔶 未执行过）。
2. Workflow 执行：
   - 校验 SemVer、`package.json` 与 `manifest.json` 版本一致、tag `v<version>` 不存在；
   - 跑全部门禁（含 `acceptance-records.mjs --require-report --require-pass`）；
   - `cd plugins/obsidian-ignis-rest-api && npm run build` 生成 `release/obsidian-ignis-rest-api-v<version>.zip` 与 `release/SHA256SUMS`；
   - `gh release create --draft --target <sha> --generate-notes` 创建 **draft** release（不公开）。
3. Operator 审核 draft：release notes（自动 commit 列表）、zip、SHA256SUMS；确认后在 GitHub UI 点击 **Publish release**。此点击即对外发布授权，同时创建 tag `v<version>`。
4. 发布后校验（Operator 或 @merge 在本机执行）：
   ```sh
   gh release download v<version> -R Self-Command/ignis-agent-squad -D dist-release
   (cd dist-release && sha256sum -c SHA256SUMS)
   ```
   输出 `<zip>: OK` 后，在 issue 回帖版本、资产与校验结果。

## 5. 部署/升级与回滚（Ignis 实例侧）

Ignis 以 `plugin.id = local-rest-api` 挂载该插件；安装目录为 Ignis 的 `apps/ignis-server/server/plugins/local-rest-api/`（bind-mount 部署时为挂载源目录）。下文用 `$PLUGINS_DIR/local-rest-api` 表示实际插件目录，`$IGNIS_BASE` 表示 Ignis 基址，`$IGNIS_API_KEY` 表示插件 Bearer key。

### 5.1 升级（每次升级前先备份）

```sh
BACKUP="$HOME/ignis-plugin-backups/local-rest-api-v<旧版本>-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$(dirname "$BACKUP")"
cp -a "$PLUGINS_DIR/local-rest-api" "$BACKUP"
```

1. 备份当前插件目录（上面命令）并记下 `$BACKUP` 路径。
2. 解压 `obsidian-ignis-rest-api-v<version>.zip`，把包内 `server-plugin/` 内容部署到 `$PLUGINS_DIR/local-rest-api`（bind-mount 部署指向解压后的 `server-plugin/`）。
3. 重启 Ignis，确认服务器日志中 `local-rest-api` 插件加载成功。
4. 跑 §5.2 smoke；任一项失败立即执行 §5.5 回滚。

### 5.2 Smoke 清单（≤5 分钟）

🔶 以下命令尚未在真实 Ignis 实例上执行过（属 @filter 验收范围）；首次发布前由 @filter 实测并回填实际输出。

1. 根状态：`curl -sS -H "Authorization: Bearer $IGNIS_API_KEY" "$IGNIS_BASE/api/ext/local-rest-api/"` → 200，返回插件信息。
2. 能力自述：`GET $IGNIS_BASE/api/ext/local-rest-api/capabilities` → 200，`coreOps` 非空。
3. 读：`GET $IGNIS_BASE/api/ext/local-rest-api/vaults` → 200，返回已启用 vault 列表。
4. 写（用非生产测试 vault）：创建一个文件夹并读回 → 200；`ctx.dataDir/audit.jsonl` 出现对应 `intent` 与 `result` 两行。
5. 只读拒绝：以 `readOnly=true` 配置查询或发一次写请求 → 写请求返回 `40301 READ_ONLY_MODE`。

### 5.3 发布后观察（30 分钟）

- 观察：Ignis 日志中 `local-rest-api` 的 5xx/新错误码；`ctx.dataDir/audit.jsonl` 的写入量与 `errorCode`；写请求延迟（审计两次落盘）；vault 文件是否符合预期。
- 在 issue 记录发布时刻；30 分钟后贴带数字的 all-clear（示例："5xx 0，写请求 p95 X ms，审计新增 N 行，无异常"）。

### 5.4 回滚触发条件（达到任一立即回滚；先恢复，后诊断）

- §5.2 smoke 任一失败。
- 插件加载失败或 Ignis 启动报错。
- 出现新的写路径错误码/5xx 错误类；5xx 错误率 > 基线 2 倍持续 5 分钟。
- 写请求 p95 延迟 +50% 持续 10 分钟（无仪表数据时以人工抽测为准）。
- 疑似安全回归：鉴权绕过、路径门/确认门漏检、审计缺行或记录密钥/正文、密钥泄露 → 立即回滚并升级为事件。
- 审计 fail-closed 导致正常写入被拒。

### 5.5 回滚（一条命令，发布前已备好备份路径）

```sh
# BACKUP 为 §5.1 升级前创建的备份；$PLUGINS_DIR/local-rest-api 为当前插件目录
rm -rf "$PLUGINS_DIR/local-rest-api" && cp -a "$BACKUP" "$PLUGINS_DIR/local-rest-api"
```

随后重启 Ignis，重跑 §5.2 的 1–4 项确认恢复。

- 等价替代：重新部署上一个 release 的 `obsidian-ignis-rest-api-v<prev>.zip`（先清空目标目录再放）。
- 数据影响：vault 数据在 `vaults/**`，与插件目录分离，回滚不触碰；`ctx.dataDir`（`config.json`、`audit.jsonl`、`backups/plugins/`）保留不删；v1 无 schema 迁移；新版本新增的配置键在旧版本中为惰性未知键；审计 JSONL 仅追加字段，旧版本可继续写入。回滚目标限定为本 fork 的历史版本（不支持回滚到上游 R1，契约不同）。
- 回滚后在 issue 回帖：时间戳、触发条件与证据、恢复证据；开 blameless 复盘；修复经正常 PR 重新发布。

### 5.6 回滚演练

首次发布前，在测试 Ignis 上完整演练一次 §5.1 → §5.5（备份、升级、smoke、回滚、smoke），把耗时与关键输出贴回 issue。🔶 未演练。

## 6. 发布/回滚回帖模板

```text
🚀 Releasing vX.Y.Z — <一句话内容>
Rollback staged: cp -a "$BACKUP" → "$PLUGINS_DIR/local-rest-api"（backup: <路径>）
Watching 30 min: <观察项>
```

```text
⏪ Rolled back vX.Y.Z at HH:MM UTC — <触发条件与证据>. Restored to vX.Y.(Z-1)，smoke 通过；后续跟进：<issue>。
```

## 7. Hotfix

- 从 `main` 切分支 `agent/<handle>/<issue>-hotfix`（若 main 已漂移且必须基于生产 tag，从 tag 切并在 PR 说明，合并后立即 back-merge 到 `main`）。
- 最小 diff；完整 CI 门禁不跳过；更新验收报告对应格；patch 版本发布走 §4。
- Operator 明确决定跳过某门禁时：逐项说明跳过什么、风险是什么、回滚是什么，再执行；默认不跳。
- `main` 红了：先按 red-main 协议开 revert PR（Operator 合并），再修复。

## 8. 冻结规则

- 事故进行中、回滚未收尾、或发布后 30 分钟无人可盯 → 不发布。
- 规则是"有人能响应时才发"，不是按星期几判断。

## 9. 当前状态与待校准项（2026-12-27，更新 2026-12-28）

- 🔶 **DEV-152 插件 fork 未合入**：`Upstream tests`、`Fork tests`、`Plugin syntax check`、`Companion dist == src`、`Hardcode and skill scan` 在 fork 目录不存在时打印 notice 并跳过；fork 合入后自动生效。路径/文件名常量（`server-plugin/obsidian/src/companion.js` → `dist/obsidian-local-rest-api.js`、上游 8 个测试文件名）需按 DEV-152 实际布局校准。
- 🔶 **上游 8 测试**：对真实上游快照（`Sxin0v0/obsidian-ignis-rest-api@a0e793f`）本地 Windows 运行 `scripts/ci/upstream-tests.mjs`：41/42 通过；唯一失败为 `tests/config-security.test.js:37` 的 POSIX `0600` 权限断言（Windows 不保留 chmod 位）。Linux CI（ubuntu-latest + Node 22）预期通过，待首次 CI 运行确认。
- ✅ **门禁自测**：`node --test scripts/ci/tests/*.test.mjs` 本地 11/11 通过；4 个 workflow 文件通过 actionlint v1.7.12。
- 🔶 **`Release` workflow**：尚未实际运行（无 tag/release）。2026-12-28（DEV-177）已将 `manifest.json` 对齐到 1.1.0 并切 `CHANGELOG` `[1.1.0]`；`scripts/build-release.sh` 的打包清单与 `SHA256SUMS` 已按同等步骤在本机核对（`sha256sum -c` OK），`npm run build` 与 draft release 创建待 Operator 首次触发验证。
- 🔶 **§5.2 smoke 与 §5.5 回滚**：未在真实 Ignis 实例演练（属 @filter 验收范围）。
- ✅ **Branch protection**：已要求 §2 全部 10 个 check（`PR title lint` + 9 个 CI 检查，含 `Acceptance suite`；verified 2026-12-28，`gh api` 读取）。
- ✅ **验收套件门禁**：`tests/acceptance/` 已在 `main`；`Acceptance suite` 在 `main` `b429964` 通过（verified 2026-12-28）。
- ✅ **验收报告路径与格式**：`docs/acceptance/v1-acceptance-report.md` 与 `scripts/ci/acceptance-records.mjs` 默认路径一致，74/74 PASS（verified 2026-12-28，`--require-report --require-pass`）。
