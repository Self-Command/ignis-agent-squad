# Ignis Agent Squad v1 — 逐格验收记录（AC-G6）

> 供 CI 门禁 `scripts/ci/acceptance-records.mjs` 读取（列：`Cell` · `AC` · `Result` · `Evidence`；Result 取值 `PASS` / `FAIL` / `BLOCKED`；release 要求全部 `PASS`）。
> 本文件由 `node tests/acceptance/generate-acceptance-records.mjs` 从 `tests/acceptance/data/cell-results.json` 与验收矩阵生成；`tests/acceptance/report.test.mjs` 断言与本生成结果一致并执行 CI 门禁。禁止手改。
> 最近更新：2026-12-27 · 对照实现：main @ 464399a (PR #10 fork) · QA env DEV-159 (http://localhost:8080, ignis-qa-vault) · 逐 AC 说明与静态检查见 `docs/qa/acceptance-report.md`。

计数：74 格（73 v1 + 1 负向 O14-X）—— PASS 55 · FAIL 8 · BLOCKED 11。

| Cell | AC | Result | Evidence |
|---|---|---|---|
| O1-R | AC-O1R | PASS | PASS: GET /vaults 200 (default=ignis-qa-vault, req=d0aab8f5-4dfb-4d72-866d-c8d0d67ad068); info 200 (files=1, req=ad3a495b-1bb1-4424-bb05-71a690867b48); 未知 vault → 404/40401; MCP vaults_list ok |
| O1-W | AC-O1W | FAIL | FAIL: FAIL: AC-O1W "出现在列表" 未满足：POST /vaults → 201 + Location（req=cbdcb129-a858-4758-8c76-9ef177913123）+ 磁盘生成 .obsidian/ ✓ + 非法名 ../x→400/40096, .hidden→400/40096, CON→400/40096, a/b→400/40096 + 重复 409/40922 均通过；但 GET /vaults 仍为 [ignis-qa-vault]（vault.list 返回 ctx.getEnabledVaults()，新 vault 未自动启用插件；server.plugins.enable 亦无法为其启用，见 O14-W） |
| O1-M | AC-O1M | BLOCKED | BLOCKED: BLOCKED: 唯一已启用 vault 为共享 QA vault ignis-qa-vault（重命名会破坏共享环境且 defaultVault/插件启用名会失配）；新建 vault 未对该插件启用，rename 按 §1.3 返回 404/40401; 对新建未启用 vault ignis-qa-tmp-rb7k 调用 rename → 404/40401（req=550ae7dc-3419-43c4-b9a3-9380fa6b9317，符合 §1.3 启用列表解析）；旧名 404/新名可读/冲突 409 的完整验收需第二个已启用 vault，未在本环境执行 |
| O1-D | AC-O1D | BLOCKED | BLOCKED: BLOCKED: allowVaultDelete=true 路径需重启插件（默认配置 false；未改动共享 QA 实例配置）; 默认 allowVaultDelete=false：DELETE /vaults/ignis-qa-vault（无 confirm）→ 403/40303（req=3dad281f-6b9f-4c1e-98bb-399cfee4118c）；带正确 confirm → 403/40303（req=f0241029-72b9-44de-947e-42b69cfe3f60）且 vault 仍在；启用后成功路径与缺/错 confirm 400 未验证（需配置重启，不在默认环境范围） |
| O1-X | AC-O1X | PASS | PASS: host 直写文件（磁盘，不经 API）后 POST /vaults/ignis-qa-vault/refresh → 200 ok（reconciled=true, drifted=true, req=d8c63600-dda5-4be5-bc44-5d9a4ac24882）；搜索/列表可见 |
| O1-E | AC-O1E | PASS | PASS: GET /vaults/ignis-qa-vault/export → 200 zip（4425 bytes，15 项，含 README.md；req=3c4b5dd0-a227-4cbd-bbdf-87a3402a2b04）；非法名 CON、.hidden → 400/40096 |
| O2-R | AC-O2R | PASS | PASS: folder.list 排序条目 [note1.md, sub/]（req=33a04d3c-7cd6-4cec-9f9b-05872d0a421e）；folder.tree 3 项含 size/mtime/type；stat type=file size=6；缺失 → 404/40400 |
| O2-Q | AC-O2Q | PASS | PASS: pathPrefix=QA-Acceptance/Folder-Q 命中 [QA-Acceptance/Folder-Q/in.md]（1 条，不含 Folder-Q-extra/-out）；带尾 / 结果一致（req=61fca467-5a92-46bb-9871-2e7565d92efa） |
| O2-W | AC-O2W | PASS | PASS: 创建 QA-Acceptance/Projects/2026/Q1 → 201 created=true（req=d0bca612-6dd0-4526-94f0-9cc77f16742d），重复 → 200 created=false；stat type=folder；../escape → 400/40021；同名文件 → 409/40920 |
| O2-M | AC-O2M | PASS | PASS: folder.move QA-Acceptance/MoveSrc→QA-Acceptance/MoveDst 200（linksRewritten=3, req=9aa79cfe-a8db-4a30-9220-4e637d71f5e7）；旧路径 404/40400；Ref.md 改写为 [[MoveDst/a]]/[[MoveDst/sub/b/…]] 且 /graph/links 解析到 QA-Acceptance/MoveDst/… 无 unresolved、a.md backlinks 含 Ref.md；folder.copy 递归一致（2 files）；目标冲突 → 409/40920，overwrite=true → 200 |
| O2-D | AC-O2D | PASS | PASS: 非空无 recursive → 409/40921 无副作用（req=d18a1bbf-08c0-4b2f-9eab-3504b6756cc9）；recursive → trash（trashedTo=.trash/QA-Acceptance/DelFolder 1），原路径 404，/trash/find 命中；permanent 缺 confirm → 400/40092、错 → 400/40093、正确 → permanent 且 trash 无残留 |
| O2-E | AC-O2E | PASS | PASS: folder.export → zip（400 bytes，含 note1.md/note2.md；req=2a22e4df-3e44-4ebe-acc9-f13819ab0041）；../etc 与 /abs → 400/40021 |
| O3-R | AC-O3R | FAIL | FAIL: FAIL: REST Target-Scope: marker 未生效：返回与 content 相同（"\nPara B text ^block-b\n\n# Sub\n\nsecond para"，req=26729c5c-11cb-4bec-8b45-5dccc08bc847）；MCP vault_read scope=marker 正常 |
| O3-Q | AC-O3Q | FAIL | FAIL: FAIL: JsonLogic(frontmatter) via jsonlogic+json → []（req=4ea9256e-fa94-4552-9aeb-b60a938cd873）；同一规则 application/json → ["QA-Acceptance/Note-Q/draft-q.md"] |
| O3-W | AC-O3W | PASS | PASS: PUT/POST/PATCH（replace/prepend/append/delete/frontmatter/createTargetIfMissing）读回一致；stale ifMatch → REST 409/40930（req=aa954095-9852-4725-93de-96ba27918332）且文件字节不变、fresh → 200；MCP vault_write/append/patch/stale→isError 40930 一致 |
| O3-M | AC-O3M | PASS | PASS: MOVE → 204（req=350d4abd-17a2-4ff9-a99b-212ef1d2fae6），旧路径 404/40400、新路径可读、Ref 链接改写为 dst；COPY → 204 且内容一致；冲突 409/40920、Allow-Overwrite → 204 |
| O3-D | AC-O3D | PASS | PASS: 默认 DELETE → 204（req=3f7627fe-9b3f-45e0-8cdd-513fe19958d4），原路径 404/40400，/trash/find 命中；permanent 错 confirm → 400/40093、正确 → 204 且 trash 无残留；删除不存在 → 404/40400 |
| O3-E | AC-O3E | PASS | PASS: 非法 YAML frontmatter PUT → 400/40005（req=95175939-b58b-420c-b325-ba833516b72f）且文件保持原字节；document map 返回 headings/blocks/frontmatterFields=[title]；md/JSON 读取 200 |
| O4-R | AC-O4R | PASS | PASS: REST GET 哈希一致、HEAD content-length=70；MCP vault_read_binary base64/mime=image/png/size=70 一致；1 MiB+16B 经 MCP → isError 41310 + hint 指向 REST |
| O4-Q | AC-O4Q | PASS | PASS: POST /search/files 按文件名命中 QA-Acceptance/Att-Q/qaattamy5vrdxmnjmto.png（req=21b68fa6-d49c-4be8-96ac-7abc3fda7aa8）；extensions=["png"] 命中 |
| O4-W | AC-O4W | PASS | PASS: REST PUT 二进制回读哈希一致（req=d3f2ed27-83d5-4ac1-8aa4-2e4f01a1148d）；MCP vault_write_binary → ok 且哈希一致 |
| O4-M | AC-O4M | PASS | PASS: MOVE/COPY 附件字节一致（sha256 相同），MOVE 后原路径 404 |
| O4-D | AC-O4D | PASS | PASS: 默认删除进 .trash（/trash/find 命中）；permanent 缺 confirm → 400/40092、正确 → 204 且 trash 无残留 |
| O4-E | AC-O4E | PASS | PASS: GET 附件 Content-Type=image/png；folder export zip 含 mime.png；vault export zip 含附件条目（16892 bytes） |
| O5-R | AC-O5R | PASS | PASS: property.list 返回 3 键与类型正确（req=095d5bfb-a0c9-441b-8fa2-08b9042f0e47）；document map frontmatterFields=[title,status,count]；MCP property_list 一致 |
| O5-Q | AC-O5Q | FAIL | FAIL: FAIL: JsonLogic(frontmatter.status=="draft") via jsonlogic+json → []（req=48fefe32-0ff6-4e96-aa3d-b42f354b9b86）；同一规则 application/json → ["QA-Acceptance/Note-Q/draft-q.md","QA-Acceptance/Note-W/note.md","QA-Acceptance/Prop/draft-q.md","QA-Acceptance/Prop/p.md"] |
| O5-W | AC-O5W | PASS | PASS: 5 种类型写入读回类型一致（string/number/boolean/array/object）；POST 冲突 → 409/40900（reason=frontmatter_key_collision，req=19d36c38-b954-4f89-ad83-5dc7ecc59bc0）；新增键读回正确；stale ifMatch → 409/40930 且值不变 |
| O5-D | AC-O5D | PASS | PASS: 删除 added_key 后键消失且其余键不变（req=e4af211f-b764-45b1-8d41-e13f06ad4238）；删除不存在键 → 404/40400 |
| O5-X | AC-O5X | PASS | PASS: types 读写一致并落盘 .obsidian/types.json（req=4b2f49fc-8cbb-42df-a253-5af94ffe71a4，needsReload=true）；非法值（空串/数字）→ 400/40091 且原值不变 |
| O5-E | AC-O5E | PASS | PASS: 非法 YAML frontmatter 写入 → 400/40005 且文件不变（req=d26cfcf9-d7bb-4255-a69d-89b557928d78）；property.set value=null → 400/40091 且文件不变 |
| O6-R | AC-O6R | PASS | PASS: GET /tags/ 层级计数正确（a/b/c、a/b、a、hier 均 ≥1；shared=2，req=abc2d36b-52bf-4104-bad2-329bccadf1b8）；note tags 去重（leaf 出现 1 次） |
| O6-Q | AC-O6Q | FAIL | FAIL: FAIL: JsonLogic(tags) via jsonlogic+json → []（req=55bea07f-9a44-458e-bef2-848c59b84e22）；同一规则 application/json → ["QA-Acceptance/Tag/a.md","QA-Acceptance/Tag/b.md"] |
| O6-W | AC-O6W | FAIL | FAIL: FAIL: tag.remove both expected 2xx, got 400 (errorCode=40005, requestId=530bdaab-28a6-4b16-88cb-839e93afc268, body={"message":"Document frontmatter could not be parsed.\nCannot parse frontmatter line 3: []","errorCode":40005,"requestId":"530bdaab-28a6-4b16-88cb-839e93afc268"}) |
| O6-D | AC-O6W | FAIL | 同 AC-O6W 用例（tag.remove 覆盖 O6-D）：FAIL: tag.remove both expected 2xx, got 400 (errorCode=40005, requestId=530bdaab-28a6-4b16-88cb-839e93afc268, body={"message":"Document frontmatter could not be parsed.\nCannot parse frontmatter line 3: []","errorCode":40005,"requestId":"530bdaab-28a6-4b16-88cb-839e93afc268"}) |
| O6-E | AC-O6E | PASS | PASS: GET /tags/export json（7 标签，req=73e62a09-650b-4657-b277-86e485d9c20b）与 csv（表头 name,count、含 qa-accept/shared、Content-Disposition attachment）一致；MCP tag_export ok |
| O7-R | AC-O7R | PASS | PASS: B.backlinks=[A,C]、A.links=[B]、D.unresolvedLinks 含 NoSuch-graph-node（req=6606a7ff-ce66-4198-992b-75ca631fd22b）；note 元数据同源一致 |
| O7-Q | AC-O7Q | FAIL | FAIL: FAIL: JsonLogic(backlinks) via jsonlogic+json → []（req=5bd9146d-16ca-4589-9360-137bf982eadb）；同一规则 application/json → ["QA-Acceptance/Graph/B.md"] |
| O7-W | AC-O7W | PASS | PASS: patch 插入 [[targetw]] 后 links 含 targetw、targetw.backlinks 含 w.md；删除后 backlinks 移除；离线 MOVE 后 mref 链接改写为 m3 且 /graph/links 解析无断链（req=02cbe97f-b0d2-43b8-ab36-53972d9d3464） |
| O7-M | AC-O7M | PASS | PASS: 正常 MOVE 后 backlinks 指向新路径、无断链（req=198a8149-7c72-40d7-ba94-9c04043a19bb）；Allow-Broken-Links: true → 跳过重写 + X-Link-Warnings=[broken_links_allowed]（req=363e643c-68b6-48ba-a172-ffda04c1aac9）、旧链接成为 unresolved；MCP vault_move allowBrokenLinks ok |
| O7-D | AC-O7D | PASS | PASS: 删除 d2.md 后 d1 的入链进入 unresolvedLinks（req=cb2e0958-ef11-4a8b-a0f8-12e427a5543c）；patch 删除 e1 链接后 e2.backlinks 移除 |
| O7-E | AC-O7E | PASS | PASS: GET /graph/broken-links 返回 {items,total=4,limit,offset,hasMore}（req=e549a781-1137-4491-b686-9b8ee4759d6c），含 {source: Graph/D.md, target: NoSuch-graph-node}；MCP link_broken 一致 |
| O8-R | AC-O8R | PASS | PASS: canvas.read 返回原文与写入 JSON 一致（bytes=186，req=1b2a85b1-146e-49fa-8d01-fdcadb5a600f） |
| O8-W | AC-O8W | PASS | PASS: 非对象 JSON PUT → 400/40094 且旧文件未覆盖（req=e827aba8-21a7-41e6-b0c6-a72cd364c3ba）；畸形 JSON → 传输层 400（Ignis body parser，body={error:internal}，无 errorCode/requestId）且旧文件未覆盖；非 .canvas 路径 → 400/40091 |
| O8-M | AC-O8M | PASS | PASS: MOVE/COPY .canvas 内容一致，MOVE 后原路径 404/40400（req=8f2f1e7a-8eb4-4240-abc4-ce8eb609ba88） |
| O8-D | AC-O8D | PASS | PASS: 默认删除进 .trash 可查；permanent 缺 confirm → 400/40092、正确 → 204 且 trash 无残留 |
| O8-E | AC-O8E | PASS | PASS: validate valid → valid=true nodeCount=1；非法结构 → 200 valid=false + errors[missing_edge_endpoint]；未知类型 → warnings[unknown_node_type]；非法 JSON → 400/40094（req=b8f50a39-2d7f-44c7-b80f-caf3f60c74bd） |
| O9-R | AC-O9R | PASS | PASS: base.list 返回 QA-Acceptance/Base/t.base + views=[Table/table]（req=88894a07-9bed-426d-96a3-c3ef83a5cec7）；base.read 返回 parsed/views/valid=true 且 raw 一致 |
| O9-Q | AC-O9Q | BLOCKED | BLOCKED: BLOCKED: base.query 需可用的 Bases 运行时（无 tab → 50301；Obsidian tab 在线但 Bases 运行时不可用 → 50303）; POST /base/query → 503/50301 BRIDGE_OFFLINE（req=4128b174-2694-42ad-ae95-2fc14c5d4f25，message: The Ignis browser tab for this vault is not connected.）；行集/列与 Obsidian 同视图一致性的验收未执行 |
| O9-W | AC-O9W | PASS | PASS: base.create → 201 + views + unknown_property 告警（req=a934d289-4822-485f-9a8c-ff8411a64379）；重复 → 409/40920；非法 YAML → 400/40095；经文件级写入更新后 base.read 反映 Table2 |
| O9-M | AC-O9M | PASS | PASS: MOVE/COPY .base 后内容一致、原路径 404/40400（req=5694a1a4-1cbc-4341-836d-e9a6043f387b） |
| O9-D | AC-O9D | PASS | PASS: 默认删除进 .trash 可查；permanent + confirm → 204 且 trash 无残留 |
| O9-E | AC-O9E | BLOCKED | BLOCKED: BLOCKED: base.export 需可用的 Bases 运行时；base.validate（YAML/引用校验）已验证; GET /base/export → 503/50301（The Ignis browser tab for this vault is not connected.，req=886a7111-bdcb-47d5-918f-483a109b9f07）；base.validate 有效 YAML → valid=true + unknown_property(ghost_prop)，非法 YAML → valid=false + invalid_yaml；CSV/JSON/MD 导出一致性未执行 |
| O10-R | AC-O10R | BLOCKED | BLOCKED: GET /dataview → 503/50301 BRIDGE_OFFLINE（req=70163a27-e040-49dd-a629-ce8b230164dd）；启用时 hasApi=true 分支未验证 |
| O10-Q | AC-O10Q | BLOCKED | BLOCKED: POST /dataview/query → 503/50301 BRIDGE_OFFLINE（req=820b7ee6-d4d9-40ff-843d-ee85a83a2b20）；LIST/TABLE 结果验证未执行 |
| O10-E | AC-O10E | BLOCKED | BLOCKED: POST /dataview/query（format=json）→ 503/50301 BRIDGE_OFFLINE（req=8bce041c-f309-4012-ae69-210a36f40da0）；JSON/table/list 输出与 Obsidian 抽样一致未执行 |
| O11-R | AC-O11R | PASS | PASS: GET /plugins → 200，30 个插件（30 个核心插件 enabled 与 core-plugins.json 逐项一致；Dataview 未安装 → 不在列表；hasApi=true: 无，req=486ad68b-699f-4614-8015-eebe7a78c18e） |
| O11-W | AC-O11W | PASS | PASS: 离线 enable → community-plugins.json 含 qa-fixture + needsReload=true（req=02825c9b-5e5a-4bf2-b169-bb8aa7ef8466），重复 already=true，disable 移除；未知插件 404/40403、核心插件 400/40091、非法 id 400；settings merge/备份/needsReload 正确（req=1ff1ffde-c4de-4e02-a00d-4335b35c2947）；非白名单 .obsidian 文件 → 403/40302，patch config → 400/40091 |
| O11-E | AC-O11E | PASS | PASS: backup.list 返回 11 个备份（最新 20261227T132453458Z-820e，req=5f545ba7-237f-454c-bf42-83f89b560439）；restore 后 data.json 恢复为 {a:1,b:2} 且 byte-identical to backup file（needsReload=true）；未知 backupId → 404/40400、未知 target → 404/40403 |
| O12-R | AC-O12R | PASS | PASS: GET /commands/ → 200，206 个命令（id+name 唯一；前 2: ignis-bridge:open-workspace-in-new-tab, ignis-bridge:refresh-vault-from-disk；req=abf80888-d9f6-48a2-87f9-349392eefc18） |
| O12-X | AC-O12X | BLOCKED | BLOCKED: BLOCKED: 白名单内命令成功执行与 awaitingUserInteraction 需 commandAllowlist 配置（默认空，需重启插件）；白名单拒绝门已验证; 默认空 commandAllowlist：POST /commands/editor:toggle-bold/ → 403/40304（details.commandId，req=263450f7-6718-4168-9330-692dcf34b91c） |
| O13-R | AC-O13R | BLOCKED | BLOCKED: BLOCKED: 测试扩展未注册（扩展须由来源插件经 companion getPublicApi 注册；QA vault 未安装测试扩展插件）; GET /extensions → {extensions:[]}（req=d77225aa-611c-447e-a15c-187ee0807310）；已鉴权 GET / → apiExtensions=[]；测试扩展注册后列出与 plugins hasApi=true 未验证 |
| O13-Q | AC-O13Q | BLOCKED | BLOCKED: BLOCKED: tools/list 合并扩展工具需测试扩展注册（当前无注册扩展）; MCP tools/list → 79 个内置工具（18 上游 + 61 catalog，含 vault_list/capabilities_list，无 ext_* 工具）；扩展工具合并未验证 |
| O13-X | AC-O13X | BLOCKED | BLOCKED: BLOCKED: 扩展路由/工具调用成功与 Dataview 适配器调用成功未验证（无测试扩展；QA vault 未安装 Dataview 插件）；未注册路径 404 与无 eval 表面已验证; 未注册扩展路径 → 404/40400（req=7a82615e-6f14-493c-949e-55c49854b969）；dataview.query → 503/50301（req=91e2007f-c627-481b-ae6c-1fc393824a69）；capabilities adapters[dataview].available=false reason=bridge_offline；API 表面无 eval/exec/proxy |
| O13-E | AC-O13E | PASS | PASS: GET /capabilities 返回 apiVersion=1、plugin=local-rest-api、79 coreOps（op/cells/mutating/rest 字段齐全）、adapters[dataview] 含名称/来源插件/2 操作（available=false reason=bridge_offline）、extensions=[]（req=8caba885-f3bf-4237-beb4-14e39c703f0d）；MCP capabilities_list 一致 |
| O14-R | AC-O14R | PASS | PASS: GET /server/settings 仅白名单 11 键（无 allowedHosts/wsOrigins/proxyAllowPrivate，req=1bfe4871-8ac7-4e3d-b948-bb067fbb8407）；/server/plugins 含 local-rest-api enabledVaults=[ignis-qa-vault] loaded=true |
| O14-W | AC-O14W | PASS | PASS: tabTitle→note、writeCoalesceMs→7 读回生效并已还原（req=bbb4dbf5-9029-45e8-bddd-859b838b28df）；headless-sync 按 vault 启用/停用后 /server/plugins enabledVaults 反映变化（req=04214818-7bd1-41ee-8a0f-f845738d0011）；未知插件 → 404/40403 |
| O14-E | AC-O14E | PASS | PASS: 6 类非法值（enum/负值/越界/空白列表/未知键）→ 400/40091 且 details.field 正确；GET 回读设置未变化 |
| O14-X | AC-O14X | PASS | 真实 Ignis 插件表面 /api/exec→404/40400、/api/exec→404/40400、/api/proxy→404/40400、/exec→404/40400、/proxy→404/40400（req=dd91786a-6053-4ee8-97ab-12e17bfe4563）；无 exec/proxy 代理入口 |
| O15-R | AC-O15R | PASS | PASS: 删除 QA-Acceptance/Trash/t1.md 后 GET /trash 返回 {trashPath:.trash/QA-Acceptance/Trash/t1.md, originalPath:QA-Acceptance/Trash/t1.md, type:file, size:22, mtime}（req=3ca3d087-8230-4f8e-82d0-b80a7e5a7f82），按 trashPath 升序；MCP trash_list 一致 |
| O15-Q | AC-O15Q | PASS | PASS: GET /trash/find?path=QA-Acceptance/Trash/t1.md 命中 1 条（req=826601d1-4849-4794-9c25-8972302014d1）；不存在原路径 → 空集 |
| O15-D | AC-O15D | PASS | PASS: trash.restore 恢复到原路径且内容一致（req=867c3ca1-38e0-423a-a395-e4a60d646566）；目标存在未 overwrite → 409/40920、overwrite=true → 200 且 displacedTo；trash.purge 缺 confirm → 400/40092、错 → 400/40093、正确（trashPath）→ purged 1 条（req=e258544a-1803-4b60-8a8d-e11015673df7）；all=true 需 confirm=vault id，重复清空幂等 |
| O15-E | AC-O15E | PASS | PASS: GET /trash/export → JSON（format=json, vault=ignis-qa-vault, total=18, 含 t1，Content-Disposition trash-*.json，req=ed24ee78-e37c-4587-aa5f-6c193a4c1cf3）；MCP trash_export 一致 |
| O16-R | AC-O16R | PASS | PASS: GET /ui/active → {path:"README.md"}（req=84cf4c70-ac13-4f17-97a1-0f2c958397fd）；GET /vault/README.md Accept: text/html → 200 text/html 且含渲染标签（<h1 data-heading="Ignis QA vault (`ignis-qa-vault`)" dir="au…，req=7f7acaf4-3897-4583-923a-2e7e50745cf6） |
| O16-X | AC-O16X | PASS | PASS: POST /open/README.md → 204（req=1656f4f8-1c43-4b01-8748-f6d4ea472182）；随后 GET /ui/active → {path:"README.md"} 活动文件变为目标路径 |
