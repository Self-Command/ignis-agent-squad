# Ignis Agent Squad v1 — 逐格验收记录（AC-G6）

> 供 CI 门禁 `scripts/ci/acceptance-records.mjs` 读取（列：`Cell` · `AC` · `Result` · `Evidence`；Result 取值 `PASS` / `FAIL` / `BLOCKED`；release 要求全部 `PASS`）。
> 本文件由 `node tests/acceptance/generate-acceptance-records.mjs` 从 `tests/acceptance/data/cell-results.json` 与验收矩阵生成；`tests/acceptance/report.test.mjs` 断言与本生成结果一致并执行 CI 门禁。禁止手改。
> 最近更新：2026-12-27 · 对照实现：QA build cf4898e (main e55131d + PR #13 015d0df + PR #14 8678d70) · QA env DEV-159/DEV-161 (http://localhost:8080, ignis-qa-vault; offline + online pass) · 逐 AC 说明与静态检查见 `docs/qa/acceptance-report.md`。

计数：74 格（73 v1 + 1 负向 O14-X）—— PASS 74 · FAIL 0 · BLOCKED 0。

| Cell | AC | Result | Evidence |
|---|---|---|---|
| O1-R | AC-O1R | PASS | PASS: GET /vaults 200 (default=ignis-qa-vault, req=4f791173-4983-4626-89f2-ba5d5049c4d2); info 200 (files=1, req=870ab77c-9850-4fd8-b573-eedc8ee86205); 未知 vault → 404/40401; MCP vaults_list ok |
| O1-W | AC-O1W | PASS | PASS: 创建 ignis-qa-tmp-vgju → 201 + Location（req=7e700210-c17f-4838-8c0e-e705fc4bf0ee）；自动启用并出现在 GET /vaults 与 /vaults/{vault} 200；磁盘生成 .obsidian/ ✓；非法名 ../x→400/40096, .hidden→400/40096, CON→400/40096, a/b→400/40096；已存在 → 409/40922 |
| O1-M | AC-O1M | PASS | PASS: rename ignis-qa-tmp-vgju → ignis-qa-tmp-vgju-r 200（renamed=true, req=ecffbcd7-d461-4548-a6ee-892c2ade992f）；旧名 404/40401、新名 info 200、keep.md 经新 vault 读回一致且磁盘保留；/vaults 迁移（旧名移除/新名加入）；改名到已启用 vault → 409/40922 且列表不变；清理：disable?vault= → enabledVaults 移除并删除目录 |
| O1-D | AC-O1D | PASS | PASS: 默认 allowVaultDelete=false：DELETE /vaults/ignis-qa-vault（无/带正确 confirm）→ 403/40303（req=66669561-c4d6-4503-bb9d-3cbfbbb1a467/18bff715-6088-4377-9a20-c22f352f9336）且 vault 仍在；policy 变体 allowVaultDelete=true：临时 vault ignis-qa-tmp-del-vogs 缺 confirm → 400/40092、错 → 400/40093（REST + MCP）且仍在、正确 → 200 ok（req=e6dd28b1-3810-4cb5-8777-dfe85c17b409）、GET /vaults 移除、info 404/40401、audit result ok confirmUsed=true（req=a94449d6-e2b5-470b-896a-3be0b15708b6） |
| O1-X | AC-O1X | PASS | PASS: host 直写文件（磁盘，不经 API）后 POST /vaults/ignis-qa-vault/refresh → 200 ok（reconciled=false, drifted=false, req=d4509911-c3ce-420a-8ff2-0de6ce343ea2）；搜索/列表可见 |
| O1-E | AC-O1E | PASS | PASS: GET /vaults/ignis-qa-vault/export → 200 zip（496635 bytes，19 项，含 README.md；req=ea68cbb3-6433-4f96-8095-dd14a971f18f）；非法名 CON、.hidden → 400/40096 |
| O2-R | AC-O2R | PASS | PASS: folder.list 排序条目 [note1.md, sub/]（req=b0d4f9d0-84f3-4ca5-a2a0-f4cd46352f62）；folder.tree 3 项含 size/mtime/type；stat type=file size=6；缺失 → 404/40400 |
| O2-Q | AC-O2Q | PASS | PASS: pathPrefix=QA-Acceptance/Folder-Q 命中 [QA-Acceptance/Folder-Q/in.md]（1 条，不含 Folder-Q-extra/-out）；带尾 / 结果一致（req=74fafb67-cfe8-4d24-8642-b8c8ca3d2f56） |
| O2-W | AC-O2W | PASS | PASS: 创建 QA-Acceptance/Projects/2026/Q1 → 201 created=true（req=5c899bde-d808-466c-b173-14e474e263a8），重复 → 200 created=false；stat type=folder；../escape → 400/40021；同名文件 → 409/40920 |
| O2-M | AC-O2M | PASS | PASS: folder.move QA-Acceptance/MoveSrc→QA-Acceptance/MoveDst 200（linksRewritten=3, req=83f3ec8e-cd20-4750-bcbf-f50f062539c1）；旧路径 404/40400；Ref.md 改写为 [[MoveDst/a]] 与带别名链接 MoveDst/sub/b（别名 B alias）且 /graph/links 解析到 QA-Acceptance/MoveDst/… 无 unresolved、a.md backlinks 含 Ref.md；folder.copy 递归一致（2 files）；目标冲突 → 409/40920，overwrite=true → 200 |
| O2-D | AC-O2D | PASS | PASS: 非空无 recursive → 409/40921 无副作用（req=4b1fe563-57ae-4cfe-9ba3-f162c562baf9）；recursive → trash（trashedTo=.trash/QA-Acceptance/DelFolder），原路径 404，/trash/find 命中；permanent 缺 confirm → 400/40092、错 → 400/40093、正确 → permanent 且 trash 无残留 |
| O2-E | AC-O2E | PASS | PASS: folder.export → zip（400 bytes，含 note1.md/note2.md；req=9c4d2003-e9e4-4b26-81f5-20cf9f3c716e）；../etc 与 /abs → 400/40021 |
| O3-R | AC-O3R | PASS | PASS: raw/metadata/document-map/heading+block+frontmatter（Target-Scope content/marker=Heading B/markerAndContent）/MCP vault_read 均符合（req=43c48e0d-1a2c-4a26-a723-f9da2e30b560）；B.backlinks=[A,C]、A.links=[B]、Broken.unresolvedLinks 含断链；缺失 → 404/40400 |
| O3-Q | AC-O3Q | PASS | PASS: simple 搜索命中带 context（1 match，req=3827a33a-574f-45f0-bc83-ebb367b7262d）；JsonLogic frontmatter.status=="draft" → QA-Acceptance/Note-Q/draft-q.md；backlinks 含 back-q.md → QA-Acceptance/Note-Q/draft-q.md（back-q.md 链接 draft-q.md） |
| O3-W | AC-O3W | PASS | PASS: PUT/POST/PATCH（replace/prepend/append/delete/frontmatter/createTargetIfMissing）读回一致；stale ifMatch → REST 409/40930（req=7d7530e2-6b15-4d30-8cce-db1efa25b36b）且文件字节不变、fresh → 200；MCP vault_write/append/patch/stale→isError 40930 一致 |
| O3-M | AC-O3M | PASS | PASS: MOVE → 204（req=0ce8fc55-c63f-4a6e-96a5-0982fb8b56b2），旧路径 404/40400、新路径可读、Ref 链接改写为 dst；COPY → 204 且内容一致；冲突 409/40920、Allow-Overwrite → 204 |
| O3-D | AC-O3D | PASS | PASS: 默认 DELETE → 204（req=ede733e0-2f05-40a2-b47c-3b6fecd5dcb7），原路径 404/40400，/trash/find 命中；permanent 错 confirm → 400/40093、正确 → 204 且 trash 无残留；删除不存在 → 404/40400 |
| O3-E | AC-O3E | PASS | PASS: 非法 YAML frontmatter PUT → 400/40005（req=32921c40-c268-40ba-b551-71a360d92565）且文件保持原字节；document map 返回 headings/blocks/frontmatterFields=[title]；md/JSON 读取 200 |
| O4-R | AC-O4R | PASS | PASS: REST GET 哈希一致、HEAD content-length=70；MCP vault_read_binary base64/mime=image/png/size=70 一致；1 MiB+16B 经 MCP → isError 41310 + hint 指向 REST |
| O4-Q | AC-O4Q | PASS | PASS: POST /search/files 按文件名命中 QA-Acceptance/Att-Q/qaattamy5xviulmun4g.png（req=d00cc768-2a47-4b9b-8811-89fbd1194d44）；extensions=["png"] 命中 |
| O4-W | AC-O4W | PASS | PASS: REST PUT 二进制回读哈希一致（req=a662dff0-6dee-444a-9992-24fad64def6c）；MCP vault_write_binary → ok 且哈希一致 |
| O4-M | AC-O4M | PASS | PASS: MOVE/COPY 附件字节一致（sha256 相同），MOVE 后原路径 404 |
| O4-D | AC-O4D | PASS | PASS: 默认删除进 .trash（/trash/find 命中）；permanent 缺 confirm → 400/40092、正确 → 204 且 trash 无残留 |
| O4-E | AC-O4E | PASS | PASS: GET 附件 Content-Type=image/png；folder export zip 含 mime.png；vault export zip 含附件条目（509242 bytes） |
| O5-R | AC-O5R | PASS | PASS: property.list 返回 3 键与类型正确（req=2076bc6b-ec72-42dd-a3c2-d5087d838917）；document map frontmatterFields=[title,status,count]；MCP property_list 一致 |
| O5-Q | AC-O5Q | PASS | PASS: 结构化搜索 frontmatter.status=="draft" 命中 Prop/draft-q.md（req=b6ad7772-df27-490f-82ce-234fbe745d9a） |
| O5-W | AC-O5W | PASS | PASS: 5 种类型写入读回类型一致（string/number/boolean/array/object）；POST 冲突 → 409/40900（reason=frontmatter_key_collision，req=ba8e1ddc-352b-4bda-9f37-037665d8c99c）；新增键读回正确；stale ifMatch → 409/40930 且值不变 |
| O5-D | AC-O5D | PASS | PASS: 删除 added_key 后键消失且其余键不变（req=7399b623-f14b-4884-831b-be38c3d1a12b）；删除不存在键 → 404/40400 |
| O5-X | AC-O5X | PASS | PASS: types 读写一致并落盘 .obsidian/types.json（req=de345ab0-90fd-4290-ad97-7857f2993a7f，needsReload=true）；非法值（空串/数字）→ 400/40091 且原值不变 |
| O5-E | AC-O5E | PASS | PASS: 非法 YAML frontmatter 写入 → 400/40005 且文件不变（req=d5c47468-a590-43cb-947b-d1cfaa7a773e）；property.set value=null → 400/40091 且文件不变 |
| O6-R | AC-O6R | PASS | PASS: GET /tags/ 层级计数正确（a/b/c、a/b、a、hier 均 ≥1；shared=2，req=058e5e46-6f6b-400c-b8e4-86b30fde55f6）；note tags 去重（leaf 出现 1 次） |
| O6-Q | AC-O6Q | PASS | PASS: 按标签 qa-accept/shared 查询命中 a.md、b.md（req=4ab6934d-f0d4-476b-80f1-d90adc3af098） |
| O6-W | AC-O6W | PASS | PASS: frontmatter/inline/both 三种位置增删读回正确；重复添加幂等（changed/unchanged，req=e708ebcf-7cb7-4bec-b4c4-11eebcbacf30）；inline 未写入代码块；非法标签 → 400/40096；MCP tag_add/tag_remove 一致 |
| O6-D | AC-O6W | PASS | 同 AC-O6W 用例（tag.remove 覆盖 O6-D）：PASS: frontmatter/inline/both 三种位置增删读回正确；重复添加幂等（changed/unchanged，req=e708ebcf-7cb7-4bec-b4c4-11eebcbacf30）；inline 未写入代码块；非法标签 → 400/40096；MCP tag_add/tag_remove 一致 |
| O6-E | AC-O6E | PASS | PASS: GET /tags/export json（7 标签，req=caeece73-097e-4c9d-b770-83dcc44f7744）与 csv（表头 name,count、含 qa-accept/shared、Content-Disposition attachment）一致；MCP tag_export ok |
| O7-R | AC-O7R | PASS | PASS: B.backlinks=[A,C]、A.links=[B]、D.unresolvedLinks 含 NoSuch-graph-node（req=9047490b-1fa4-4291-b9d4-8cc8bfbfdec5）；note 元数据同源一致 |
| O7-Q | AC-O7Q | PASS | PASS: graph.query neighbors/traverse/path/statistics/tag-traverse 与图结构一致（req=12473eef-bdde-4cbd-8b4e-eae067963d0d）；JsonLogic backlinks 查询命中 A、C |
| O7-W | AC-O7W | PASS | PASS: patch 插入 [[targetw]] 后 links 含 targetw、targetw.backlinks 含 w.md；删除后 backlinks 移除；离线 MOVE 后 mref 链接改写为 m3 且 /graph/links 解析无断链（req=75470877-a204-4e9a-8972-e44e36ac0c64） |
| O7-M | AC-O7M | PASS | PASS: 正常 MOVE 后 backlinks 指向新路径、无断链（req=f2b18a3b-8402-4db4-86e5-a9aa53585267）；Allow-Broken-Links: true → 跳过重写 + X-Link-Warnings=[broken_links_allowed]（req=dad972d0-ebca-4c27-aeea-21eee9eac6d3）、旧链接成为 unresolved；MCP vault_move allowBrokenLinks ok |
| O7-D | AC-O7D | PASS | PASS: 删除 d2.md 后 d1 的入链进入 unresolvedLinks（req=8bb7da65-695b-4749-b956-ee9b664cd6f4）；patch 删除 e1 链接后 e2.backlinks 移除 |
| O7-E | AC-O7E | PASS | PASS: GET /graph/broken-links 返回 {items,total=4,limit,offset,hasMore}（req=1a048155-0a29-46b9-98f7-1b96180d4d0f），含 {source: Graph/D.md, target: NoSuch-graph-node}；MCP link_broken 一致 |
| O8-R | AC-O8R | PASS | PASS: canvas.read 返回原文与写入 JSON 一致（bytes=186，req=d69745ad-7d23-4235-9281-c83610faece1） |
| O8-W | AC-O8W | PASS | PASS: 非对象 JSON PUT → 400/40094 且旧文件未覆盖（req=242d8106-4870-4fe3-bb4f-704df1285685）；畸形 JSON → 传输层 400（Ignis body parser，body={error:internal}，无 errorCode/requestId）且旧文件未覆盖；非 .canvas 路径 → 400/40091 |
| O8-M | AC-O8M | PASS | PASS: MOVE/COPY .canvas 内容一致，MOVE 后原路径 404/40400（req=ffced767-04af-4a6c-87d0-60f5a0c8f4d4） |
| O8-D | AC-O8D | PASS | PASS: 默认删除进 .trash 可查；permanent 缺 confirm → 400/40092、正确 → 204 且 trash 无残留 |
| O8-E | AC-O8E | PASS | PASS: validate valid → valid=true nodeCount=1；非法结构 → 200 valid=false + errors[missing_edge_endpoint]；未知类型 → warnings[unknown_node_type]；非法 JSON → 400/40094（req=8bed450b-1657-4da3-9954-1a0e421c34ee） |
| O9-R | AC-O9R | PASS | PASS: base.list 返回 QA-Acceptance/Base/t.base + views=[Table/table]（req=000ce989-91ba-4c4a-92b3-57775af9d8d2）；base.read 返回 parsed/views/valid=true 且 raw 一致 |
| O9-Q | AC-O9Q | PASS | PASS: POST /base/query → 200 rows=3（rec1/rec2/rec3，status=open,open,moot）columns=["名称","status"] total=3 hasMore=false（req=0f6d32ee-f37c-47cf-b174-738092fe0015） |
| O9-W | AC-O9W | PASS | PASS: base.create → 201 + views + unknown_property 告警（req=f1b3d428-7690-4526-a5d5-77efe63c5ee3）；重复 → 409/40920；非法 YAML → 400/40095；经文件级写入更新后 base.read 反映 Table2 |
| O9-M | AC-O9M | PASS | PASS: MOVE/COPY .base 后内容一致、原路径 404/40400（req=6372390c-8adf-4110-976b-f122088eeea9） |
| O9-D | AC-O9D | PASS | PASS: 默认删除进 .trash 可查；permanent + confirm → 204 且 trash 无残留 |
| O9-E | AC-O9E | PASS | PASS: base.export csv → 200 text/csv 4 行（表头+rec1/rec2/rec3，req=51219251-e7f2-4af5-9c7c-ebca7e22e275）；json → rows=3 columns=2（req=552add9c-63d8-49f3-a468-f2fe871f733f）；markdown → 表格含同一行集（req=7633de0e-ad02-4f10-aa47-3222650d43ac） |
| O10-R | AC-O10R | PASS | PASS: GET /dataview → 200 installed=true enabled=true hasApi=true version=0.5.68（req=2a38d687-af2b-43d8-9546-2d881f857383）；capabilities adapters[dataview].available=true（req=c9da08ff-c82a-44f9-9dd4-bfd17f9eecf5） |
| O10-Q | AC-O10Q | PASS | PASS: LIST FROM "" → 200 rowCount=4（req=2df6182b-ec6c-4ed1-b87e-29041b2ef23e）；TABLE file.name FROM "" → 200 rowCount=4（req=4967ed5a-bb48-4be6-9fad-46441b04af97）；无匹配 LIST → 200 rowCount=0 空集非错误（req=70874d6a-0d0d-4716-a2e4-8e8a766cb04b） |
| O10-E | AC-O10E | PASS | PASS: TABLE file.name FROM "" format=json → 200 headers=["File","file.name"] rows=4 rowCount=4（req=d24adaf7-ffa8-4786-9e2d-9f822c986ae9）；format=table → 200 rowCount=4（req=2b66dbeb-0886-41c1-9f0f-ee2b38efebdb） |
| O11-R | AC-O11R | PASS | PASS: GET /plugins → 200，32 个插件（30 个核心插件 enabled 与 core-plugins.json 逐项一致；Dataview 存在；hasApi=true: dataview,qa-test-ext，req=ff29c5f7-3498-4494-b4ca-d159fd2cf59c） |
| O11-W | AC-O11W | PASS | PASS: 离线 enable → community-plugins.json 含 qa-fixture + needsReload=true（req=1a271af6-65fe-4dfc-b8be-b8fbbbcade35），重复 already=true，disable 移除；未知插件 404/40403、核心插件 400/40091、非法 id 400；settings merge/备份/needsReload 正确（req=44b805e7-7d0e-4c1e-acd4-11686ce4694f）；非白名单 .obsidian 文件 → 403/40302，patch config → 400/40091 |
| O11-E | AC-O11E | PASS | PASS: backup.list 返回 20 个备份（最新 20261227T142404552Z-08f5，req=a10e7e08-6236-4f42-aa5e-1779389f4792）；restore 后 data.json 恢复为 {a:1,b:2} 且 byte-identical to backup file（needsReload=true）；未知 backupId → 404/40400、未知 target → 404/40403 |
| O12-R | AC-O12R | PASS | PASS: GET /commands/ → 200，209 个命令（id+name 唯一；前 2: dataview:dataview-drop-cache, dataview:dataview-force-refresh-views；req=3739423d-4a62-4adf-8a4f-e230debdfee3） |
| O12-X | AC-O12X | PASS | PASS: 主实例默认空 commandAllowlist：editor:toggle-bold 与 command-palette:open → 403/40304（req=e591a443-0fb0-4d81-812a-a4e66e8d2b48/8c0a0d72-67d7-4598-aa29-965e8bd6a7b0）；policy 变体（8082）白名单内：editor:toggle-bold → 204 头=false（req=d89ac76a-a92c-432c-b750-a1fb6a19828e）+ MCP awaitingUserInteraction=false（req=03074e86-9717-4f8c-89c7-32fe4371d833）；MCP command_execute(command-palette:open) → awaitingUserInteraction=true（req=395f5a11-a2c6-4620-b8f0-0cd890714d0c）；app:open-settings → 403/40304；ro 变体（8081）POST /commands/editor:toggle-bold/ → 403/40301（req=c1828d6d-a35b-430e-ab80-b328ed59c5e4） |
| O13-R | AC-O13R | PASS | PASS: GET /extensions → qa-test-ext（routes=/qa-test-ext/echo，mcpTools=ext_qa_echo,ext_qa_mutate，req=4f668380-d694-4ef3-8882-ee576f47440b）；已鉴权 GET / apiExtensions 含 qa-test-ext；GET /plugins → qa-test-ext enabled=true hasApi=true（req=90e18cab-06b7-4d91-bac2-07bc6d2f4173） |
| O13-Q | AC-O13Q | PASS | PASS: MCP tools/list → 81 个（79 内置 + 2 扩展 ext_qa_echo/ext_qa_mutate）；extension.list 含 qa-test-ext（req=6f075682-f35b-48f2-ae09-ff3f0a81f161）；MCP capabilities_list.extensions 含 qa-test-ext（req=c6c38c78-a6fb-4f69-92fd-ba56096f9418） |
| O13-X | AC-O13X | PASS | PASS: 扩展路由 GET /qa-test-ext/echo?msg=hello-env → 200 echo=hello-env（req=e92ba95e-6f19-4f30-b8ff-14a9dbca42d6）；MCP ext_qa_echo → echo=hello-mcp、ext_qa_mutate → accepted（非只读实例）；Dataview query → 200 rowCount=4（req=e89d6c3c-24ef-4cec-a6c8-1649ff396bbd）；未注册路径 404/40400、API 表面无 eval/exec/proxy |
| O13-E | AC-O13E | PASS | PASS: GET /capabilities 返回 apiVersion=1、plugin=local-rest-api、79 coreOps（op/cells/mutating/rest 字段齐全）、adapters[dataview] 含名称/来源插件/2 操作（available=false reason=bridge_offline）、extensions=0（无）（req=7f12fb40-7d05-43d5-a787-e5ecd129202a）；MCP capabilities_list 一致 |
| O14-R | AC-O14R | PASS | PASS: GET /server/settings 仅白名单 11 键（无 allowedHosts/wsOrigins/proxyAllowPrivate，req=8eea8f15-1e92-4111-bbd7-b09839c316dc）；/server/plugins 含 local-rest-api enabledVaults=[ignis-qa-vault] loaded=true |
| O14-W | AC-O14W | PASS | PASS: tabTitle→note、writeCoalesceMs→7 读回生效并已还原（req=ad80d1e9-1b43-4c5b-8c92-e0037fbfdb81）；headless-sync 按 vault 启用/停用后 /server/plugins enabledVaults 反映变化（req=06b1048c-c186-4722-9086-ac6d9722d6be）；未知插件 → 404/40403 |
| O14-E | AC-O14E | PASS | PASS: 6 类非法值（enum/负值/越界/空白列表/未知键）→ 400/40091 且 details.field 正确；GET 回读设置未变化 |
| O14-X | AC-O14X | PASS | PASS: 真实 Ignis 插件表面 /api/exec→404/40400、/api/exec→404/40400、/api/proxy→404/40400、/exec→404/40400、/proxy→404/40400（req=6964ff90-0e03-40b8-814c-e3d1f3a68579）；无 exec/proxy 代理入口 |
| O15-R | AC-O15R | PASS | PASS: 删除 QA-Acceptance/Trash/t1.md 后 GET /trash 返回 {trashPath:.trash/QA-Acceptance/Trash/t1.md, originalPath:QA-Acceptance/Trash/t1.md, type:file, size:22, mtime}（req=87a7c18a-b955-4baf-963e-eff619b86c16），按 trashPath 升序；MCP trash_list 一致 |
| O15-Q | AC-O15Q | PASS | PASS: GET /trash/find?path=QA-Acceptance/Trash/t1.md 命中 1 条（req=762e511e-e7e5-427a-b8bc-bfbf9412a4df）；不存在原路径 → 空集 |
| O15-D | AC-O15D | PASS | PASS: trash.restore 恢复到原路径且内容一致（req=f9dab399-5326-433c-8c53-ceb69ff54215）；目标存在未 overwrite → 409/40920、overwrite=true → 200 且 displacedTo；trash.purge 缺 confirm → 400/40092、错 → 400/40093、正确（trashPath）→ purged 1 条（req=6f14a1fa-636a-4180-9d61-a18b5feab011）；all=true 需 confirm=vault id，重复清空幂等 |
| O15-E | AC-O15E | PASS | PASS: GET /trash/export → JSON（format=json, vault=ignis-qa-vault, total=16, 含 t1，Content-Disposition trash-*.json，req=3c1f1e5a-c7c5-478f-812b-d1583e7bab54）；MCP trash_export 一致 |
| O16-R | AC-O16R | PASS | PASS: GET /ui/active → {path:"README.md"}（req=f3f99db2-8d13-41e7-8486-96dcb5e0d4f1）；GET /vault/README.md Accept: text/html → 200 text/html 且含渲染标签（<h1 data-heading="Ignis QA vault (`ignis-qa-vault`)" dir="au…，req=366c0c3f-e9a3-4267-8e67-ef172bb29d97） |
| O16-X | AC-O16X | PASS | PASS: POST /open/README.md → 204（req=b721bb86-ab50-434d-9f8e-4c2349b880cc）；随后 GET /ui/active → {path:"README.md"} 活动文件变为目标路径 |
