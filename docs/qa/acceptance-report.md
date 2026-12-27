# 验收报告：Ignis Agent Squad v1

> 逐 AC 状态与证据记录（AC-G6）。AC ↔ 格 ↔ 入口 ↔ 测试 ID 的 1:1 绑定见 `docs/qa/acceptance-matrix.md`；逐格（74 格）CI 门禁记录见 `docs/acceptance/v1-acceptance-report.md`；本报告由 @filter 维护。
> 最近更新：2026-12-27（在 QA 构建 `cf4898e` = main `e55131d` + PR #13 `015d0df` + PR #14 `8678d70` 上复跑离线全量 `v1-cells.mjs`：DEV-159/DEV-161 环境 `http://localhost:8080`，vault `ignis-qa-vault` + 变体 8081/8082）

**Status: 进行中** — 离线全量复跑（QA 构建 `cf4898e`，三实例 8080/8081/8082）：**60/73 v1 格 PASS、0 FAIL、13 BLOCKED**（+ 负向 `O14-X` PASS；O6-D 与 O6-W 同用例 → 61 PASS / 0 FAIL / 13 BLOCKED / 74 格）。上一轮的 4 个缺陷（F-01…F-04，8 个 FAIL 格）在 PR #13/#14 构建上复验全部 PASS；13 个 BLOCKED 均为需要在线浏览器标签页的格（O9-Q/E、O10-*、O11-R、O12-R/X、O13-R/Q/X、O16-X/R — 离线返回 503/50301），下一轮在线轮执行。未运行的项均如实标 blocked 并写明原因。

## 1. 结论摘要

| 项 | 数值 |
|---|---|
| 总 AC | 88 |
| pass | 66 |
| fail | 0 |
| blocked | 22 |
| pending | 0 |
| na | 0 |
| incomplete | 0 |

逐格（`docs/acceptance/v1-acceptance-report.md`）：74 行（73 v1 + 负向 O14-X）—— **PASS 61 · FAIL 0 · BLOCKED 13**（离线轮；13 个 BLOCKED 待在线轮）。

## 2. 验收环境矩阵（2026-12-27，verified）

| 项 | 结果 | 证据 |
|---|---|---|
| Ignis 实例（DEV-159，Docker `nobbe/ignis:latest`） | ✅ 可用 | `IGNIS_QA_ENV_FILE=<dev-159 …/qa-runtime.env>` → `v1-cells.mjs` 离线全量：423 请求、`GET /vaults` 鉴权通过、QA vault `ignis-qa-vault` 为默认 vault；`preflight.mjs` 于 DEV-159 环境验证 79 工具（`obsidian-local-rest-api` 1.1.0） |
| 插件 fork | ✅ QA 构建 `cf4898e` | `build/qa-dev161` = main `e55131d` + PR #13 `015d0df` + PR #14 `8678d70`，三实例（8080/8081/8082）只读挂载；`GET /capabilities` → plugin `local-rest-api` 1.1.0、API v1、79 coreOps；PR #13/#14 仍待 Operator 合并 |
| 配置变体实例（DEV-161） | ✅ 可用 | `ro` `http://localhost:8081`（`readOnly=true`）：X-RO-1/X-RO-3 PASS；`policy` `http://localhost:8082`（`allowVaultDelete=true`、`commandAllowlist`、`pathPolicy`）：O1-D/X-CONFIRM-2/X-PATH-4 PASS；独立 env 文件 `qa-variant-{ro,policy}.env`（仓库外） |
| 浏览器标签页（Obsidian 运行时 / companion） | ⏸ 本轮关闭 | 离线轮全程无 tab：`GET /commands/`、`/plugins`、`/dataview`、`/base/query`、`/base/export` → `503/50301 BRIDGE_OFFLINE`；在线能力（Dataview、Bases、扩展、命令、UI）下一轮 `online.ps1 -Name main\|ro\|policy` 单独验收 |
| Dataview 插件 | ⚠️ 已安装（在线可见） | DEV-161 已装 Dataview 0.5.70 于 `ignis-qa-vault`（`/capabilities` 在线验证 200 行集）；本轮离线 `GET /dataview` → `503/50301`，O10-* 待在线轮 |
| Bases 运行时 | ⚠️ 已修复待在线轮 | PR #14 (`49fbdb2`) companion 改走 Obsidian CLI `base:query`；离线 `POST /base/query` → `503/50301`，O9-Q/O9-E 在线轮复验 |
| 测试扩展插件 | ⚠️ 已安装（在线注册） | `qa-test-ext` 已装于 `ignis-qa-vault`（DEV-161）；离线 `GET /extensions` → `{extensions:[]}`（扩展由 companion 在线注册），O13-R/Q/X 待在线轮 |
| QA 密钥 | ✅ 本地文件注入，未泄露 | `IGNIS_QA_ENV_FILE`（仓库外）→ 输出仅 `**** (len=64)`；cell-results/报告/评论不含密钥；仓库 secret scan 0 |
| Multica `custom_env` / workspace MCP `ignis` | ⚠️ 不依赖（平台限制） | `multica agent update <self> --mcp-config-file` → 403 权限拒绝（agent token 无此权限）；已记录为平台限制，不作为 Operator 待办；AC-E5 走直连 MCP 会话 |

## 3. 静态 / 契约检查现状

| 检查 ID | 状态 | 证据 |
|---|---|---|
| S-MATRIX | pass | `node --test tests/acceptance/matrix.test.mjs` → 通过；88 AC / 73 v1 格 / 72 v1 AC / 1 负向 / 7 v2（2026-12-27） |
| S-CONTRACT | pass | `node --test tests/acceptance/contract.test.mjs` → 3 suites 通过；81 ops / 74 覆盖行 / 18 上游工具 / §5⇄§8 一致（2026-12-27） |
| S-IMPL-CONFORMANCE | pass | `impl-conformance.test.mjs` → 6/6 通过：81/81 ops、73/73 格、cells/MCP/mutating/confirmGate 一致、72 条 REST 绑定 0 差异（2026-12-27） |
| S-IMPL-NEGATIVE | pass | `impl/negative-surface.test.mjs` → 3/3 通过；另真实 Ignis 实测 `/api/exec`、`/api/proxy`、`/exec`、`/proxy` → 404/40400（`v1-cells.mjs` O14-X，2026-12-27） |
| S-G1-admin-plane | pass | `run-static.mjs` → 40 runtime + 4 skill files 0 findings；`admin.js` 固定白名单 11 条（2026-12-27） |
| S-G2-hardcoding | pass | `run-static.mjs` → 40 runtime + 4 skill files 0 canary 命中；CI Hardcode scan 0（2026-12-27） |
| S-G3-source-map | pass | 112 §4 行覆盖 73 v1 格（来源 token 与 PRD §8.2 一致）；5 新建证据组；6 pinned ref `--check-refs` `gh api` 解析（2026-12-27） |
| S-G4-secret-scan | pass | `run-static.mjs` → 0 findings / 158 text files；CI Secret scan 0（2026-12-27） |
| S-G5-upstream-tests | incomplete | 8/8 测试 + 7/7 署名 sha256 与 `a0e793f` 一致；Linux CI `Upstream tests (AC-G5)` SUCCESS；本机 Windows 仅 NTFS mode 断言失败（上游既有，2026-12-27） |
| S-E1-skill-constraints | pass | `skills/` 4 files 扫描 0 管理面 URL / 密钥 / 用户硬编码（2026-12-27） |
| S-E5-MCP | pass | `e5-mcp.mjs` 直连 MCP：`initialize` → `tools/list` 79 → `tools/call` `capabilities_list`（79 coreOps、vault=ignis-qa-vault）与 `vault_list` 成功；`--agent-mcp` 自挂 → 403 平台权限（记录）；2026-12-27 |
| S-ACCEPTANCE-RECORDS | pass | `node scripts/ci/acceptance-records.mjs` → `74/74 cells recorded — PASS 61, FAIL 0, BLOCKED 13`（QA 构建 `cf4898e` 离线轮，2026-12-27） |
| S-REPORT-integrity | pass | `report.test.mjs` → 通过：88 AC 行 ↔ 矩阵、逐格记录 ↔ 报告状态一致、CI 门禁调用通过（2026-12-27） |
| S-ENV-preflight | pass | `IGNIS_QA_ENV_FILE=<dev-159 qa-runtime.env> node tests/acceptance/runtime/preflight.mjs --json` → `pass`（Ignis 可达、鉴权通过、QA vault、MCP 79 工具，2026-12-27） |

## 4. AC 逐格状态

| AC | 状态 | 证据 | 阻塞 |
|---|---|---|---|
| AC-O1R | pass | `O1-R`: PASS: GET /vaults 200 (default=ignis-qa-vault, req=4f791173-4983-4626-89f2-ba5d5049c4d2); info 200 (files=1, req=870ab77c-9850-4fd8-b573-eedc8ee86205); 未知 vault → 404/40401; MCP vaults_list ok（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O1W | pass | `O1-W`: PASS: 创建 ignis-qa-tmp-vgju → 201 + Location（req=7e700210-c17f-4838-8c0e-e705fc4bf0ee）；自动启用并出现在 GET /vaults 与 /vaults/{vault} 200；磁盘生成 .obsidian/ ✓；非法名 ../x→400/40096, .hidden→400/40096, CON→400/40096, a/b→400/40096；已存在 → 409/40922（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O1M | pass | `O1-M`: PASS: rename ignis-qa-tmp-vgju → ignis-qa-tmp-vgju-r 200（renamed=true, req=ecffbcd7-d461-4548-a6ee-892c2ade992f）；旧名 404/40401、新名 info 200、keep.md 经新 vault 读回一致且磁盘保留；/vaults 迁移（旧名移除/新名加入）；改名到已启用 vault → 409/40922 且列表不变；清理：disable?vault= → enabledVaults 移除并删除目录（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O1D | pass | `O1-D`: PASS: 默认 allowVaultDelete=false：DELETE /vaults/ignis-qa-vault（无/带正确 confirm）→ 403/40303（req=66669561-c4d6-4503-bb9d-3cbfbbb1a467/18bff715-6088-4377-9a20-c22f352f9336）且 vault 仍在；policy 变体 allowVaultDelete=true：临时 vault ignis-qa-tmp-del-vogs 缺 confirm → 400/40092、错 → 400/40093（REST + MCP）且仍在、正确 → 200 ok（req=e6dd28b1-3810-4cb5-8777-dfe85c17b409）、GET /vaults 移除、info 404/40401、audit result ok confirmUsed=true（req=a94449d6-e2b5-470b-896a-3be0b15708b6）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O1X | pass | `O1-X`: PASS: host 直写文件（磁盘，不经 API）后 POST /vaults/ignis-qa-vault/refresh → 200 ok（reconciled=false, drifted=false, req=d4509911-c3ce-420a-8ff2-0de6ce343ea2）；搜索/列表可见（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O1E | pass | `O1-E`: PASS: GET /vaults/ignis-qa-vault/export → 200 zip（496635 bytes，19 项，含 README.md；req=ea68cbb3-6433-4f96-8095-dd14a971f18f）；非法名 CON、.hidden → 400/40096（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O2R | pass | `O2-R`: PASS: folder.list 排序条目 [note1.md, sub/]（req=b0d4f9d0-84f3-4ca5-a2a0-f4cd46352f62）；folder.tree 3 项含 size/mtime/type；stat type=file size=6；缺失 → 404/40400（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O2Q | pass | `O2-Q`: PASS: pathPrefix=QA-Acceptance/Folder-Q 命中 [QA-Acceptance/Folder-Q/in.md]（1 条，不含 Folder-Q-extra/-out）；带尾 / 结果一致（req=74fafb67-cfe8-4d24-8642-b8c8ca3d2f56）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O2W | pass | `O2-W`: PASS: 创建 QA-Acceptance/Projects/2026/Q1 → 201 created=true（req=5c899bde-d808-466c-b173-14e474e263a8），重复 → 200 created=false；stat type=folder；../escape → 400/40021；同名文件 → 409/40920（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O2M | pass | `O2-M`: PASS: folder.move QA-Acceptance/MoveSrc→QA-Acceptance/MoveDst 200（linksRewritten=3, req=83f3ec8e-cd20-4750-bcbf-f50f062539c1）；旧路径 404/40400；Ref.md 改写为 [[MoveDst/a]] 与带别名链接 MoveDst/sub/b（别名 B alias）且 /graph/links 解析到 QA-Acceptance/MoveDst/… 无 unresolved、a.md backlinks 含 Ref.md；folder.copy 递归一致（2 files）；目标冲突 → 409/40920，overwrite=true → 200（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O2D | pass | `O2-D`: PASS: 非空无 recursive → 409/40921 无副作用（req=4b1fe563-57ae-4cfe-9ba3-f162c562baf9）；recursive → trash（trashedTo=.trash/QA-Acceptance/DelFolder），原路径 404，/trash/find 命中；permanent 缺 confirm → 400/40092、错 → 400/40093、正确 → permanent 且 trash 无残留（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O2E | pass | `O2-E`: PASS: folder.export → zip（400 bytes，含 note1.md/note2.md；req=9c4d2003-e9e4-4b26-81f5-20cf9f3c716e）；../etc 与 /abs → 400/40021（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O3R | pass | `O3-R`: PASS: raw/metadata/document-map/heading+block+frontmatter（Target-Scope content/marker=Heading B/markerAndContent）/MCP vault_read 均符合（req=43c48e0d-1a2c-4a26-a723-f9da2e30b560）；B.backlinks=[A,C]、A.links=[B]、Broken.unresolvedLinks 含断链；缺失 → 404/40400（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O3Q | pass | `O3-Q`: PASS: simple 搜索命中带 context（1 match，req=3827a33a-574f-45f0-bc83-ebb367b7262d）；JsonLogic frontmatter.status=="draft" → QA-Acceptance/Note-Q/draft-q.md；backlinks 含 back-q.md → QA-Acceptance/Note-Q/draft-q.md（back-q.md 链接 draft-q.md）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O3W | pass | `O3-W`: PASS: PUT/POST/PATCH（replace/prepend/append/delete/frontmatter/createTargetIfMissing）读回一致；stale ifMatch → REST 409/40930（req=7d7530e2-6b15-4d30-8cce-db1efa25b36b）且文件字节不变、fresh → 200；MCP vault_write/append/patch/stale→isError 40930 一致（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O3M | pass | `O3-M`: PASS: MOVE → 204（req=0ce8fc55-c63f-4a6e-96a5-0982fb8b56b2），旧路径 404/40400、新路径可读、Ref 链接改写为 dst；COPY → 204 且内容一致；冲突 409/40920、Allow-Overwrite → 204（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O3D | pass | `O3-D`: PASS: 默认 DELETE → 204（req=ede733e0-2f05-40a2-b47c-3b6fecd5dcb7），原路径 404/40400，/trash/find 命中；permanent 错 confirm → 400/40093、正确 → 204 且 trash 无残留；删除不存在 → 404/40400（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O3E | pass | `O3-E`: PASS: 非法 YAML frontmatter PUT → 400/40005（req=32921c40-c268-40ba-b551-71a360d92565）且文件保持原字节；document map 返回 headings/blocks/frontmatterFields=[title]；md/JSON 读取 200（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O4R | pass | `O4-R`: PASS: REST GET 哈希一致、HEAD content-length=70；MCP vault_read_binary base64/mime=image/png/size=70 一致；1 MiB+16B 经 MCP → isError 41310 + hint 指向 REST（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O4Q | pass | `O4-Q`: PASS: POST /search/files 按文件名命中 QA-Acceptance/Att-Q/qaattamy5xviulmun4g.png（req=d00cc768-2a47-4b9b-8811-89fbd1194d44）；extensions=["png"] 命中（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O4W | pass | `O4-W`: PASS: REST PUT 二进制回读哈希一致（req=a662dff0-6dee-444a-9992-24fad64def6c）；MCP vault_write_binary → ok 且哈希一致（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O4M | pass | `O4-M`: PASS: MOVE/COPY 附件字节一致（sha256 相同），MOVE 后原路径 404（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O4D | pass | `O4-D`: PASS: 默认删除进 .trash（/trash/find 命中）；permanent 缺 confirm → 400/40092、正确 → 204 且 trash 无残留（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O4E | pass | `O4-E`: PASS: GET 附件 Content-Type=image/png；folder export zip 含 mime.png；vault export zip 含附件条目（509242 bytes）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O5R | pass | `O5-R`: PASS: property.list 返回 3 键与类型正确（req=2076bc6b-ec72-42dd-a3c2-d5087d838917）；document map frontmatterFields=[title,status,count]；MCP property_list 一致（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O5Q | pass | `O5-Q`: PASS: 结构化搜索 frontmatter.status=="draft" 命中 Prop/draft-q.md（req=b6ad7772-df27-490f-82ce-234fbe745d9a）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O5W | pass | `O5-W`: PASS: 5 种类型写入读回类型一致（string/number/boolean/array/object）；POST 冲突 → 409/40900（reason=frontmatter_key_collision，req=ba8e1ddc-352b-4bda-9f37-037665d8c99c）；新增键读回正确；stale ifMatch → 409/40930 且值不变（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O5D | pass | `O5-D`: PASS: 删除 added_key 后键消失且其余键不变（req=7399b623-f14b-4884-831b-be38c3d1a12b）；删除不存在键 → 404/40400（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O5X | pass | `O5-X`: PASS: types 读写一致并落盘 .obsidian/types.json（req=de345ab0-90fd-4290-ad97-7857f2993a7f，needsReload=true）；非法值（空串/数字）→ 400/40091 且原值不变（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O5E | pass | `O5-E`: PASS: 非法 YAML frontmatter 写入 → 400/40005 且文件不变（req=d5c47468-a590-43cb-947b-d1cfaa7a773e）；property.set value=null → 400/40091 且文件不变（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O6R | pass | `O6-R`: PASS: GET /tags/ 层级计数正确（a/b/c、a/b、a、hier 均 ≥1；shared=2，req=058e5e46-6f6b-400c-b8e4-86b30fde55f6）；note tags 去重（leaf 出现 1 次）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O6Q | pass | `O6-Q`: PASS: 按标签 qa-accept/shared 查询命中 a.md、b.md（req=4ab6934d-f0d4-476b-80f1-d90adc3af098）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O6W | pass | `O6-W`: PASS: frontmatter/inline/both 三种位置增删读回正确；重复添加幂等（changed/unchanged，req=e708ebcf-7cb7-4bec-b4c4-11eebcbacf30）；inline 未写入代码块；非法标签 → 400/40096；MCP tag_add/tag_remove 一致（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`）；`O6-D`: 同 AC-O6W 用例（tag.remove 覆盖 O6-D）：PASS: frontmatter/inline/both 三种位置增删读回正确；重复添加幂等（changed/unchanged，req=e708ebcf-7cb7-4bec-b4c4-11eebcbacf30）；inline 未写入代码块；非法标签 → 400/40096；MCP tag_add/tag_remove 一致（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O6E | pass | `O6-E`: PASS: GET /tags/export json（7 标签，req=caeece73-097e-4c9d-b770-83dcc44f7744）与 csv（表头 name,count、含 qa-accept/shared、Content-Disposition attachment）一致；MCP tag_export ok（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O7R | pass | `O7-R`: PASS: B.backlinks=[A,C]、A.links=[B]、D.unresolvedLinks 含 NoSuch-graph-node（req=9047490b-1fa4-4291-b9d4-8cc8bfbfdec5）；note 元数据同源一致（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O7Q | pass | `O7-Q`: PASS: graph.query neighbors/traverse/path/statistics/tag-traverse 与图结构一致（req=12473eef-bdde-4cbd-8b4e-eae067963d0d）；JsonLogic backlinks 查询命中 A、C（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O7W | pass | `O7-W`: PASS: patch 插入 [[targetw]] 后 links 含 targetw、targetw.backlinks 含 w.md；删除后 backlinks 移除；离线 MOVE 后 mref 链接改写为 m3 且 /graph/links 解析无断链（req=75470877-a204-4e9a-8972-e44e36ac0c64）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O7M | pass | `O7-M`: PASS: 正常 MOVE 后 backlinks 指向新路径、无断链（req=f2b18a3b-8402-4db4-86e5-a9aa53585267）；Allow-Broken-Links: true → 跳过重写 + X-Link-Warnings=[broken_links_allowed]（req=dad972d0-ebca-4c27-aeea-21eee9eac6d3）、旧链接成为 unresolved；MCP vault_move allowBrokenLinks ok（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O7D | pass | `O7-D`: PASS: 删除 d2.md 后 d1 的入链进入 unresolvedLinks（req=8bb7da65-695b-4749-b956-ee9b664cd6f4）；patch 删除 e1 链接后 e2.backlinks 移除（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O7E | pass | `O7-E`: PASS: GET /graph/broken-links 返回 {items,total=4,limit,offset,hasMore}（req=1a048155-0a29-46b9-98f7-1b96180d4d0f），含 {source: Graph/D.md, target: NoSuch-graph-node}；MCP link_broken 一致（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O8R | pass | `O8-R`: PASS: canvas.read 返回原文与写入 JSON 一致（bytes=186，req=d69745ad-7d23-4235-9281-c83610faece1）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O8W | pass | `O8-W`: PASS: 非对象 JSON PUT → 400/40094 且旧文件未覆盖（req=242d8106-4870-4fe3-bb4f-704df1285685）；畸形 JSON → 传输层 400（Ignis body parser，body={error:internal}，无 errorCode/requestId）且旧文件未覆盖；非 .canvas 路径 → 400/40091（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O8M | pass | `O8-M`: PASS: MOVE/COPY .canvas 内容一致，MOVE 后原路径 404/40400（req=ffced767-04af-4a6c-87d0-60f5a0c8f4d4）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O8D | pass | `O8-D`: PASS: 默认删除进 .trash 可查；permanent 缺 confirm → 400/40092、正确 → 204 且 trash 无残留（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O8E | pass | `O8-E`: PASS: validate valid → valid=true nodeCount=1；非法结构 → 200 valid=false + errors[missing_edge_endpoint]；未知类型 → warnings[unknown_node_type]；非法 JSON → 400/40094（req=8bed450b-1657-4da3-9954-1a0e421c34ee）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O9R | pass | `O9-R`: PASS: base.list 返回 QA-Acceptance/Base/t.base + views=[Table/table]（req=000ce989-91ba-4c4a-92b3-57775af9d8d2）；base.read 返回 parsed/views/valid=true 且 raw 一致（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O9Q | blocked | `O9-Q`: BLOCKED: POST /base/query → 503/50301 BRIDGE_OFFLINE（req=875ef131-42f2-42d8-b2a9-f05faa64d91b）；需在线浏览器标签页（在线轮由 bridge-online 执行）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | 在线浏览器标签页未开（离线轮 503/50301） |
| AC-O9W | pass | `O9-W`: PASS: base.create → 201 + views + unknown_property 告警（req=f1b3d428-7690-4526-a5d5-77efe63c5ee3）；重复 → 409/40920；非法 YAML → 400/40095；经文件级写入更新后 base.read 反映 Table2（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O9M | pass | `O9-M`: PASS: MOVE/COPY .base 后内容一致、原路径 404/40400（req=6372390c-8adf-4110-976b-f122088eeea9）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O9D | pass | `O9-D`: PASS: 默认删除进 .trash 可查；permanent + confirm → 204 且 trash 无残留（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O9E | blocked | `O9-E`: BLOCKED: GET /base/export → 503/50301（req=b636eba4-c8bc-4fdf-8e46-a4441df05861）；base.validate 有效/非法 YAML 已验证（离线）；导出在线轮由 bridge-online 执行（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | 在线浏览器标签页未开（离线轮 503/50301） |
| AC-O10R | blocked | `O10-R`: BLOCKED: GET /dataview → 503/50301 BRIDGE_OFFLINE（req=cd1b51af-e2ce-4071-b23d-684a61ca8385）；启用时 hasApi=true 分支需在线浏览器标签页（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | 在线浏览器标签页未开（离线轮 503/50301） |
| AC-O10Q | blocked | `O10-Q`: BLOCKED: POST /dataview/query → 503/50301 BRIDGE_OFFLINE（req=f7c767b6-e516-4abe-a8b9-ea6804b5710b）；LIST/TABLE 结果验证需在线浏览器标签页（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | 在线浏览器标签页未开（离线轮 503/50301） |
| AC-O10E | blocked | `O10-E`: BLOCKED: POST /dataview/query（format=json）→ 503/50301 BRIDGE_OFFLINE（req=24976a3b-8493-4fd1-97db-1ab45b584f9a）；JSON/table 输出与 Obsidian 抽样一致需在线浏览器标签页（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | 在线浏览器标签页未开（离线轮 503/50301） |
| AC-O11R | blocked | `O11-R`: BLOCKED: GET /plugins → 503/50301 BRIDGE_OFFLINE（req=b472cebd-4e7d-4806-bb27-a312013bc816）；需在线浏览器标签页（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | 在线浏览器标签页未开（离线轮 503/50301） |
| AC-O11W | pass | `O11-W`: PASS: 离线 enable → community-plugins.json 含 qa-fixture + needsReload=true（req=1a271af6-65fe-4dfc-b8be-b8fbbbcade35），重复 already=true，disable 移除；未知插件 404/40403、核心插件 400/40091、非法 id 400；settings merge/备份/needsReload 正确（req=44b805e7-7d0e-4c1e-acd4-11686ce4694f）；非白名单 .obsidian 文件 → 403/40302，patch config → 400/40091（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O11E | pass | `O11-E`: PASS: backup.list 返回 20 个备份（最新 20261227T142404552Z-08f5，req=a10e7e08-6236-4f42-aa5e-1779389f4792）；restore 后 data.json 恢复为 {a:1,b:2} 且 byte-identical to backup file（needsReload=true）；未知 backupId → 404/40400、未知 target → 404/40403（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O12R | blocked | `O12-R`: BLOCKED: GET /commands/ → 503/50301 BRIDGE_OFFLINE（明确错误码非 500，req=4e42c7c5-1b79-43d1-af3f-6acd68b56298）；需在线浏览器标签页（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | 在线浏览器标签页未开（离线轮 503/50301） |
| AC-O12X | blocked | `O12-X`: BLOCKED: 默认空 commandAllowlist：POST /commands/editor:toggle-bold/ 与 command-palette:open → 403/40304（details.commandId，req=96c58b1d-675c-4b1a-9493-9b47b0e31894/ef996a0f-7676-4668-a06a-8ce187695620）；白名单内成功 + awaitingUserInteraction=true 需 policy 变体在线（8082），只读拒绝需 ro 变体在线（8081）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | 在线浏览器标签页未开（离线轮 503/50301） |
| AC-O13R | blocked | `O13-R`: BLOCKED: GET /extensions → {extensions:[]}（req=c0f35435-1b60-4076-bd5d-61e8b2321421）、已鉴权 GET / → apiExtensions=[]；qa-test-ext 由 companion 在线注册，GET /plugins → 503/50301（req=033d9d1b-e4d9-44b0-95c6-be4a9c3c55b7）；需在线浏览器标签页（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | 在线浏览器标签页未开（离线轮 503/50301） |
| AC-O13Q | blocked | `O13-Q`: BLOCKED: MCP tools/list → 79 个内置工具（含 vault_list/capabilities_list，无 ext_* — 离线扩展未注册，req=c4e76be9-d814-428a-b42f-deb398ee24b8）；扩展工具合并需在线浏览器标签页（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | 在线浏览器标签页未开（离线轮 503/50301） |
| AC-O13X | blocked | `O13-X`: BLOCKED: 未注册扩展路径 → 404/40400（req=c4eb47a4-c43e-4cc2-a357-eb3d2c1fd174）；API 表面无 eval/exec/proxy；离线 dataview.query → 503/50301（req=a2faa9d1-2d42-4fa6-b3a8-815948629b7d）；扩展路由/MCP 工具与 Dataview 成功调用需在线浏览器标签页（GET /plugins → 503/50301，req=5d9dcb8a-fc9c-4d42-a33d-dda4cf034f65）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | 在线浏览器标签页未开（离线轮 503/50301） |
| AC-O13E | pass | `O13-E`: PASS: GET /capabilities 返回 apiVersion=1、plugin=local-rest-api、79 coreOps（op/cells/mutating/rest 字段齐全）、adapters[dataview] 含名称/来源插件/2 操作（available=false reason=bridge_offline）、extensions=0（无）（req=7f12fb40-7d05-43d5-a787-e5ecd129202a）；MCP capabilities_list 一致（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O14R | pass | `O14-R`: PASS: GET /server/settings 仅白名单 11 键（无 allowedHosts/wsOrigins/proxyAllowPrivate，req=8eea8f15-1e92-4111-bbd7-b09839c316dc）；/server/plugins 含 local-rest-api enabledVaults=[ignis-qa-vault] loaded=true（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O14W | pass | `O14-W`: PASS: tabTitle→note、writeCoalesceMs→7 读回生效并已还原（req=ad80d1e9-1b43-4c5b-8c92-e0037fbfdb81）；headless-sync 按 vault 启用/停用后 /server/plugins enabledVaults 反映变化（req=06b1048c-c186-4722-9086-ac6d9722d6be）；未知插件 → 404/40403（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O14E | pass | `O14-E`: PASS: 6 类非法值（enum/负值/越界/空白列表/未知键）→ 400/40091 且 details.field 正确；GET 回读设置未变化（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O14X | pass | `O14-X`: PASS: 真实 Ignis 插件表面 /api/exec→404/40400、/api/exec→404/40400、/api/proxy→404/40400、/exec→404/40400、/proxy→404/40400（req=6964ff90-0e03-40b8-814c-e3d1f3a68579）；无 exec/proxy 代理入口（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O15R | pass | `O15-R`: PASS: 删除 QA-Acceptance/Trash/t1.md 后 GET /trash 返回 {trashPath:.trash/QA-Acceptance/Trash/t1.md, originalPath:QA-Acceptance/Trash/t1.md, type:file, size:22, mtime}（req=87a7c18a-b955-4baf-963e-eff619b86c16），按 trashPath 升序；MCP trash_list 一致（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O15Q | pass | `O15-Q`: PASS: GET /trash/find?path=QA-Acceptance/Trash/t1.md 命中 1 条（req=762e511e-e7e5-427a-b8bc-bfbf9412a4df）；不存在原路径 → 空集（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O15D | pass | `O15-D`: PASS: trash.restore 恢复到原路径且内容一致（req=f9dab399-5326-433c-8c53-ceb69ff54215）；目标存在未 overwrite → 409/40920、overwrite=true → 200 且 displacedTo；trash.purge 缺 confirm → 400/40092、错 → 400/40093、正确（trashPath）→ purged 1 条（req=6f14a1fa-636a-4180-9d61-a18b5feab011）；all=true 需 confirm=vault id，重复清空幂等（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O15E | pass | `O15-E`: PASS: GET /trash/export → JSON（format=json, vault=ignis-qa-vault, total=16, 含 t1，Content-Disposition trash-*.json，req=3c1f1e5a-c7c5-478f-812b-d1583e7bab54）；MCP trash_export 一致（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O16R | blocked | `O16-R`: BLOCKED: GET /ui/active → 503/50301 BRIDGE_OFFLINE（req=c02f056a-888b-45fb-b04d-7cc0764f3c93）；需在线浏览器标签页（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | 在线浏览器标签页未开（离线轮 503/50301） |
| AC-O16X | blocked | `O16-X`: BLOCKED: POST /open/README.md → 503/50301 BRIDGE_OFFLINE（req=ef1b4515-581d-4a13-be76-62d8b1a8c995）；需在线浏览器标签页（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | 在线浏览器标签页未开（离线轮 503/50301） |
| AC-E1 | blocked | 部分：`skills/` 3 个核心 skill + 模板落地（PR #6）；S-E1 扫描 0 管理面 URL；零代码新任务演示未执行 | 零代码演示未执行 |
| AC-E2 | blocked | 部分：fork `rest-semantic.test.js` Dataview 适配器测试（进程内）通过；QA vault 已装 Dataview 0.5.70（DEV-161，在线验证 200 行集）；本轮离线 `POST /dataview/query` → `503/50301`，O10-*/O13-X 在线调用待在线轮 | 在线浏览器标签页未开（离线轮 503/50301） |
| AC-E3 | blocked | 部分：ExtensionBridge 进程内 fork 测试通过；QA vault 已装 `qa-test-ext` 夹具（DEV-161，须 companion 在线注册）；离线 `GET /extensions` → `{extensions:[]}`；在线注册后 O13-R/Q/X 复验待在线轮 | 在线浏览器标签页未开（离线轮 503/50301） |
| AC-E4 | blocked | 部分：离线 `POST /commands/editor:toggle-bold/`、`command-palette:open` → `403/40304`（空 allowlist fail-closed，O12-X 实测）；`GET /commands/` 与白名单内成功 + `awaitingUserInteraction` 需在线 tab（主实例空 allowlist → policy 变体 8082） | 在线浏览器标签页未开（离线轮 503/50301） |
| AC-E5 | pass | 直连 MCP 会话：`initialize`（protocolVersion 2025-06-18、Mcp-Session-Id）→ `tools/list` 79 工具 → `tools/call` `capabilities_list`（79 coreOps、vault=ignis-qa-vault）与 `vault_list` 成功（requestId `261e8f69…`/`388645dd…`）；`multica agent update --mcp-config-file` → 403 平台权限限制（已记录，不列 Operator 待办）；自挂 agent 运行未执行（2026-12-27，`tests/acceptance/runtime/e5-mcp.mjs`） | — |
| AC-E6 | blocked | 部分：`templates/e6-autopilot/` 示例落地（PR #6）；autopilot 运行验证未执行 | autopilot 演示未执行 |
| AC-E7 | blocked | 部分：插件在真实 Ignis 经 `/api/ext/local-rest-api` 挂载并启用（v1.1.0，loaded=true，enabledVaults=[ignis-qa-vault]）；上游 8 测试/署名 sha256 一致 + Linux CI SUCCESS；启停 local-rest-api 自身未执行（会中断插件表面） | local-rest-api 启停未执行 |
| AC-E8 | pass | 进程内探针（`capabilities` 79 coreOps、MCP `tools/list` 79 工具）无 eval/exec/proxy；catalog 无 eval/exec/proxy op；源码无 `eval(`/`new Function`/`vm`；`admin.js` 白名单无 exec/proxy；真实 Ignis 实测 `/api/exec`、`/api/proxy`、`/exec`、`/proxy` → 404/40400（2026-12-27，`tests/acceptance/impl/` + `v1-cells.mjs`） | — |
| AC-G1 | pass | S-G1 pass（40 runtime + 4 skill 0 findings）；验收套件全部请求经插件 BASE（无直连管理面）；audit.jsonl 4069 行 = 1838 intent + 2231 result（753 拒绝 result、176 confirmUsed=true），全部写操作可查（2026-12-27，`v1-cells.mjs` 离线全量 423 请求 + `audit.jsonl`） | — |
| AC-G2 | blocked | 部分：S-G2 pass（40 runtime + 4 skill files 0 命中）+ CI Hardcode scan 0；「新增业务用法只新增 skill（git diff 为空）」演示未执行 | 零代码演示未执行 |
| AC-G3 | pass | main `docs/research/source-map.md` 与 PRD §8.2 逐格一致（112 §4 行覆盖 73 v1 格）；6 pinned ref 经 `gh api` 解析且 commit SHA 与 §1 完整 SHA 一致（`check-g3-source-map.mjs --check-refs`，2026-12-27）；R2/R3 spdx NOASSERTION 以 LICENSE 原文为准；5 组新建证据 N-01…N-05 各 ≥2 检索链接与理由 | — |
| AC-G4 | blocked | 部分：路径门 `.git`/`.trash` → 403/40302、`.obsidian` 非白名单 403/40302、traversal 400/40021（实测）；确认门 40092/40093/40303/40920（实测）；审计 4069 行无正文/密钥、拒绝留痕、可导出；secret scan 0 命中；本轮新增运行时证据：`readOnly=true` 变体拒绝 mutating（X-RO-1）/读路径正常（X-RO-3）、`pathPolicy` allow/deny 双检（X-PATH-4）、vault.delete 确认门与审计（X-CONFIRM-2）均 PASS；剩余：`readOnly` 下扩展路由/工具门（X-RO-2）需 8081 在线 tab | 在线浏览器标签页未开（X-RO-2） |
| AC-G5 | pass | Linux CI `Upstream tests (AC-G5)` SUCCESS（run 52106305295，PR #10 `14f94e9`，2026-12-27）；8/8 上游测试 + 7/7 署名文件 sha256 与上游 `a0e793f` 一致（`check-g5-upstream-tests.mjs`）；本机 Windows 仅 `config-security.test.js:37` NTFS mode 断言失败（上游既有） | — |
| AC-G6 | pass | `docs/acceptance/v1-acceptance-report.md` 74/74 格逐格独立记录（PASS 61 / FAIL 0 / BLOCKED 13，均附证据与 requestId，QA 构建 `cf4898e` 离线轮）；CI `scripts/ci/acceptance-records.mjs` 通过（2026-12-27） | — |
| AC-G7 | blocked | 部分：E5（直连 MCP）与 E8 通过；E1（新增测试用 skill）未执行、E3（测试扩展）已安装 `qa-test-ext` 待在线 tab 注册后复验 | 在线浏览器标签页未开（E3）；零代码演示未执行（E1） |

## 5. 额外必测（架构 §7 hand-off）

23 项：PASS 21 · BLOCKED 2（X-RO-2 待在线 tab、X-G2-1 零代码演示未执行）。逐项证据见下表；本轮新增 4 项 PASS（X-RO-1、X-RO-3、X-PATH-4、X-CONFIRM-2，`tests/acceptance/runtime/suite/variants.mjs`，变体实例 8081/8082，2026-12-27）。

| 测试 ID | 关联 AC | 状态 | 证据 | 阻塞 |
|---|---|---|---|---|
| `X-E5-1` | AC-E5 | pass | 直连 MCP：`initialize` → `tools/list` 79 工具 → `tools/call` `capabilities_list`+`vault_list` 成功（Bearer，requestId 261e8f69…/388645dd…）；`multica agent update --mcp-config-file` → 403 平台权限（agent token 无 mcp_config 写权限，已记录）；2026-12-27，`tests/acceptance/runtime/e5-mcp.mjs` | — |
| `X-RO-1` | AC-G4 | pass | readOnly=true：PUT /vault/ro-probe.md → 403/40301（req=845cdc17-e55c-451f-90b7-6461427f6848）、POST /folders → 403/40301（req=d1094627-6024-495c-8d78-584a82d8bdf5）、DELETE /vaults/ignis-qa-variant-ro → 403/40301（req=1d7ecf19-7466-47a0-980c-256429965ac2）、MCP vault_write → isError 40301；磁盘无 ro-probe.md（GET → 404/40400）；2026-12-27，`runtime/suite/variants.mjs` | — |
| `X-RO-2` | AC-G4 | blocked | fork `tests-v1/gates.test.js` 只读扩展 fail-closed 进程内覆盖通过；ro 变体（8081）已部署 `readOnly=true`，`qa-test-ext` 仅装于主 vault；扩展路由/工具只读门需 8081 在线 tab，离线 `GET /extensions` → `[]` 未执行 | 在线浏览器标签页未开（8081） |
| `X-RO-3` | AC-G4 | pass | readOnly=true 下读路径正常：GET /vaults 200（req=d7280235-e86f-45df-9c73-f029c420510c）、GET /vault/README.md 200（req=2992b38b-4d4e-4343-af97-efb84bb5d7c7）、GET /capabilities 200、GET /trash 200、GET /audit 200（req=269f0cbe-2b5c-44bf-aa13-02604c1de7c6）、POST /search 200（req=29b24754-3c90-4df4-9f72-6a208d8fc8c7）、MCP vault_list ok；2026-12-27，`runtime/suite/variants.mjs` | — |
| `X-PATH-1` | AC-G4 | pass | 真实 Ignis：`POST /folders {path:"../escape"}` → 400/40021；`GET /folders/export?path=../etc`、`path=/abs` → 400/40021（`v1-cells.mjs` O2-W/O2-E，2026-12-27） | — |
| `X-PATH-2` | AC-G4 | pass | 真实 Ignis（夹具存在时）：`.git/HEAD` 读/写 → 403/40302 forbidden_git；`.trash/reserved-probe.md` 读 → 403/40302 reserved_trash；搜索排除 .trash；symlink 越界未构造（2026-12-27，`v1-cells.mjs` + 手动探针） | — |
| `X-PATH-3` | AC-G4 | pass | 非白名单 `.obsidian/app.json` 读/写 → 403/40302 obsidian_not_whitelisted；`PUT /vault/.obsidian/appearance.json` → 204 + `X-Needs-Reload: true`；`note.patch` 命中 `.obsidian/types.json` → 400/40091；非对象 JSON → 400/40094 不落盘（2026-12-27，`v1-cells.mjs`） | — |
| `X-PATH-4` | AC-G4 | pass | pathPolicy allow=[QA-Acceptance/**] deny=[QA-Acceptance/Deny/**,QA-Acceptance/Deny.md]：PUT QA-Acceptance/allowed.md → 204（req=c1b37e82-d196-4b20-b336-b99a59bf2167）；PUT Other/not-allowed.md → 403/40302 not_in_allowlist；PUT QA-Acceptance/Deny/blocked.md 与 Deny.md → 403/40302 deny_list；MOVE 目的 Other/moved.md → not_in_allowlist、目的 QA-Acceptance/Deny/moved.md → deny_list；folder.copy 目的 Other/copied → not_in_allowlist；2026-12-27，`runtime/suite/variants.mjs` | — |
| `X-CONFIRM-1` | AC-G4 | pass | 真实 Ignis：file/folder/canvas/attachment 的 `permanent=true` 缺 confirm → 400/40092、错 → 400/40093、正确（路径规范化相等）→ 删除成功且审计 confirmUsed=true；不回显 submitted 值（2026-12-27，`v1-cells.mjs`） | — |
| `X-CONFIRM-2` | AC-O1D | pass | 主实例默认 allowVaultDelete=false：DELETE /vaults/ignis-qa-vault（无/带正确 confirm）→ 403/40303 且仍在（req=66669561-c4d6-4503-bb9d-3cbfbbb1a467/18bff715-6088-4377-9a20-c22f352f9336）；policy 变体：缺 confirm → 400/40092、错 confirm REST → 400/40093 与 MCP vault_remove → isError 40093、正确 confirm → 200 ok 且 GET /vaults 移除、vault info 404/40401、audit result ok confirmUsed=true（req=a94449d6-e2b5-470b-896a-3be0b15708b6）（同 O1-D）；2026-12-27，`runtime/suite/variants.mjs` | — |
| `X-CONFIRM-3` | AC-O15D | pass | 真实 Ignis：trash.purge 单条缺 confirm → 400/40092、错 → 400/40093、正确（trashPath）→ purged 1 条；all=true 需 confirm=vault id，重复清空幂等（2026-12-27，`v1-cells.mjs` O15-D） | — |
| `X-AUDIT-1` | AC-G4 | pass | audit.jsonl 2610 行字段固定（auth,cells,confirmUsed,durationMs,errorCode,op,outcome,phase,requestId,target,transport,ts,vault）；无 API key、无正文/文件名/confirm 提交值；gate 拒绝写 result 记录（474 行 error result）；fail-closed 50305 由 fork `gates.test.js` 覆盖（2026-12-27） | — |
| `X-AUDIT-2` | AC-G4 | pass | `GET /audit?requestId=…` → 200 且仅返回该 requestId 的 2 条记录；`GET /audit?format=jsonl&limit=3` → 200 `application/x-ndjson` 3 行；audit.read 自身不写审计（前后行数不变）（2026-12-27，手动探针） | — |
| `X-AUTH-1` | AC-G4 | pass | 无 Bearer `GET /vaults` → 401/40101；未鉴权 `GET /` → 200 且不泄露 vault 名/apiExtensions；timingSafeEqual 与公共扩展路由默认 40305 由源码评审 + fork `rest-system.test.js` 覆盖（2026-12-27） | — |
| `X-NEG-1` | AC-O14X | pass | 进程内真实路由 9 条路径 → 404/40400；MCP `tools/list` 79 工具无 exec/eval/proxy；`admin.js` 白名单无 exec/proxy 且无通用转发；真实 Ignis 表面 `/api/exec`、`/api/proxy`、`/exec`、`/proxy` → 404/40400（2026-12-27，`impl/` + `v1-cells.mjs` O14-X） | — |
| `X-NEG-2` | AC-E8 | pass | capabilities 79 coreOps 无 eval/exec/proxy；catalog 无 eval/exec/proxy op；源码无 `eval(`/`new Function`/`vm`（2026-12-27，`impl-conformance.test.mjs` + `negative-surface.test.mjs`） | — |
| `X-SECRET-1` | AC-G4 | pass | 仓库 secret scan 0 命中（`run-static.mjs` S-G4 158 files + CI Secret scan）；`audit.jsonl` 2610 行不含 API key（实测）；2026-12-27 | — |
| `X-IFMATCH-1` | AC-O3W | pass | 真实 Ignis：REST PATCH stale ifMatch → 409/40930 且文件字节不变、fresh → 200；MCP vault_patch stale → isError 40930；property set stale → 40930；lib 层 412 由上游未改测试覆盖（2026-12-27，`v1-cells.mjs` O3-W/O5-W） | — |
| `X-OFFLINE-1` | AC-O12R | pass | 离线（无 tab）：bridge 依赖 op → 503/50301（commands、ui、dataview、base.query、plugin.list）；核心文件 op 正常；`capabilities.adapters[dataview].available=false reason=bridge_offline`（2026-12-27，`v1-cells.mjs` 离线轮） | — |
| `X-G2-1` | AC-G2 | blocked | 部分：S-G2 pass（40 runtime + 4 skill 0 命中）+ CI Hardcode scan 0；新增业务用法「只新增 skill，git diff 为空」演示未执行 | 零代码演示未执行 |
| `X-G3-1` | AC-G3 | pass | source-map 与 §8 逐格一致（112 §4 行 / 73 v1 格）、6 pinned ref `gh api` 解析、许可证一致（NOASSERTION 以 LICENSE 原文为准）、15 个新建格 → N-01…N-05 各 ≥2 检索链接（2026-12-27，`check-g3-source-map.mjs --check-refs`） | — |
| `X-G5-1` | AC-G5 | pass | 8/8 上游测试 + 7/7 署名文件 sha256 与 `a0e793f` 一致；Linux CI `Upstream tests (AC-G5)` SUCCESS；本机 Windows 仅 NTFS mode 断言失败（上游既有）（2026-12-27，`check-g5-upstream-tests.mjs`） | — |
| `X-DIST-1` | AC-G5 | pass | CI `Companion dist == src` SUCCESS（@ `14f94e9`）；本地 `node scripts/ci/companion-dist.mjs` → PASS（29363 bytes，sha256 `82e4f9217713`，2026-12-27） | — |

## 6. 已修复缺陷与复验（QA 构建 `cf4898e`）

上一轮在 main @ `464399a`（DEV-159 环境）发现 4 个缺陷（8 个 FAIL 格）。@valve 在 PR #13 / #14 修复（QA 构建 `cf4898e` 已部署三实例）。2026-12-27 离线全量复跑结论：**F-01…F-04 全部复验 PASS（0 FAIL）**。

1. **F-01 `POST /search` 以 `application/vnd.olrapi.jsonlogic+json` 发送规则恒返回 `[]`** — 已修复（PR #13：vendor `+json` 请求体读取）。复验：O3-Q、O5-Q、O6-Q、O7-Q PASS（同规则 `jsonlogic+json` 返回预期集合）。
   - 复验时同时修正一处测试期望缺陷：O3-Q 的 backlinks 查询原期望 `[back-q.md]`，而契约 §6.1 中 `backlinks` 为入链（`draft-q.md` 的 `backlinks=[back-q.md]`，实测 `note+json` 确认）；API 返回 `[draft-q.md]` 正确，断言已更正为 `[draft-q.md]`（`tests/acceptance/runtime/suite/note-attachment.mjs`）。
2. **F-02 `tag.remove` 移除最后一枚 frontmatter 标签时写出无法解析的 YAML `tags:\n  []`** — 已修复（PR #13：空标签写合法 YAML）。复验：O6-W、O6-D PASS（frontmatter/inline/both 三种位置增删 + MCP 一致）。
3. **F-03 REST 目标读取忽略 `Target-Scope` 头** — 已修复（PR #13：透传 `Target-Scope`）。复验：O3-R PASS（`marker` → `Heading B`、`markerAndContent` 含标题+正文，与 MCP `scope=marker` 一致）。
4. **F-04 `vault.create` 后新 vault 不出现在 `GET /vaults`；`server.plugins.enable/disable` 不接受 `?vault=`** — 已修复（PR #13：新 vault 自动启用、显式 `?vault=` 目标；PR #14：`vault.rename`/`vault.delete` 同步 `enabledVaults`）。复验：O1-W PASS（创建 → 出现在 `GET /vaults` 与 `/vaults/{vault}` 200）、O1-M PASS（rename 迁移列表 + 文件保留 + 冲突 409/40922 + `disable?vault=` 清理）、O1-D PASS（policy 变体 confirm/审计路径）。

**观察（非格级 FAIL，供改进）**

- 畸形 JSON 请求体在 Ignis `express.json()` 层被拒：HTTP 400 `{"error":"internal"}`（无 `errorCode`/`requestId`），未到达插件 → 契约 §1.4/§6.8 的 `40094` 映射对「语法错误 JSON」不可达；合法但非对象的 JSON（如 `[1,2]`）→ 400/40094 正常。空请求体 `PUT /canvas` 写入 `null`（3 bytes）。
- 上游 `yaml.js`（未改动上游文件）接受部分非法 YAML：`title: [unclosed`、`title: "unterminated`、`a: b: c` 写入返回 204；`: bad` 正确 400/40005。O3-E/O5-E 以 `: bad` 验证通过。
- `POST /commands/{commandId}/` 在离线（bridge 不可用）时先过 `commandAllowlist` 门：主实例空 allowlist → `403/40304`（按契约门序，非 50301）；白名单内执行与 `X-Awaiting-User-Interaction` 需 policy 变体在线。
- `GET /extensions` 在 companion 进程残留旧注册时仍会列出旧扩展（即使 bridge 离线 50301）：本轮开跑前检测到 `extensions=["qa-test-ext"]` 残留（来自被强杀的 tab），已 `docker restart ignis-qa` 清除（重启后 `extensions=[]`）；在线轮结束后请用 `online-stop.ps1` 正常停 tab。
- 环境运维记录：运行中 Docker Desktop 引擎曾退出一次（Ignis 不可达），已用 DEV-159 `start.ps1` 恢复；`server.plugins.disable local-rest-api` 会关闭插件自身路由（已通过 Ignis 管理路由恢复），O14-W 只用 `headless-sync` 做启停。

## 7. 下一轮动作

1. 在线轮（main 8080）：`online.ps1 -Name main` 后就绪 → `v1-cells.mjs --only link-canvas-base,bridge-extension-ui,bridge-online`（在线覆盖 O9-Q/O9-E、O10-R/Q/E、O11-R、O12-R/X、O13-R/Q/X、O16-X/R 的 BLOCKED）→ `online-stop.ps1 -Name main`；离线断言不受影响的格以在线轮结果覆盖。
2. 变体在线轮：`online.ps1 -Name policy` → O12-X 白名单内执行 + `X-Awaiting-User-Interaction`（`editor:toggle-bold` → 204 false、`command-palette:open` → 204 true）；`online.ps1 -Name ro` → X-RO-2 扩展只读门；跑完各自 `online-stop.ps1`。
3. AC-E5 自挂 agent 路径：`multica agent update --mcp-config-file` 实测 403（平台权限）——已记录，不再列 Operator 待办；直连 MCP 会话已验证通过。
4. 待 Operator 合并 PR #13 / #14 后，main 与 QA 构建一致；CI `Upstream tests (AC-G5)` 与 `acceptance-records` 门禁维持通过即可交付（release 需 74/74 PASS）。
