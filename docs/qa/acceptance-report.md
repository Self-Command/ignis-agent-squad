# 验收报告：Ignis Agent Squad v1

> 逐 AC 状态与证据记录（AC-G6）。AC ↔ 格 ↔ 入口 ↔ 测试 ID 的 1:1 绑定见 `docs/qa/acceptance-matrix.md`；逐格（74 格）CI 门禁记录见 `docs/acceptance/v1-acceptance-report.md`；本报告由 @filter 维护。
> 最近更新：2026-12-27（首次在真实 Ignis QA 环境运行 `R-AC-*`：DEV-159 环境 `http://localhost:8080`，vault `ignis-qa-vault`，main @ `464399a`）

**Status: 进行中** — 已在真实 Ignis（fork 插件 v1.1.0 挂载 `/api/ext/local-rest-api`，MCP 79 工具）上执行逐格动态验收：**55/73 v1 格 PASS、8 FAIL、11 BLOCKED**（+ 负向 `O14-X` PASS）。8 个 FAIL 归为 4 个缺陷（§6，已定位根因与 requestId，待 @valve 修复后复验）；11 个 BLOCKED 为当前 QA 环境条件不满足（无 Dataview 插件、Bases 运行时 50303、测试扩展未注册、readOnly/allowVaultDelete/commandAllowlist 需配置重启）。未运行的项均如实标 blocked 并写明原因。

## 1. 结论摘要

| 项 | 数值 |
|---|---|
| 总 AC | 88 |
| pass | 61 |
| fail | 7 |
| blocked | 20 |
| pending | 0 |
| na | 0 |
| incomplete | 0 |

逐格（`docs/acceptance/v1-acceptance-report.md`）：74 行（73 v1 + 负向 O14-X）—— **PASS 55 · FAIL 8 · BLOCKED 11**。

## 2. 验收环境矩阵（2026-12-27，verified）

| 项 | 结果 | 证据 |
|---|---|---|
| Ignis 实例（DEV-159，Docker `nobbe/ignis:latest`） | ✅ 可用 | `IGNIS_QA_ENV_FILE=<dev-159 …/qa-runtime.env>` → `preflight.mjs` → `pass`：root 可达（HTTP 200）、`GET /vaults` 鉴权通过、QA vault `ignis-qa-vault` 为默认 vault、MCP `/mcp/` `initialize` + `tools/list` 79 工具（`obsidian-local-rest-api` 1.1.0） |
| 插件 fork | ✅ 已挂载 `main` @ `464399a` | `serverInfo: obsidian-local-rest-api 1.1.0`；`capabilities` 79 coreOps / API v1；`local-rest-api` `enabledVaults:["ignis-qa-vault"]`、`loaded:true` |
| 浏览器标签页（Obsidian 运行时 / companion） | ✅ 可取得 | 本机 Playwright 打开 `http://localhost:8080/?vault=ignis-qa-vault` 后 companion bridge 在线：`/commands/` 206 条、`/plugins` 30 个、`/ui/active` + HTML 渲染生效；离线与在线两轮分别运行并合并结果 |
| Dataview 插件 | ❌ 未安装 | `GET /dataview` → `503/50304 PLUGIN_NOT_INSTALLED`（在线 tab 已连接）；`capabilities.adapters[dataview].available=false reason=plugin_not_installed` |
| Bases 运行时 | ❌ 不可用 | 在线 tab 下 `POST /base/query`、`GET /base/export` → `503/50303 Bases runtime is not available`（FORK.md 标注 companion Bases 为 inferred） |
| 测试扩展插件 | ❌ 未安装 | `GET /extensions` → `{extensions:[]}`；`apiExtensions=[]` |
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
| S-ACCEPTANCE-RECORDS | pass | `node scripts/ci/acceptance-records.mjs` → `74/74 cells recorded — PASS 55, FAIL 8, BLOCKED 11`（2026-12-27） |
| S-REPORT-integrity | pass | `report.test.mjs` → 通过：88 AC 行 ↔ 矩阵、逐格记录 ↔ 报告状态一致、CI 门禁调用通过（2026-12-27） |
| S-ENV-preflight | pass | `IGNIS_QA_ENV_FILE=<dev-159 qa-runtime.env> node tests/acceptance/runtime/preflight.mjs --json` → `pass`（Ignis 可达、鉴权通过、QA vault、MCP 79 工具，2026-12-27） |

## 4. AC 逐格状态

| AC | 状态 | 证据 | 阻塞 |
|---|---|---|---|
| AC-O1R | pass | GET /vaults 200 (default=ignis-qa-vault, req=d0aab8f5-4dfb-4d72-866d-c8d0d67ad068); info 200 (files=1, req=ad3a495b-1bb1-4424-bb05-71a690867b48); 未知 vault → 404/40401; MCP vaults_list ok（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O1W | fail | FAIL: AC-O1W "出现在列表" 未满足：POST /vaults → 201 + Location（req=cbdcb129-a858-4758-8c76-9ef177913123）+ 磁盘生成 .obsidian/ ✓ + 非法名 ../x→400/40096, .hidden→400/40096, CON→400/40096, a/b→400/40096 + 重复 409/40922 均通过；但 GET /vaults 仍为 [ignis-qa-vault]（vault.list 返回 ctx.getEnabledVaults()，新 vault 未自动启用插件；server.plugins.enable 亦无法为其启用，见 O14-W）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O1M | blocked | BLOCKED: 唯一已启用 vault 为共享 QA vault ignis-qa-vault（重命名会破坏共享环境且 defaultVault/插件启用名会失配）；新建 vault 未对该插件启用，rename 按 §1.3 返回 404/40401; 对新建未启用 vault ignis-qa-tmp-rb7k 调用 rename → 404/40401（req=550ae7dc-3419-43c4-b9a3-9380fa6b9317，符合 §1.3 启用列表解析）；旧名 404/新名可读/冲突 409 的完整验收需第二个已启用 vault，未在本环境执行（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | BLOCKED: 唯一已启用 vault 为共享 QA vault ignis-qa-vault（重命名会破坏共享环境且 |
| AC-O1D | blocked | BLOCKED: allowVaultDelete=true 路径需重启插件（默认配置 false；未改动共享 QA 实例配置）; 默认 allowVaultDelete=false：DELETE /vaults/ignis-qa-vault（无 confirm）→ 403/40303（req=3dad281f-6b9f-4c1e-98bb-399cfee4118c）；带正确 confirm → 403/40303（req=f0241029-72b9-44de-947e-42b69cfe3f60）且 vault 仍在；启用后成功路径与缺/错 confirm 400 未验证（需配置重启，不在默认环境范围）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | BLOCKED: allowVaultDelete=true 路径需重启插件（默认配置 false；未改动共享 QA 实 |
| AC-O1X | pass | host 直写文件（磁盘，不经 API）后 POST /vaults/ignis-qa-vault/refresh → 200 ok（reconciled=true, drifted=true, req=d8c63600-dda5-4be5-bc44-5d9a4ac24882）；搜索/列表可见（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O1E | pass | GET /vaults/ignis-qa-vault/export → 200 zip（4425 bytes，15 项，含 README.md；req=3c4b5dd0-a227-4cbd-bbdf-87a3402a2b04）；非法名 CON、.hidden → 400/40096（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O2R | pass | folder.list 排序条目 [note1.md, sub/]（req=33a04d3c-7cd6-4cec-9f9b-05872d0a421e）；folder.tree 3 项含 size/mtime/type；stat type=file size=6；缺失 → 404/40400（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O2Q | pass | pathPrefix=QA-Acceptance/Folder-Q 命中 [QA-Acceptance/Folder-Q/in.md]（1 条，不含 Folder-Q-extra/-out）；带尾 / 结果一致（req=61fca467-5a92-46bb-9871-2e7565d92efa）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O2W | pass | 创建 QA-Acceptance/Projects/2026/Q1 → 201 created=true（req=d0bca612-6dd0-4526-94f0-9cc77f16742d），重复 → 200 created=false；stat type=folder；../escape → 400/40021；同名文件 → 409/40920（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O2M | pass | folder.move QA-Acceptance/MoveSrc→QA-Acceptance/MoveDst 200（linksRewritten=3, req=9aa79cfe-a8db-4a30-9220-4e637d71f5e7）；旧路径 404/40400；Ref.md 改写为 [[MoveDst/a]]/[[MoveDst/sub/b/…]] 且 /graph/links 解析到 QA-Acceptance/MoveDst/… 无 unresolved、a.md backlinks 含 Ref.md；folder.copy 递归一致（2 files）；目标冲突 → 409/40920，overwrite=true → 200（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O2D | pass | 非空无 recursive → 409/40921 无副作用（req=d18a1bbf-08c0-4b2f-9eab-3504b6756cc9）；recursive → trash（trashedTo=.trash/QA-Acceptance/DelFolder 1），原路径 404，/trash/find 命中；permanent 缺 confirm → 400/40092、错 → 400/40093、正确 → permanent 且 trash 无残留（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O2E | pass | folder.export → zip（400 bytes，含 note1.md/note2.md；req=2a22e4df-3e44-4ebe-acc9-f13819ab0041）；../etc 与 /abs → 400/40021（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O3R | fail | FAIL: REST Target-Scope: marker 未生效：返回与 content 相同（"\nPara B text ^block-b\n\n# Sub\n\nsecond para"，req=26729c5c-11cb-4bec-8b45-5dccc08bc847）；MCP vault_read scope=marker 正常（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O3Q | fail | FAIL: JsonLogic(frontmatter) via jsonlogic+json → []（req=4ea9256e-fa94-4552-9aeb-b60a938cd873）；同一规则 application/json → ["QA-Acceptance/Note-Q/draft-q.md"]（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O3W | pass | PUT/POST/PATCH（replace/prepend/append/delete/frontmatter/createTargetIfMissing）读回一致；stale ifMatch → REST 409/40930（req=aa954095-9852-4725-93de-96ba27918332）且文件字节不变、fresh → 200；MCP vault_write/append/patch/stale→isError 40930 一致（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O3M | pass | MOVE → 204（req=350d4abd-17a2-4ff9-a99b-212ef1d2fae6），旧路径 404/40400、新路径可读、Ref 链接改写为 dst；COPY → 204 且内容一致；冲突 409/40920、Allow-Overwrite → 204（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O3D | pass | 默认 DELETE → 204（req=3f7627fe-9b3f-45e0-8cdd-513fe19958d4），原路径 404/40400，/trash/find 命中；permanent 错 confirm → 400/40093、正确 → 204 且 trash 无残留；删除不存在 → 404/40400（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O3E | pass | 非法 YAML frontmatter PUT → 400/40005（req=95175939-b58b-420c-b325-ba833516b72f）且文件保持原字节；document map 返回 headings/blocks/frontmatterFields=[title]；md/JSON 读取 200（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O4R | pass | REST GET 哈希一致、HEAD content-length=70；MCP vault_read_binary base64/mime=image/png/size=70 一致；1 MiB+16B 经 MCP → isError 41310 + hint 指向 REST（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O4Q | pass | POST /search/files 按文件名命中 QA-Acceptance/Att-Q/qaattamy5vrdxmnjmto.png（req=21b68fa6-d49c-4be8-96ac-7abc3fda7aa8）；extensions=["png"] 命中（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O4W | pass | REST PUT 二进制回读哈希一致（req=d3f2ed27-83d5-4ac1-8aa4-2e4f01a1148d）；MCP vault_write_binary → ok 且哈希一致（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O4M | pass | MOVE/COPY 附件字节一致（sha256 相同），MOVE 后原路径 404（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O4D | pass | 默认删除进 .trash（/trash/find 命中）；permanent 缺 confirm → 400/40092、正确 → 204 且 trash 无残留（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O4E | pass | GET 附件 Content-Type=image/png；folder export zip 含 mime.png；vault export zip 含附件条目（16892 bytes）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O5R | pass | property.list 返回 3 键与类型正确（req=095d5bfb-a0c9-441b-8fa2-08b9042f0e47）；document map frontmatterFields=[title,status,count]；MCP property_list 一致（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O5Q | fail | FAIL: JsonLogic(frontmatter.status=="draft") via jsonlogic+json → []（req=48fefe32-0ff6-4e96-aa3d-b42f354b9b86）；同一规则 application/json → ["QA-Acceptance/Note-Q/draft-q.md","QA-Acceptance/Note-W/note.md","QA-Acceptance/Prop/draft-q.md","QA-Acceptance/Prop/p.md"]（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O5W | pass | 5 种类型写入读回类型一致（string/number/boolean/array/object）；POST 冲突 → 409/40900（reason=frontmatter_key_collision，req=19d36c38-b954-4f89-ad83-5dc7ecc59bc0）；新增键读回正确；stale ifMatch → 409/40930 且值不变（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O5D | pass | 删除 added_key 后键消失且其余键不变（req=e4af211f-b764-45b1-8d41-e13f06ad4238）；删除不存在键 → 404/40400（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O5X | pass | types 读写一致并落盘 .obsidian/types.json（req=4b2f49fc-8cbb-42df-a253-5af94ffe71a4，needsReload=true）；非法值（空串/数字）→ 400/40091 且原值不变（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O5E | pass | 非法 YAML frontmatter 写入 → 400/40005 且文件不变（req=d26cfcf9-d7bb-4255-a69d-89b557928d78）；property.set value=null → 400/40091 且文件不变（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O6R | pass | GET /tags/ 层级计数正确（a/b/c、a/b、a、hier 均 ≥1；shared=2，req=abc2d36b-52bf-4104-bad2-329bccadf1b8）；note tags 去重（leaf 出现 1 次）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O6Q | fail | FAIL: JsonLogic(tags) via jsonlogic+json → []（req=55bea07f-9a44-458e-bef2-848c59b84e22）；同一规则 application/json → ["QA-Acceptance/Tag/a.md","QA-Acceptance/Tag/b.md"]（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O6W | fail | FAIL: tag.remove both expected 2xx, got 400 (errorCode=40005, requestId=530bdaab-28a6-4b16-88cb-839e93afc268, body={"message":"Document frontmatter could not be parsed.\nCannot parse frontmatter line 3: []","errorCode":40005,"requestId":"530bdaab-28a6-4b16-88cb-839e93afc268"})；同 AC-O6W 用例（tag.remove 覆盖 O6-D）：FAIL: tag.remove both expected 2xx, got 400 (errorCode=40005, requestId=530bdaab-28a6-4b16-88cb-839e93afc268, body={"message":"Document frontmatter could not be parsed.\nCannot parse frontmatter line 3: []","errorCode":40005,"requestId":"530bdaab-28a6-4b16-88cb-839e93afc268"})（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O6E | pass | GET /tags/export json（7 标签，req=73e62a09-650b-4657-b277-86e485d9c20b）与 csv（表头 name,count、含 qa-accept/shared、Content-Disposition attachment）一致；MCP tag_export ok（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O7R | pass | B.backlinks=[A,C]、A.links=[B]、D.unresolvedLinks 含 NoSuch-graph-node（req=6606a7ff-ce66-4198-992b-75ca631fd22b）；note 元数据同源一致（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O7Q | fail | FAIL: JsonLogic(backlinks) via jsonlogic+json → []（req=5bd9146d-16ca-4589-9360-137bf982eadb）；同一规则 application/json → ["QA-Acceptance/Graph/B.md"]（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O7W | pass | patch 插入 [[targetw]] 后 links 含 targetw、targetw.backlinks 含 w.md；删除后 backlinks 移除；离线 MOVE 后 mref 链接改写为 m3 且 /graph/links 解析无断链（req=02cbe97f-b0d2-43b8-ab36-53972d9d3464）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O7M | pass | 正常 MOVE 后 backlinks 指向新路径、无断链（req=198a8149-7c72-40d7-ba94-9c04043a19bb）；Allow-Broken-Links: true → 跳过重写 + X-Link-Warnings=[broken_links_allowed]（req=363e643c-68b6-48ba-a172-ffda04c1aac9）、旧链接成为 unresolved；MCP vault_move allowBrokenLinks ok（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O7D | pass | 删除 d2.md 后 d1 的入链进入 unresolvedLinks（req=cb2e0958-ef11-4a8b-a0f8-12e427a5543c）；patch 删除 e1 链接后 e2.backlinks 移除（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O7E | pass | GET /graph/broken-links 返回 {items,total=4,limit,offset,hasMore}（req=e549a781-1137-4491-b686-9b8ee4759d6c），含 {source: Graph/D.md, target: NoSuch-graph-node}；MCP link_broken 一致（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O8R | pass | canvas.read 返回原文与写入 JSON 一致（bytes=186，req=1b2a85b1-146e-49fa-8d01-fdcadb5a600f）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O8W | pass | 非对象 JSON PUT → 400/40094 且旧文件未覆盖（req=e827aba8-21a7-41e6-b0c6-a72cd364c3ba）；畸形 JSON → 传输层 400（Ignis body parser，body={error:internal}，无 errorCode/requestId）且旧文件未覆盖；非 .canvas 路径 → 400/40091（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O8M | pass | MOVE/COPY .canvas 内容一致，MOVE 后原路径 404/40400（req=8f2f1e7a-8eb4-4240-abc4-ce8eb609ba88）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O8D | pass | 默认删除进 .trash 可查；permanent 缺 confirm → 400/40092、正确 → 204 且 trash 无残留（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O8E | pass | validate valid → valid=true nodeCount=1；非法结构 → 200 valid=false + errors[missing_edge_endpoint]；未知类型 → warnings[unknown_node_type]；非法 JSON → 400/40094（req=b8f50a39-2d7f-44c7-b80f-caf3f60c74bd）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O9R | pass | base.list 返回 QA-Acceptance/Base/t.base + views=[Table/table]（req=88894a07-9bed-426d-96a3-c3ef83a5cec7）；base.read 返回 parsed/views/valid=true 且 raw 一致（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O9Q | blocked | BLOCKED: base.query 需可用的 Bases 运行时（无 tab → 50301；Obsidian tab 在线但 Bases 运行时不可用 → 50303）; POST /base/query → 503/50301 BRIDGE_OFFLINE（req=4128b174-2694-42ad-ae95-2fc14c5d4f25，message: The Ignis browser tab for this vault is not connected.）；行集/列与 Obsidian 同视图一致性的验收未执行（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | BLOCKED: base.query 需可用的 Bases 运行时（无 tab → 50301；Obsidian ta |
| AC-O9W | pass | base.create → 201 + views + unknown_property 告警（req=a934d289-4822-485f-9a8c-ff8411a64379）；重复 → 409/40920；非法 YAML → 400/40095；经文件级写入更新后 base.read 反映 Table2（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O9M | pass | MOVE/COPY .base 后内容一致、原路径 404/40400（req=5694a1a4-1cbc-4341-836d-e9a6043f387b）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O9D | pass | 默认删除进 .trash 可查；permanent + confirm → 204 且 trash 无残留（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O9E | blocked | BLOCKED: base.export 需可用的 Bases 运行时；base.validate（YAML/引用校验）已验证; GET /base/export → 503/50301（The Ignis browser tab for this vault is not connected.，req=886a7111-bdcb-47d5-918f-483a109b9f07）；base.validate 有效 YAML → valid=true + unknown_property(ghost_prop)，非法 YAML → valid=false + invalid_yaml；CSV/JSON/MD 导出一致性未执行（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | BLOCKED: base.export 需可用的 Bases 运行时；base.validate（YAML/引用校验） |
| AC-O10R | blocked | GET /dataview → 503/50301 BRIDGE_OFFLINE（req=70163a27-e040-49dd-a629-ce8b230164dd）；启用时 hasApi=true 分支未验证（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | GET /dataview → 503/50301 BRIDGE_OFFLINE（req=70163a27-e040-4 |
| AC-O10Q | blocked | POST /dataview/query → 503/50301 BRIDGE_OFFLINE（req=820b7ee6-d4d9-40ff-843d-ee85a83a2b20）；LIST/TABLE 结果验证未执行（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | POST /dataview/query → 503/50301 BRIDGE_OFFLINE（req=820b7ee6 |
| AC-O10E | blocked | POST /dataview/query（format=json）→ 503/50301 BRIDGE_OFFLINE（req=8bce041c-f309-4012-ae69-210a36f40da0）；JSON/table/list 输出与 Obsidian 抽样一致未执行（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | POST /dataview/query（format=json）→ 503/50301 BRIDGE_OFFLINE（ |
| AC-O11R | pass | GET /plugins → 200，30 个插件（30 个核心插件 enabled 与 core-plugins.json 逐项一致；Dataview 未安装 → 不在列表；hasApi=true: 无，req=486ad68b-699f-4614-8015-eebe7a78c18e）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O11W | pass | 离线 enable → community-plugins.json 含 qa-fixture + needsReload=true（req=02825c9b-5e5a-4bf2-b169-bb8aa7ef8466），重复 already=true，disable 移除；未知插件 404/40403、核心插件 400/40091、非法 id 400；settings merge/备份/needsReload 正确（req=1ff1ffde-c4de-4e02-a00d-4335b35c2947）；非白名单 .obsidian 文件 → 403/40302，patch config → 400/40091（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O11E | pass | backup.list 返回 11 个备份（最新 20261227T132453458Z-820e，req=5f545ba7-237f-454c-bf42-83f89b560439）；restore 后 data.json 恢复为 {a:1,b:2} 且 byte-identical to backup file（needsReload=true）；未知 backupId → 404/40400、未知 target → 404/40403（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O12R | pass | GET /commands/ → 200，206 个命令（id+name 唯一；前 2: ignis-bridge:open-workspace-in-new-tab, ignis-bridge:refresh-vault-from-disk；req=abf80888-d9f6-48a2-87f9-349392eefc18）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O12X | blocked | BLOCKED: 白名单内命令成功执行与 awaitingUserInteraction 需 commandAllowlist 配置（默认空，需重启插件）；白名单拒绝门已验证; 默认空 commandAllowlist：POST /commands/editor:toggle-bold/ → 403/40304（details.commandId，req=263450f7-6718-4168-9330-692dcf34b91c）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | BLOCKED: 白名单内命令成功执行与 awaitingUserInteraction 需 commandAllowl |
| AC-O13R | blocked | BLOCKED: 测试扩展未注册（扩展须由来源插件经 companion getPublicApi 注册；QA vault 未安装测试扩展插件）; GET /extensions → {extensions:[]}（req=d77225aa-611c-447e-a15c-187ee0807310）；已鉴权 GET / → apiExtensions=[]；测试扩展注册后列出与 plugins hasApi=true 未验证（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | BLOCKED: 测试扩展未注册（扩展须由来源插件经 companion getPublicApi 注册；QA vaul |
| AC-O13Q | blocked | BLOCKED: tools/list 合并扩展工具需测试扩展注册（当前无注册扩展）; MCP tools/list → 79 个内置工具（18 上游 + 61 catalog，含 vault_list/capabilities_list，无 ext_* 工具）；扩展工具合并未验证（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | BLOCKED: tools/list 合并扩展工具需测试扩展注册（当前无注册扩展） |
| AC-O13X | blocked | BLOCKED: 扩展路由/工具调用成功与 Dataview 适配器调用成功未验证（无测试扩展；QA vault 未安装 Dataview 插件）；未注册路径 404 与无 eval 表面已验证; 未注册扩展路径 → 404/40400（req=7a82615e-6f14-493c-949e-55c49854b969）；dataview.query → 503/50301（req=91e2007f-c627-481b-ae6c-1fc393824a69）；capabilities adapters[dataview].available=false reason=bridge_offline；API 表面无 eval/exec/proxy（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | BLOCKED: 扩展路由/工具调用成功与 Dataview 适配器调用成功未验证（无测试扩展；QA vault 未安装 |
| AC-O13E | pass | GET /capabilities 返回 apiVersion=1、plugin=local-rest-api、79 coreOps（op/cells/mutating/rest 字段齐全）、adapters[dataview] 含名称/来源插件/2 操作（available=false reason=bridge_offline）、extensions=[]（req=8caba885-f3bf-4237-beb4-14e39c703f0d）；MCP capabilities_list 一致（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O14R | pass | GET /server/settings 仅白名单 11 键（无 allowedHosts/wsOrigins/proxyAllowPrivate，req=1bfe4871-8ac7-4e3d-b948-bb067fbb8407）；/server/plugins 含 local-rest-api enabledVaults=[ignis-qa-vault] loaded=true（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O14W | pass | tabTitle→note、writeCoalesceMs→7 读回生效并已还原（req=bbb4dbf5-9029-45e8-bddd-859b838b28df）；headless-sync 按 vault 启用/停用后 /server/plugins enabledVaults 反映变化（req=04214818-7bd1-41ee-8a0f-f845738d0011）；未知插件 → 404/40403（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O14E | pass | 6 类非法值（enum/负值/越界/空白列表/未知键）→ 400/40091 且 details.field 正确；GET 回读设置未变化（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O14X | pass | 真实 Ignis 插件表面 /api/exec→404/40400、/api/exec→404/40400、/api/proxy→404/40400、/exec→404/40400、/proxy→404/40400（req=dd91786a-6053-4ee8-97ab-12e17bfe4563）；无 exec/proxy 代理入口（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O15R | pass | 删除 QA-Acceptance/Trash/t1.md 后 GET /trash 返回 {trashPath:.trash/QA-Acceptance/Trash/t1.md, originalPath:QA-Acceptance/Trash/t1.md, type:file, size:22, mtime}（req=3ca3d087-8230-4f8e-82d0-b80a7e5a7f82），按 trashPath 升序；MCP trash_list 一致（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O15Q | pass | GET /trash/find?path=QA-Acceptance/Trash/t1.md 命中 1 条（req=826601d1-4849-4794-9c25-8972302014d1）；不存在原路径 → 空集（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O15D | pass | trash.restore 恢复到原路径且内容一致（req=867c3ca1-38e0-423a-a395-e4a60d646566）；目标存在未 overwrite → 409/40920、overwrite=true → 200 且 displacedTo；trash.purge 缺 confirm → 400/40092、错 → 400/40093、正确（trashPath）→ purged 1 条（req=e258544a-1803-4b60-8a8d-e11015673df7）；all=true 需 confirm=vault id，重复清空幂等（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O15E | pass | GET /trash/export → JSON（format=json, vault=ignis-qa-vault, total=18, 含 t1，Content-Disposition trash-*.json，req=ed24ee78-e37c-4587-aa5f-6c193a4c1cf3）；MCP trash_export 一致（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O16R | pass | GET /ui/active → {path:"README.md"}（req=84cf4c70-ac13-4f17-97a1-0f2c958397fd）；GET /vault/README.md Accept: text/html → 200 text/html 且含渲染标签（<h1 data-heading="Ignis QA vault (`ignis-qa-vault`)" dir="au…，req=7f7acaf4-3897-4583-923a-2e7e50745cf6）（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-O16X | pass | POST /open/README.md → 204（req=1656f4f8-1c43-4b01-8748-f6d4ea472182）；随后 GET /ui/active → {path:"README.md"} 活动文件变为目标路径（2026-12-27，`tests/acceptance/runtime/v1-cells.mjs`） | — |
| AC-E1 | blocked | 部分：`skills/` 3 个核心 skill + 模板落地（PR #6）；S-E1 扫描 0 管理面 URL；零代码新任务演示未执行 | 零代码演示未执行 |
| AC-E2 | blocked | 部分：fork `rest-semantic.test.js` Dataview 适配器测试（进程内）通过；QA 环境未安装 Dataview 插件（503/50304），真实适配器调用未验证 | Dataview 未安装 |
| AC-E3 | blocked | 部分：ExtensionBridge 进程内 fork 测试通过；QA 环境无测试扩展插件（`/extensions` → `[]`），注册后可见可调未验证 | 无测试扩展 |
| AC-E4 | blocked | 部分：`GET /commands/` → 200（在线 tab，206 命令）；白名单外拒绝 403/40304；白名单内成功与 awaitingUserInteraction 需 commandAllowlist 配置（默认空） | commandAllowlist 空 |
| AC-E5 | pass | 直连 MCP 会话：`initialize`（protocolVersion 2025-06-18、Mcp-Session-Id）→ `tools/list` 79 工具 → `tools/call` `capabilities_list`（79 coreOps、vault=ignis-qa-vault）与 `vault_list` 成功（requestId `261e8f69…`/`388645dd…`）；`multica agent update --mcp-config-file` → 403 平台权限限制（已记录，不列 Operator 待办）；自挂 agent 运行未执行（2026-12-27，`tests/acceptance/runtime/e5-mcp.mjs`） | — |
| AC-E6 | blocked | 部分：`templates/e6-autopilot/` 示例落地（PR #6）；autopilot 运行验证未执行 | autopilot 演示未执行 |
| AC-E7 | blocked | 部分：插件在真实 Ignis 经 `/api/ext/local-rest-api` 挂载并启用（v1.1.0，loaded=true，enabledVaults=[ignis-qa-vault]）；上游 8 测试/署名 sha256 一致 + Linux CI SUCCESS；启停 local-rest-api 自身未执行（会中断插件表面） | local-rest-api 启停未执行 |
| AC-E8 | pass | 进程内探针（`capabilities` 79 coreOps、MCP `tools/list` 79 工具）无 eval/exec/proxy；catalog 无 eval/exec/proxy op；源码无 `eval(`/`new Function`/`vm`；`admin.js` 白名单无 exec/proxy；真实 Ignis 实测 `/api/exec`、`/api/proxy`、`/exec`、`/proxy` → 404/40400（2026-12-27，`tests/acceptance/impl/` + `v1-cells.mjs`） | — |
| AC-G1 | pass | S-G1 pass（40 runtime + 4 skill 0 findings）；验收套件全部请求经插件 BASE（无直连管理面）；audit.jsonl 2610 行 = 1187 intent + 1423 result（474 拒绝 result、112 confirmUsed=true），全部写操作可查（2026-12-27，`v1-cells.mjs` + `audit.jsonl`） | — |
| AC-G2 | blocked | 部分：S-G2 pass（40 runtime + 4 skill files 0 命中）+ CI Hardcode scan 0；「新增业务用法只新增 skill（git diff 为空）」演示未执行 | 零代码演示未执行 |
| AC-G3 | pass | main `docs/research/source-map.md` 与 PRD §8.2 逐格一致（112 §4 行覆盖 73 v1 格）；6 pinned ref 经 `gh api` 解析且 commit SHA 与 §1 完整 SHA 一致（`check-g3-source-map.mjs --check-refs`，2026-12-27）；R2/R3 spdx NOASSERTION 以 LICENSE 原文为准；5 组新建证据 N-01…N-05 各 ≥2 检索链接与理由 | — |
| AC-G4 | blocked | 部分：路径门 `.git`/`.trash` → 403/40302、`.obsidian` 非白名单 403/40302、traversal 400/40021（实测）；确认门 40092/40093/40303/40920（实测）；审计 2610 行无正文/密钥、拒绝留痕、可导出；secret scan 0 命中；readOnly=true 运行时拒绝未验证（需配置重启；fork `gates.test.js` 已覆盖） | readOnly 配置未切换 |
| AC-G5 | pass | Linux CI `Upstream tests (AC-G5)` SUCCESS（run 52106305295，PR #10 `14f94e9`，2026-12-27）；8/8 上游测试 + 7/7 署名文件 sha256 与上游 `a0e793f` 一致（`check-g5-upstream-tests.mjs`）；本机 Windows 仅 `config-security.test.js:37` NTFS mode 断言失败（上游既有） | — |
| AC-G6 | pass | `docs/acceptance/v1-acceptance-report.md` 74/74 格逐格独立记录（PASS 55 / FAIL 8 / BLOCKED 11，均附证据与 requestId）；CI `scripts/ci/acceptance-records.mjs` 通过（2026-12-27） | — |
| AC-G7 | blocked | 部分：E5（直连 MCP）与 E8 通过；新增测试用 skill（E1）与测试用扩展插件（E3）未执行 | E1/E3 演示未执行 |

## 5. 额外必测（架构 §7 hand-off）

23 项：PASS 17 · BLOCKED 6。逐项证据见下表。

| 测试 ID | 关联 AC | 状态 | 证据 | 阻塞 |
|---|---|---|---|---|
| `X-E5-1` | AC-E5 | pass | 直连 MCP：`initialize` → `tools/list` 79 工具 → `tools/call` `capabilities_list`+`vault_list` 成功（Bearer，requestId 261e8f69…/388645dd…）；`multica agent update --mcp-config-file` → 403 平台权限（agent token 无 mcp_config 写权限，已记录）；2026-12-27，`tests/acceptance/runtime/e5-mcp.mjs` | — |
| `X-RO-1` | AC-G4 | blocked | fork `tests-v1/gates.test.js` 只读门进程内覆盖通过；运行时 readOnly=true 需改配置重启（默认 false），未执行 | readOnly 配置未切换 |
| `X-RO-2` | AC-G4 | blocked | fork `tests-v1/gates.test.js` 只读扩展 fail-closed 进程内覆盖通过；运行时未执行 | readOnly 配置未切换 |
| `X-RO-3` | AC-G4 | blocked | fork `tests-v1/gates.test.js` 只读读路径未受影响进程内覆盖通过；运行时未执行 | readOnly 配置未切换 |
| `X-PATH-1` | AC-G4 | pass | 真实 Ignis：`POST /folders {path:"../escape"}` → 400/40021；`GET /folders/export?path=../etc`、`path=/abs` → 400/40021（`v1-cells.mjs` O2-W/O2-E，2026-12-27） | — |
| `X-PATH-2` | AC-G4 | pass | 真实 Ignis（夹具存在时）：`.git/HEAD` 读/写 → 403/40302 forbidden_git；`.trash/reserved-probe.md` 读 → 403/40302 reserved_trash；搜索排除 .trash；symlink 越界未构造（2026-12-27，`v1-cells.mjs` + 手动探针） | — |
| `X-PATH-3` | AC-G4 | pass | 非白名单 `.obsidian/app.json` 读/写 → 403/40302 obsidian_not_whitelisted；`PUT /vault/.obsidian/appearance.json` → 204 + `X-Needs-Reload: true`；`note.patch` 命中 `.obsidian/types.json` → 400/40091；非对象 JSON → 400/40094 不落盘（2026-12-27，`v1-cells.mjs`） | — |
| `X-PATH-4` | AC-G4 | blocked | fork `gates.test.js` allow/deny 策略进程内覆盖通过；运行时需设置 pathPolicy 并重启，未执行 | pathPolicy 未配置 |
| `X-CONFIRM-1` | AC-G4 | pass | 真实 Ignis：file/folder/canvas/attachment 的 `permanent=true` 缺 confirm → 400/40092、错 → 400/40093、正确（路径规范化相等）→ 删除成功且审计 confirmUsed=true；不回显 submitted 值（2026-12-27，`v1-cells.mjs`） | — |
| `X-CONFIRM-2` | AC-O1D | blocked | 默认 allowVaultDelete=false：DELETE /vaults/ignis-qa-vault（无/带正确 confirm）→ 403/40303 且 vault 仍在；开启后缺/错 confirm 400 路径需改配置重启，未执行 | allowVaultDelete 配置未切换 |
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

## 6. 失败项（回 @valve 修复）

在真实 Ignis（main @ `464399a`，插件 v1.1.0）上逐格运行发现的 4 个缺陷（8 个 FAIL 格）：

1. **F-01 `POST /search` 使用契约规定的 `Content-Type: application/vnd.olrapi.jsonlogic+json` 时任何规则都返回 `[]`**（影响 O3-Q、O5-Q、O6-Q、O7-Q；同一规则用 `application/json` 返回预期集合）。
   - 根因（inferred，`plugins/obsidian-ignis-rest-api/server-plugin/lib/routes.js:21`）：`rawBody()` 对 `isJsonContentType(ct) && req.body !== undefined` 直接 `next()`；Ignis 的 `express.json()` 只解析 `application/json`，vendor `+json` 类型未解析时 `req.body` 是 `{}`，于是 `jsonBody()` 返回 `{}` → `structuredSearch` 用空规则求值 → `[]`（静默错误结果，应为 400/40094 或按真实 body 求值）。
   - 证据：O3-Q `jsonlogic+json → []`（req `4ea9256e-fa94-4552-9aeb-b60a938cd873`）vs `application/json → [QA-Acceptance/Note-Q/draft-q.md]`；O5-Q req `48fefe32-0ff6-4e96-aa3d-b42f354b9b86`；O6-Q req `55bea07f-9a44-458e-bef2-848c59b84e22`；O7-Q req `5bd9146d-16ca-4589-9360-137bf982eadb`。
2. **F-02 `tag.remove` 移除最后一枚 frontmatter 标签时写出无法解析的 YAML `tags:\n  []`**（影响 O6-W、O6-D）。操作在落盘后抛 `400/40005`，该笔记随即不可读（`GET /vault/{path}` → 40005，且 `/tags/` 全局扫描也 40005）。
   - 证据：O6-W req `530bdaab-28a6-4b16-88cb-839e93afc268`，错误 `Document frontmatter could not be parsed. Cannot parse frontmatter line 3:   []`；落盘文件实测为 `tags:\n  []`（`workdir/.ignis-qa/vaults/ignis-qa-vault/QA-Acceptance/Tag/W/t.md`，已由用例 finally 修复为合法笔记）。
3. **F-03 REST 目标读取忽略 `Target-Scope` 头**（影响 O3-R）：`GET /vault/{path}/heading/Heading%20B` 带 `Target-Scope: marker` 或 `markerAndContent` 返回与 `content` 相同的全文片段；MCP `vault_read {scope:"marker"}` 正确返回 `"Heading B"`。
   - 根因（inferred，`routes.js` GET `/vault/*` 的 `parse` 未传 `__scope: req.get('Target-Scope')`，`core.js:560` 的 `c.params.scope || c.params.__scope || 'content'` 恒为 `content`）。
   - 证据：O3-R req `26729c5c-11cb-4bec-8b45-5dccc08bc847`。
4. **F-04 `vault.create` 后新 vault 不出现在 `GET /vaults`**（影响 O1-W；O1-M 因无第二个已启用 vault 标 BLOCKED）：`POST /vaults {name}` → 201 + Location + 磁盘 `.obsidian/` ✓、非法名 400/40096 ✓、重复 409/40922 ✓；但 `GET /vaults`（`ctx.getEnabledVaults()`）仍为 `[ignis-qa-vault]`。且 `POST /server/plugins/local-rest-api/enable?vault=<new>` 无法为新 vault 启用：`X-Ignis-Vault` 头优先于 `?vault=`，无头时 `?vault=<new>` 又被 §1.3 启用列表校验 404/40401（`server.js:145-153` 仅用 `c.vaultId`，未接受目标 vault 参数；与契约 §6.14「`?vault=<vault>`（省略 → 解析值）」不一致）。需 @valve 按契约修正 vault 生命周期与启用语义（或由 @wire/@void 确认 AC-O1W「出现在列表」口径）。
   - 证据：O1-W req `cbdcb129-a858-4758-8c76-9ef177913123`；O1-M req `550ae7dc-3419-43c4-b9a3-9380fa6b9317`。

**观察（非格级 FAIL，供改进）**

- 畸形 JSON 请求体在 Ignis `express.json()` 层被拒：HTTP 400 `{"error":"internal"}`（无 `errorCode`/`requestId`），未到达插件 → 契约 §1.4/§6.8 的 `40094` 映射对「语法错误 JSON」不可达；合法但非对象的 JSON（如 `[1,2]`）→ 400/40094 正常。空请求体 `PUT /canvas` 写入 `null`（3 bytes）。
- 上游 `yaml.js`（未改动上游文件）接受部分非法 YAML：`title: [unclosed`、`title: "unterminated`、`a: b: c` 写入返回 204；`: bad` 正确 400/40005。O3-E/O5-E 以 `: bad` 验证通过。
- `base.query` / `base.export` 在在线 Obsidian 1.15.1 下返回 `503/50303 Bases runtime is not available`（FORK.md 已标注 companion Bases 为 inferred，O9-Q/O9-E 保持 BLOCKED）。
- O1-D（`allowVaultDelete=true` 成功路径）、O12-X（白名单内命令成功 + `awaitingUserInteraction`）、X-RO-*（`readOnly=true`）、X-PATH-4（`pathPolicy`）、X-CONFIRM-2（vault 删除开启后）需修改 QA 实例配置并重启插件；默认配置分支已实测，in-process `tests-v1/gates.test.js` 覆盖全部分支，待后续用带配置的专用实例补齐。
- 环境运维记录：运行中 Docker Desktop 引擎曾退出一次（Ignis 不可达），已用 DEV-159 `start.ps1`（先手动拉起 Docker Desktop，脚本 PS5.1 下 `docker info` 报 NativeCommandError 的老问题）恢复；`server.plugins.disable local-rest-api` 会关闭插件自身路由（已通过 Ignis 管理路由恢复），O14-W 只用 `headless-sync` 做启停。

## 7. 下一轮动作

1. @valve 修复 F-01…F-04 → PR；@filter 复跑 `tests/acceptance/runtime/v1-cells.mjs`（离线）与 `--only bridge-online`（在线）并回填 `cell-results.json` → `generate-acceptance-records.mjs` → 更新本报告；预期 O1-W、O3-R、O3-Q、O5-Q、O6-Q、O6-W/D、O7-Q 由 FAIL 转 PASS。
2. 环境补齐项（不阻塞已通过项）：QA vault 安装 Dataview 插件 → O10 三格 + O13-X 可验；Bases companion 运行时修复/确认 → O9-Q/O9-E；注册测试扩展插件 → O13-R/Q/X、E3/G7；提供带 `readOnly=true`/`allowVaultDelete=true`/`commandAllowlist`/`pathPolicy` 的配置重启实例 → X-RO-*、X-PATH-4、X-CONFIRM-2、O1-D、O12-X；O1-M 需第二个已启用 vault。
3. AC-E5 自挂 agent 路径：`multica agent update --mcp-config-file` 实测 403（平台权限，agent token 无 `mcp_config` 写权限）——已记录，不再列 Operator 待办；直连 MCP 会话已验证通过。若后续平台放开权限，`node tests/acceptance/runtime/e5-mcp.mjs --agent-mcp` 可直接复验（含 `--mcp-config null` 清理）。
