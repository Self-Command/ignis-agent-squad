# Ignis Agent Squad v1 架构方案

Status: Draft · 待 Operator 拍板（DEV-149）
Owner: @void · Date: 2026-12-27
需求规格：`docs/product/0001-ignis-agent-squad.md`（PR #1，§6–§9、§13）
上游固定 ref：R1 `Sxin0v0/obsidian-ignis-rest-api` @ `a0e793f`（v1.0.0，MIT）· R2 `Nystik-gh/ignis` @ `10ad585`（AGPL-3.0，只消费接口、不复制代码）· R3 `multica-ai/multica` @ `568ef1a`（源码与文档核实；本机 CLI 0.14.1 / `49e38a0be` 实测命令面）

---

## 1. 摘要

- **一个 fork、一个入口、一张注册表。** 在 `plugins/obsidian-ignis-rest-api/` fork R1（保留上游 LICENSE 与署名；零新增运行时依赖，保持可 bind-mount）。所有 v1 能力登记进同一个 **Operation Catalog**（对象 × 操作族 → 一个 op id）；REST 与 MCP 是同一张表上的两个薄适配层。每格只有一个实现，不存在「REST 一套、MCP 另一套」。
- **安全门在管道里，不在每个 handler 里。** 顺序固定：鉴权 → vault 解析 → 只读门 → 路径门 → 确认门 → 审计 → handler。新 op 登记即自动受 G4 约束，不靠开发者记得调用。
- **浏览器侧能力复用 R1 已有的 WebSocket 桥。** E3 `ExtensionBridge`（`extensions.js` + `getPublicApi`）原样保留；E2 适配器协议新建在 companion 内，把 Dataview / Bases / 插件检测等 Obsidian 运行时能力映射成与核心同形的 op，并进入能力自述（O13-E）。
- **O14 管理面用「回环白名单适配器」移植，不复制 AGPL 代码、不暴露 `/api/exec` 与 `/api/proxy`。** 插件以 `127.0.0.1:${ctx.config.port}` 调用 Ignis 自身的管理接口，固定到少数几个白名单路径，全部经过插件鉴权、只读门与审计。
- **Q5 已核实。** Multica 的 agent `custom_env` 在运行时注入 AI 工具进程环境；MCP 配置的 header 写 `Authorization: Bearer ${IGNIS_API_KEY}` 即可解析（Claude Code 原生展开 `${NAME}`；Codex 由 daemon 翻译为 `bearer_token_env_var`）。共享配置放 **workspace MCP library**，密钥放每个 agent 的 `custom_env`，两者都不入库、不写入 skill。
- **需 Operator 拍板 8 项单向门决策**（§9），其余按 PRD 默认假设推进。

---

## 2. 上下文与约束

### 2.1 要解决的问题

PRD 把需求定义为一张「16 对象 × 7 操作族」的完整覆盖矩阵（72 个 v1 格）加 8 个扩展入口（E1–E8）与 7 条通用性约束（G1–G7）。R1 v1.0.0 已经提供文件/笔记级 REST、MCP（18 工具）、结构化 Markdown patch、多 vault 路由和浏览器桥，但代码形态是：

- `server-plugin/lib/routes.js`：手写路由 + 内联 handler，直接调 `service.*`；
- `server-plugin/lib/mcp.js`：另一份手写的 `TOOLS` 数组 + `callTool` switch；
- 两份清单各写一遍，且都没有统一的安全门或审计。

如果沿用这个形态去补 ~50 个新格，每条能力要在两个传输层各写一次，schema、错误码、安全门会立刻分叉——AC-G6（逐格可验证）和 AC-G4（统一安全模型）将无法守住。**本方案的主要结构贡献，就是把「补功能」变成「向一张表登记」，让两个传输层与安全门从结构上不可能分叉。**

### 2.2 硬约束

| # | 约束 | 来源 | 架构含义 |
|---|---|---|---|
| C1 | 不 fork、不改 Ignis 上游；不复制 AGPL 源码 | PRD §5、§12 | 只经 Ignis 运行时接口（`ctx`、WS、回环 HTTP）消费能力；O14 用 HTTP 适配器，不 `require` Ignis 内部模块 |
| C2 | 插件仍是标准 Ignis server plugin（E7） | PRD §9 E7 | `index.js` 导出 `id/name/register(ctx)`；挂载 `/api/ext/local-rest-api`；按 vault 启停由 Ignis 管 |
| C3 | 上游 `tests/` 8 个文件 100% 通过 | PRD AC-G5 | 上游文件只在 FORK.md 列出的接缝处改动；新增逻辑放新文件；lib 层函数签名/行为保持兼容 |
| C4 | 零新增**运行时**依赖，可 bind-mount 到 Ignis 镜像 | R1 README、package.json | 服务端只允许多一个轻量构建脚本或继续无构建；不引入 npm 运行时包 |
| C5 | 单入口：所有对象操作经插件 REST/MCP | PRD G1、G-A | skill / 文档只指插件地址；直连 Ignis `/api/*` 的调用在验收日志中须为 0 |
| C6 | 单一小队、单用户、无多租户/RBAC/前端 UI | PRD §3、§5 | 一个 Bearer key 即身份；审计记 `auth: bearer`；不做用户模型 |
| C7 | 不可逆操作默认禁用或必须显式确认 | PRD G-B、AC-G4 | 确认门是统一机制，不是逐接口约定 |
| C8 | 密钥不入库、不入 skill、不入日志、不入 issue | PRD G-C | 只用 Multica 的 secret 通道；CI secret scan 0 命中 |

### 2.3 设计原则（只列影响本方案的）

1. **先复用，再移植，最后新建**：R1 已有的路由、patch 引擎、MCP 端点、ExtensionBridge 不改写；R2 语义以最小新模块移植；新格用统一登记形态。
2. **深模块**：对外是「一个 op id + 一个 schema」，内部才关心是文件系统、浏览器桥还是 Ignis 管理接口。
3. **偏离上游必须显式且可测**：每条与上游 5.1.x 行为不同的地方都记录在 FORK.md 并由新增测试钉住（例如不可逆操作的确认门）。
4. **能用真值的地方不用推断**：Q5 的每条机制都附命令输出或源码位置（§10）；无法在本任务端到端验证的点标 `inferred` 并指定验收格（AC-E5）。

---

## 3. 架构总览

### 3.1 系统图

```text
 ┌────────────────────────────── Multica workspace ───────────────────────────────┐
 │  agent runtime（Claude Code / Codex …）                                          │
 │    process env  ◄── custom_env：IGNIS_API_KEY（每 agent，密文落库可选）           │
 │    MCP client   ──► workspace MCP library 条目 ignis                            │
 │                      url     https://<ignis>/api/ext/local-rest-api/mcp/       │
 │                      headers Authorization: Bearer ${IGNIS_API_KEY}             │
 │                      headers X-Ignis-Vault: <vault-id>（多 vault 时；可选）        │
 │  skills（E1）/ autopilot（E6）只编排对上述 MCP 工具的调用                          │
 └──────────────────────────────────────┬─────────────────────────────────────────┘
                                        │ HTTPS（Bearer），或 REST 直调
 ┌──────────────────────────────────────▼─────────────── Ignis server ────────────┐
 │  Express  /api/ext/local-rest-api/*                                             │
 │  ┌────────────────────────── server plugin (本 fork) ───────────────────────┐   │
 │  │ http adapter (routes)        mcp adapter (mcp.js)                        │   │
 │  │        └──────────────┬──────────────┘                                   │   │
 │  │              Operation Catalog  ◄── core ops / adapter ops / extension   │   │
 │  │                       │                                                  │   │
 │  │   Guard pipeline: auth → vault → readOnly → path → confirm → audit       │   │
 │  │                       │                                                  │   │
 │  │   handlers: vault.js / markdown.js / search.js / trash.js / admin.js /   │   │
 │  │             adapters/*（server 或桥）                                    │   │
 │  └───────┬──────────────────────────┬──────────────────────┬────────────────┘   │
 │          │ fs（vaults/**）           │ loopback HTTP         │ WS channel         │
 │          ▼                          ▼ 127.0.0.1:$PORT      ▼ ignis-local-rest-api│
 │   vault 文件系统           Ignis /api/settings、/api/plugins、  ┌─────────────┐ │
 │                            /api/vault/*、/api/fs/download-zip  │ browser      │ │
 │                            （固定白名单；无 /api/exec、/api/proxy）│ companion    │ │
 │                                                                │ (virtual     │ │
 │                                                                │  plugin)     │ │
 │                                                                │  ├ core RPC  │ │
 │                                                                │  ├ adapters  │ │
 │                                                                │  │ (Dataview,│ │
 │                                                                │  │  Bases…)  │ │
 │                                                                │  └ getPublicApi│ │
 │                                                                └──────┬──────┘ │
 │                                                                       ▼         │
 │                                                              Obsidian app API   │
 └─────────────────────────────────────────────────────────────────────────────────┘
```

### 3.2 fork 内模块划分

```text
plugins/obsidian-ignis-rest-api/                  ← 上游仓库内容的完整快照 + 本地新增
├── LICENSE · AUTHORS.md · NOTICE.md · UPSTREAM_LICENSE.md · THIRD_PARTY_NOTICES.md   （上游，不改）
├── README*.md · COMPATIBILITY.md · package.json · scripts/ · tests/                   （上游 8 测试文件不改）
├── FORK.md                                       ← 新增：上游 pin、本地改动清单、同步步骤
├── server-plugin/                                ← 安装到 Ignis 的 plugins/local-rest-api/
│   ├── index.js                                  ← 上游入口；仅增加新模块装配（接缝）
│   ├── lib/
│   │   ├── config.js        上游 + 新配置键（只读/路径/确认/审计/管理面/公共路由开关）
│   │   ├── errors.js        上游错误码 + 新错误码区块
│   │   ├── vault.js · markdown*.js · search.js · mime.js · yaml.js     上游，基本不动
│   │   ├── service.js       上游 VaultService（新能力优先放新模块，少改它）
│   │   ├── routes.js        上游 REST 路由；新 op 由 catalog 的 http 绑定接入（接缝）
│   │   ├── mcp.js           上游 MCP 端点；tools/list、tools/call 合并 catalog（接缝）
│   │   ├── extensions.js    上游 ExtensionBridge（E3，不改）
│   │   ├── browser-rpc.js   上游 BrowserRpc（不改）
│   │   ├── operations/
│   │   │   ├── catalog.js   OperationCatalog：登记、查找、派生 MCP 工具与 REST 元数据
│   │   │   ├── core.js      O1–O4、O12、O15、O16 等文件/笔记/回收站/UI 原语
│   │   │   ├── semantic.js  O5–O9 属性/标签/链接图/Canvas/Base 服务端部分
│   │   │   ├── plugins.js   O11 插件对象与 .obsidian 白名单读写
│   │   │   └── server.js    O14 Ignis 管理面 op
│   │   ├── policy/
│   │   │   ├── guards.js    门管道实现与 op 声明到门的映射
│   │   │   ├── paths.js     路径门：受保护路径、.obsidian 白名单、.trash 保留区
│   │   │   └── confirm.js   确认门：不可逆操作确认语义
│   │   ├── audit.js         追加式 JSONL 审计（写前 intent、写后 result、轮转、导出）
│   │   ├── trash.js         O15 .trash 列表/查找/恢复/清空/导出
│   │   ├── links.js         O7 图遍历 + 离线链接重写（O2-M/O3-M/O7-M 共用）
│   │   ├── canvas.js        O8 JSON Canvas 结构校验
│   │   ├── admin.js         O14 回环白名单适配器（唯一出站调用点）
│   │   ├── adapters/
│   │   │   ├── registry.js  适配器描述符登记 + 可用性 + 能力自述
│   │   │   └── dataview.js  Dataview 适配器（v1 内置；执行经桥）
│   │   └── capabilities.js  GET /capabilities 聚合（core ops + adapters + extensions）
│   ├── docs/openapi.yaml    上游文档；契约测试保证与 catalog 不矛盾
│   └── obsidian/
│       ├── manifest.json
│       ├── src/companion.js ← 新增：可读源码（单文件 class，无模块依赖）
│       └── dist/obsidian-local-rest-api.js  ← 由 src 复制生成、入库（兼容上游加载方式）
└── （无新增运行时依赖；devDependency 也不必需，见 D1）
```

**接缝规则（决定上游同步成本）**：上游文件只允许在 4 个接缝处被改——`index.js`（装配）、`routes.js`（把未命中上游路由的请求交给 catalog）、`mcp.js`（`tools/list` 与 `tools/call` 合并 catalog）、`config.js`（追加配置键）。其余改动一律放新文件。FORK.md 维护「上游版本 → 本地接缝 diff」核对表。

### 3.3 一次写请求的路径（以 `folder.delete` 为例，HTTP 或 MCP 均同）

```text
请求（REST DELETE /folders/Projects/2026?recursive=true  |  MCP folders_delete {path, recursive}）
  │
  ├─ 1. 传输层：Bearer 鉴权（上游 middleware，40101）／MCP 协议校验
  ├─ 2. op 解析：catalog.get('folder.delete') → {mutating, destructive, pathScopes, handler}
  ├─ 3. 门管道 policy.run(op, ctx, args)
  │      ├─ vault：X-Ignis-Vault / ?vault= / MCP vault 参数 / defaultVault / 单 vault（须已启用）
  │      ├─ readOnly：op.mutating && config.readOnly → 403（read_only）
  │      ├─ path：normalize + 受保护区判定（.obsidian 白名单、.trash 保留、.git、allow/deny 列表）
  │      ├─ confirm：op.destructive（或参数 permanent=true / purge）→ 校验 confirm 与目标标识完全相等
  │      └─ audit.intent：写前落一行 {requestId, op, cell, vault, target, confirm, outcome:"attempt"}
  ├─ 4. handler → 文件系统 / 桥 RPC / 管理面回环
  ├─ 5. audit.result：追加 {requestId, outcome:"ok"|"error", errorCode, durationMs}
  └─ 6. 响应：同一份错误对象映射为 REST `{message, errorCode, details?}` 或 MCP `isError:true` 结构化文本
```

---

## 4. 关键设计决策

每项按「问题 → 选项与权衡 → 推荐 → 后果」给出。

### D1 插件 fork 结构与上游同步策略（PRD Q4）

**问题**：二开代码放哪、如何保留上游归属、如何同步上游升级。

| 选项 | 权衡 |
|---|---|
| A. 本仓库 `plugins/obsidian-ignis-rest-api/` 内 fork（快照 pin `v1.0.0@a0e793f`） | 单仓、单 CI、架构/契约/skill/文档与插件同 PR 演进；上游升级手动合并。仓库略大 |
| B. 独立仓库 fork | 上游同步直观；但要两套 CI/PR/权限，source map（AC-G3）与契约跨仓漂移，@filter 验收要跨仓取样 |
| C. 作为 Ignis 插件依赖（npm）安装 | 不成立：Ignis 从 `plugins/<name>/index.js` 直接 `require`，无安装步骤；且用户镜像只 bind-mount 目录 |

**推荐：A。** 具体约定：

- 目录 = 上游仓库完整快照（保留 `LICENSE`、`AUTHORS.md`、`NOTICE.md`、`UPSTREAM_LICENSE.md`、`THIRD_PARTY_NOTICES.md`、`MARKDOWN_PATCH_LICENSE.md`、`COMPATIBILITY.md` 原文）；安装方式沿用上游 `install.sh` / bind-mount，把 `server-plugin/` 映射为 Ignis 的 `apps/ignis-server/server/plugins/local-rest-api`。Ignis 以 `plugin.id`（`local-rest-api`）挂载 `/api/ext/local-rest-api`，与目录名无关（R2 `plugin-system/manager.js:19`、`discovery.js`）。
- `FORK.md` 记录：上游 URL、pin 的 tag/commit（`v1.0.0@a0e793f`）、本地改动清单（按文件列）、同步步骤（拉上游 tag → 按清单重放/合并 → 跑上游 8 测试 + 本 fork 新测试 → 更新 pin）。
- **同步策略**：手动、按需；不做自动同步。触发条件：上游发布安全修复或 C3/C4 依赖的行为变更。v1 期间不追上游 main。
- companion 的 `dist/` 是上游唯一无源码的构建物（R1 `.gitignore` 注释明确「no separate build tool」）。本 fork 把源改为 `obsidian/src/companion.js`（单文件、可读格式），用零依赖脚本复制生成 `dist/obsidian-local-rest-api.js` 并入库；CI 检查 `dist == src` 拷贝结果。上游若改动 dist，合并时人工对比 `src`。
- **后果**：+ 单 PR 可同时改插件、契约、测试、skill；+ AC-G5/G3 可在同一 CI 验证。− 上游同步是人工成本，用「只改 4 个接缝 + FORK.md」压到最小。

### D2 统一入口：Operation Catalog + 双传输薄适配

**问题**：REST 与 MCP 如何组织才能覆盖 16×7 矩阵、且不产生两套行为。

| 选项 | 权衡 |
|---|---|
| A. 沿用 R1 形态：`routes.js` 与 `mcp.js` 各加一份（上游风格） | 起步最快；每格写两遍，schema/错误码/安全门必然分叉；AC-G4/G6 靠人肉审查 |
| B. **Operation Catalog 单源**：每个原语登记一次（op id、矩阵格、schema、门声明、双传输绑定、handler）；REST 与 MCP 是薄适配 | 多一层间接（~150 行注册表 + 适配代码）；换来单点新增、门/审计/能力自述自动一致、OpenAPI 可派生 |
| C. 只做 MCP，REST 冻结为上游兼容层 | 新格少写一半；但 PRD §8 里以 REST 为验收介质的要求（如大文件二进制走 REST、REST 验收记录）和已有 REST 使用者会被割裂，AC-G1「单一入口」语义变弱 |

**推荐：B。** 关键约定（形状，非字段级契约）：

- **op id**：`<object>.<verb>` 小写（如 `folder.delete`、`note.patch`、`vault.delete`、`plugin.settings.set`、`dataview.query`、`capability.list`）。
- **矩阵追踪**：每个 op 带 `cell` 字段（如 `O2-D`），直接对应 PRD §8.2 的 AC 编号；v2 格不登记 op。DEV-153 用 `cell ⇄ op ⇄ 测试` 三向核对做 AC-G6。
- **MCP 绑定**：上游 18 个工具名原样保留（`vault_list` … `open_file`，AC-G5）；新工具名 `<object>_<verb>` 蛇形（`folder_create`、`tag_add`、`trash_restore`、`base_query`、`plugin_list`…）；适配器 op 同规则。`tools/list` = 核心 op + 已可用适配器 op + ExtensionBridge 工具（同名去重，核心优先——与上游 `mcp.js:33` 一致）。
- **REST 绑定**：上游路径/语义原样保留（`/vault/*`、`/active/*`、`/tags/`、`/commands/`、`/search/*`、`/open/*`、`/vaults`、`/mcp`、`/openapi.yaml`）。新对象端点用**同一 base 下的对象复数名词**：`/folders`、`/properties`、`/tags`（在既有 `/tags/` 上追加写）、`/graph`、`/canvas`、`/bases`、`/dataview`、`/plugins`、`/trash`、`/server`、`/extensions`、`/adapters`、`/capabilities`、`/audit`。动词用 HTTP 语义（GET 读、POST 创建/动作、PUT 设置、PATCH 局部改、DELETE 删）。精确路径、参数名、错误码分配由 DEV-151 定。
- **只读/破坏性声明驱动两处**：`mutating` 决定只读门与 MCP `annotations.readOnlyHint`；`destructive`（或参数触发，如 `permanent=true`）决定确认门与 `destructiveHint`。注解从声明派生，不手写。
- **OpenAPI**：`/openapi.yaml` 保持上游文件；新增路径通过 catalog 元数据生成补丁并在契约测试中校验与 `docs/api/plugin-api-contract.md`（DEV-151）一致。生成器不属于 v1 必做项，但**契约文档与 op 表必须由同一测试断言对齐**。
- **后果**：+ 新增一格 = 一个 op 登记 + 测试；门、审计、能力自述、错误映射零重复。+ 传输层可独立测。− 上游 `routes.js`/`mcp.js` 需薄改两处（接缝）；catalog 成为新的核心，代码评审重点从「接口」转到「登记表与门」。

### D3 安全模型与横切门（G4）

**问题**：只读、路径、确认、审计、密钥隔离必须横切所有写操作。

**推荐：单一门管道** `policy/guards.js`，由传输层在调用 handler 前统一执行，**handler 无法绕过**。顺序与规则：

1. **鉴权（沿用上游语义）**：除 `GET /`、`GET /openapi.yaml` 外全部要求 `Authorization: Bearer <apiKey>`（上游 `routes.js:64` 为字符串相等比较；本 fork 改为 `crypto.timingSafeEqual`，行为等价）；root 未鉴权不泄露 vault/扩展摘要（上游已有测试 `status-privacy.test.js`）。`config.apiKey` 优先取 `IGNIS_LOCAL_REST_API_KEY`，其次 `ctx.dataDir/config.json`（0600）。
2. **Vault 解析（沿用上游 `resolveVaultId`）**：`X-Ignis-Vault` / `?vault=` / MCP `vault` 参数 / `defaultVault` / 唯一已启用 vault；未启用 → 404；多 vault 未指定 → 400。唯一可信来源是 `ctx.getEnabledVaults()`。
3. **只读门**：`config.readOnly === true` 时，所有 `mutating` op 在 handler 之前返回 403（专用错误码）；读/列举/搜索/导出/校验不受影响。默认 `false`（否则首次上手无法写入，S3 不成立）。
4. **路径门**（`policy/paths.js`）：在 `normalizeRelativePath`（上游 `vault.js:6-14`：拒绝 `..`、绝对路径、NUL）之上加保护区：
   - **永久拒绝**：`.git/**`；`.trash/**` 的普通写/删（只允许 O15 的恢复/清空内部路径）；符号链接目标越界（写入前 realpath 校验父目录）。
   - **受保护配置区**：`.obsidian/**` 只允许白名单——`community-plugins.json`、`core-plugins.json`、`appearance.json`、`types.json`、`plugins/<id>/data.json`（PRD Q10）；其余 403。
   - **可配置**：`pathPolicy.allow`（非空时作为白名单）与 `pathPolicy.deny`（追加禁止 glob）；判定顺序：结构合法 → 永久拒绝 → `.obsidian` 白名单 → allow 列表 → deny 列表。
   - **边界**：路径门只看「目标路径」与「源/目的路径」；对不涉及路径的 op（如 `vault.delete`、`server.settings.update`）按 `op.pathScopes` 跳过。
5. **确认门**（`policy/confirm.js`）：**不可逆操作**必须携带 `confirm`，其值必须与目标标识**完全相等**（逐字节，大小写敏感）：`vault.delete` → vault 名；`trash.purge` → 被清空范围的标识（契约定，如 vault 名或 `.trash`）；`file.delete(permanent=true)` / `folder.delete(permanent=true)` → 规范化后的相对路径。缺参或不等 → 400；功能被配置关闭（`allowVaultDelete=false`）→ 403。**相对上游的刻意偏离**：上游 REST `DELETE ?permanent=true` 无需确认；上游 8 个测试未覆盖该路径（已核实 `tests/` 仅测 lib 与 MCP mock），故 AC-G5 不受影响；偏离记入 FORK.md。`config.confirmDestructive`（默认 `true`）可关，仅用于测试/兼容诊断。
6. **审计**（`audit.js`）：追加式 JSONL，落 `ctx.dataDir/audit.jsonl`（随 Ignis data 卷持久化，不进 vault）。每条字段固定：`ts, requestId, phase("intent"|"result"), op, cell, vault, target, confirmUsed(bool), outcome("attempt"|"ok"|"error"), errorCode, durationMs, transport("rest"|"mcp")`。**永不记录**：文件内容、请求体、header 原值、API key。写前 `intent` 落盘失败则拒绝该写操作（fail-closed，`audit.failClosed=true` 默认）；读操作默认不记（`audit.reads=false`）。轮转：单文件 10 MiB × 10 份（可配）。导出 `GET /audit`（过滤 op/vault/时间，返回 JSONL/JSON），受同一鉴权。
7. **公共扩展路由**：上游对 `authenticated=false` 的扩展路由在鉴权门之前分发（`routes.js:63`）。默认 `config.allowPublicRoutes=false`：`getPublicApi().addPublicRoute()` 注册的公共路由返回 403，需显式开启；`addRoute`（需鉴权）不受影响。**偏离上游，记入 FORK.md**；这是 G4「所有写经受鉴权」与上游兼容之间唯一实质冲突。
8. **密钥隔离**：API key 只进内存；日志/审计/错误信息脱敏；`config.json` 保持 0600；`.env.example` 仅占位符；CI secret scan（DEV-155）0 命中。

**后果**：+ 新 op 零额外安全代码；拒绝用例（只读、路径、确认）集中测试一次即可覆盖全部 op（AC-G4）。− 所有写路径多两次文件 IO（intent/result 审计）；经评估单小队负载可忽略。

### D4 适配器协议（E2）与 ExtensionBridge（E3）

**问题**：如何让「新的插件能力」进入统一原语而不改核心；如何复用上游 `extensions.js` / `getPublicApi`。

**复用 E3（不改上游）**：R1 的链路是——companion 在浏览器里把自身挂到 `app.plugins.plugins['obsidian-local-rest-api']`，第三方插件调用 `getPublicApi(manifest)`（manifest 需 `id/name/version`）获得 `apiVersion: 2` 的 API：`addRoute(path)`、`addPublicRoute(path)`、`addMcpTool(name, description, zodSchema, cb, annotations)`、`unregister()`。注册经 WS 通道 `ignis-local-rest-api` 上报；服务端 `ExtensionBridge` 保存并按 vault 匹配，REST 命中后经 RPC 回调浏览器执行，MCP 工具并入 `tools/list`，`tools/call` 按名路由（上游 `extensions.js:6-21`、`mcp.js:33,54`）。**本方案保留此链路与消息格式不变**；只增加两点：公共路由默认拒绝（D3-7）；扩展工具经同一审计记录调用（仅记录扩展 id 与工具名，不记录参数）。

**新建 E2 适配器协议**（与 E3 的分工）：

| | E3 ExtensionBridge | E2 Adapter |
|---|---|---|
| 谁接入 | 任意第三方 Obsidian 插件 | 本 fork 为已知插件写的映射模块（v1 内置 Dataview） |
| 暴露形态 | 插件自己的路由/工具名，原样透传 | 第一类 op：统一 `object.verb`、统一 schema、进 catalog |
| 能力自述 | 仅摘要（路由/工具名） | 完整描述符：名称、来源插件、支持的操作、可用性（AC-O13E） |
| 安全门/审计 | 鉴权 + 审计调用 | 与其他核心 op 同管道 |
| 用途 | 未知插件扩展 | 把 Dataview/Bases/插件检测等 Obsidian 运行时能力变成「技能可见的标准原语」 |

**协议形状**：

```text
AdapterDescriptor = {
  id, name, sourcePlugin,          // e.g. "dataview", "Dataview", "dataview"
  requiresBridge: true,            // 执行在浏览器端
  operations: [{
    op: "dataview.query", tool: "dataview_query", cell: "O10-Q",
    mutating: false, destructive: false,
    input: <JSON Schema>, output: <shape>, 
    availability: (bridgeState) => ok | "PLUGIN_NOT_ENABLED" | "BRIDGE_OFFLINE"
  }]
}
```

- **服务端** `adapters/registry.js` 登记描述符，启动时把 op 注入 catalog 的 `adapter` 段；`capabilities` 聚合输出。
- **浏览器端** companion 的 AdapterHost 登记实现 `{ adapterId: { opId: async (args, app) => result } }`，通过同一条 WS 通道上报 `adapter-register`（按 vault）；服务端调用走 `rpc.call(vaultId, 'adapter.invoke', {adapterId, op, args})`（复用 `browser-rpc.js`）。离线或插件未启用时按 `availability` 返回明确错误码（AC-O10R 要求 `PLUGIN_NOT_ENABLED` 类错误）。
- **v1 内置 Dataview 适配器**：`adapters/dataview.js`（服务端描述符）+ companion 内实现（检测 `app.plugins.plugins.dataview.api`，执行 `api.query(dql)`，格式化 table/list/json）。**新增适配器 = 加一个描述符 + 一个 companion 注册调用**，不碰路由、不碰 MCP switch、不碰门管道（AC-E2）。
- 适配器写能力默认不提供；若未来提供，必须声明 `mutating: true` 并自动走只读门/审计。

**后果**：+ E3 零改动兼容；+ E2 与核心同形，skill 不需要知道背后是 Dataview 还是文件；− companion 需新增适配器宿主与 WS 消息类型（一次性）。

### D5 Ignis server-plugin 契约（E7）与管理面移植（O14）边界

**E7 契约（已核实 R2 @ 10ad585）**：

- 插件发现：`apps/ignis-server/server/plugins/<dir>/index.js` 导出 `id/name/register(ctx)`（`discovery.js`）；`ctx` 含 `config`、`wss`、`watcher`、`router`、`log`、`dataDir`、`getEnabledVaults()`（`manager.js:106-115`）。
- 挂载：`/api/ext/:pluginId`（`manager.js:19`）；启用/停用按 vault 存 `data/plugin-config.json`（`config-store.js`）；无已启用 vault 时插件不加载（`manager.js:33-36`）。
- virtual plugin（浏览器 companion）：随插件启用经 WS 广播给 vault 内的 Ignis tab（`manager.js:180-195`），Ignis 从 `obsidian/dist/` 提供脚本，不写 `.obsidian/plugins/`。
- 启停接口：`POST /api/plugins/:pluginId/enable|disable`，body `{vault}`（`routes/plugins.js`）。
- **结论**：v1 不改任一 Ignis 文件；安装说明沿用上游 bind-mount / `install.sh`，并作为 AC-E7 与 AC-G5 的验证前提。

**O14 边界**：PRD Q1 默认纳入 O14-R（读设置白名单键 + 服务器插件列表）、O14-W（更新允许键 + 按 vault 启停服务器插件）、O14-E（校验）；**排除** `/api/exec`、`/api/proxy`（安全红线）。实现选型：

| 选项 | 权衡 |
|---|---|
| A. 在插件里 `require` Ignis 的 `settings.js` / `plugin-system/manager.js` | 需要相对路径穿透 `ctx`，耦合内部结构；把 AGPL 代码链接进 MIT 插件，许可证风险高；Ignis 升级即断 |
| B. **回环 HTTP 白名单适配器**（`lib/admin.js`）：`127.0.0.1:${ctx.config.port}` 调 Ignis 自己的管理路由 | 只用 Ignis 已存在的 HTTP 接口，零 AGPL 代码复制；与用户/管理面走同一批路由、同一语义；代价是多一次本机 HTTP 往返与白名单维护 |
| C. 不纳入 O14，留 v2 | 与 PRD Q1 默认冲突，且 O1 vault 生命周期/导出同样依赖管理面 |

**推荐：B。** 规则：

- **固定路由表，无通用转发函数**（不存在 `admin.proxy(path)` 之类入口）：`GET/POST /api/settings`、`GET /api/plugins`、`POST /api/plugins/:id/enable|disable`、`GET /api/vault/info`、`POST /api/vault/refresh|create|rename`、`DELETE /api/vault/remove`、`GET /api/fs/download-zip`。每个 op 只映射到表内一条。
- **目标不可由调用方指定**：host 固定 `127.0.0.1`，端口取 `ctx.config.port`；请求 `Host` 头沿用入站请求的 `Host`（若部署启用了 Ignis `ALLOWED_HOSTS` 主机检查，入站请求既已通过，回环请求同样通过；已核实 `host-guard.js` 只校验该头，`config.port = process.env.PORT || 8080`）。
- **先本地校验再转发**：`server.settings.update` 在插件内按自己的白名单与规则校验（`proxyMode`、`tabTitle` 枚举；数值非负；`maxBodyBytes` 上限；`writeCoalesceMs` 上限；列表非空字符串；`ignoreRules` 结构与上限；`trustedVaults` 必须是已知 vault），不合法 → 400 且不发请求（AC-O14E）。
- **读取脱敏**：`/api/settings` 的返回只透出 PRD 白名单键，剔除 `allowedHosts`、`wsOrigins`、`proxyAllowPrivate`（已核实 `settings.js:46` 这三个为 env-only 键，`getAll()` 会带出）。
- **红线**：`lib/admin.js` 与 catalog 中不存在 `/api/exec`、`/api/proxy`、`/api/fs` 写方法、任意路径拼接；AC-O14X 为负向测试（调用 `/api/exec` 等路径在插件表面 404 + 源码评审确认无出站代码）。`/api/exec` 在 Ignis 侧默认关闭（`config.childProcessEnabled` 为假时 403 `EXEC_DISABLED`，`routes/exec.js:29-31`），但这不是我们的防线——我们的防线是它们根本不在白名单里。
- `vault.create/rename/remove/refresh` 走同一适配器，以复用 Ignis 的 watcher 协调与缓存失效（`routes/vault.js`）；`vault.delete` 额外过 `allowVaultDelete=false` + 确认门。`vault.export`/`folder.export` 以流式方式转发 `/api/fs/download-zip`（该路由已核实存在，`routes/fs.js:718`）。
- 若回环不可达（端口/主机异常），返回 `UPSTREAM_UNAVAILABLE` 503 并写审计；不静默降级。

**后果**：+ 不碰 AGPL、不改 Ignis、升级面小；+ O14 与 O1 生命周期共用一条已验证路径。− 依赖 Ignis 管理路由的既有语义（已在 R2 固定 ref 核实），若未来 Ignis 改动这些路由需同步（属已知风险，见 §8）。

### D6 密钥交付（PRD Q5）——已核实机制与推荐链路

**问题**：插件 API key 如何进入小队运行时的 MCP 配置与调用，且不入库、不入 skill。

**已核实的 Multica 机制**（证据见 §10.2）：

1. **Agent 环境变量 `custom_env`**：`multica agent env set <agent-id>`（推荐 `--custom-env-file <0600 JSON>` 或 `--custom-env-stdin`，避免进入 shell history / `ps`）。存储于服务端 `agent.custom_env`；配置 `MULTICA_DATA_KEY_KMS_KEY_ID` 时以 AES-256-GCM 加密（`custom_env_sealed`），**未配置时自托管默认明文**。读取 `multica agent env get` 默认把值打成 `****`（`--show-values` 才明文）；**每次读取/写入都留审计**；仅 agent 的人类 owner 或工作区 owner/admin 可操作，**agent 自身被拒（403）**。`agent list/get` 永不返回 env 值，只给 `has_custom_env` / `custom_env_key_count`。
2. **注入方式**：daemon 在运行任务时把 `custom_env` 注入 AI 工具进程环境（文档：「Inject variables when the AI coding tool starts」；「custom environment variables are sent to the runtime at execution time」）；`MULTICA_*` 与任务临时目录变量不可被覆盖。
3. **MCP 配置的两层**：agent 私有 `mcp_config`（`multica agent update <id> --mcp-config-file`；三态：省略=不变、`null`=清空、对象=替换；读取按密文规则脱敏）与**工作区 MCP 库**（`multica workspace mcp add <name> --server-config-file`，配置只写不回显；再用 `multica agent mcp add <agent-id> <server-id>` 分配给 agent）。claim 时合并，优先级：agent 自己的 `mcp_config` > 工作区库 > runtime 本机配置（同名冲突时前者胜）；合并发生在本机 daemon，配置值不上传。
4. **header 里的环境变量引用（关键）**：MCP 配置的 HTTP 条目形状为 `{"type":"http","url":"…","headers":{…}}`。Claude Code 会在 header 中展开 `${NAME}`；Codex 侧由 Multica daemon 翻译（`server/pkg/agent/codex.go:817-893` + 测试 `codex_mcp_env_headers_test.go`）：
   - `Authorization: Bearer ${NAME}` → `bearer_token_env_var = "NAME"`；
   - 值恰为 `${NAME}` 的 header → `env_http_headers`；
   - **限制**：只有「恰好一个 `${NAME}`」或「`Bearer ${NAME}`」会被解析；`${NAME:-default}` 与夹杂文本保持字面量（Codex 无法表达）。因此**不写默认值**，变量必须存在。

**推荐链路（A）**：

```text
① Ignis 容器 env：IGNIS_LOCAL_REST_API_KEY=<随机长密钥>
     （上游 config.js:8 优先读此 env；不落 dataDir/config.json）
② 每个需要 Ignis 的 Multica agent：custom_env 增加 IGNIS_API_KEY=<同一密钥>
     （Operator 操作：UI「Environment variables」批量编辑，或
       multica agent env get <id> → 保留 **** 占位 → 加上新键 → env set --custom-env-file 0600）
③ Workspace MCP library 新增服务器 ignis（一次配置，所有 agent 共用）。
   注意：`workspace mcp add <server-name> --server-config-file` 的 payload 是**单个 server 条目**
   （即 `mcpServers.<name>` 下的那个对象），不是外层 `{"mcpServers":{…}}` 包装：
     {
       "type": "http",
       "url": "https://<ignis-host>/api/ext/local-rest-api/mcp/",
       "headers": {
         "Authorization": "Bearer ${IGNIS_API_KEY}",
         "X-Ignis-Vault": "<vault-id>"
       }
     }
   （`X-Ignis-Vault` 多 vault 时写死 vault id，非密钥；单 vault 或有 defaultVault 时可省。）
   multica workspace mcp add ignis --server-config-file ./ignis-mcp.json
   multica agent mcp add <agent-id> <server-id>        （对小队每个 agent）
④ 轮换：改 Ignis env 并重启插件/Ignis → 批量更新各 agent 的 IGNIS_API_KEY；
   MCP 配置无需改动。
```

**权衡与未决点**：

- **为什么不用密钥字面量写进 MCP 配置（选项 B）**：可行（`mcp_config` 与 workspace MCP 配置都按 secret 存储/脱敏），但轮换要整份替换配置，且密钥同时存在于两处存储语义中；仅在目标 runtime 不支持 `${VAR}` 展开时作为回退（`inferred`：其他 provider 未逐一核实）。
- **为什么不搞密钥代理（选项 C）**：违反「最少新部件」；单用户自托管下收益不抵运维成本。
- **`custom_env` 是逐 agent 的**：Multica 没有工作区级共享 env 变量；否则用 UI 批量编辑（/API `batch-update-agent-env`）弥补。约定变量名固定为 `IGNIS_API_KEY`（所有 agent 一致，共享 MCP 配置才能复用）。
- **静态加密**：自托管默认明文落库；要满足「密钥不出现在数据库明文」需部署 `MULTICA_DATA_KEY_KMS_KEY_ID`（§9 决策 8）。
- **端到端验证责任**：`${IGNIS_API_KEY}` 在真实 Multica MCP 会话中的展开由 AC-E5（stage 4）验证；本任务是源码 + CLI 文档核实（Claude Code 展开行为据 Multica 源码注释与文档，标 `verified(in source)`，未经真实 MCP 会话实测）。

### D7 skill 扩展约定（E1）

**问题**：skill 如何零代码组合原语（AC-E1、AC-G2）。

- **形态**：Multica workspace skill，`SKILL.md`（必填，≤1 MiB）+ 可选 `references/`、`templates/`。仓库内放 `skills/<name>/SKILL.md` 供评审与版本化，打包为 `.skill`/zip 用 `multica skill import --file` 导入；`multica skill create` 或 UI 亦可。挂载：`multica agent skills add <agent-id> <skill-id>`；单次运行可用 `$` 选择器临时挂载。
- **约定**：
  1. **只允许两种引用**：统一的 MCP 工具名（如 `folder_create`）或插件 REST 路径（如 `POST /folders`）；禁止出现 Ignis 管理面 URL（`/api/fs`、`/api/vault`、`/api/settings`、`/api/plugins`、`/api/exec`）。
  2. **零硬编码**（AC-G2）：不得写死 vault 名、用户名、目录结构、业务路径；所有可变值来自工具参数或 issue 上下文。CI 扫描核心代码与核心 skill 命中数为 0。
  3. **不携带密钥**：skill 文本不出现 token/key；鉴权由 MCP 配置承担。
  4. **可追溯**：步骤里用注释标注所用矩阵格（如 `O2-W folder_create`），便于 AC-G6 与验收映射。
  5. **零代码扩展测试**（AC-E1）：新增一个 skill 仅通过现有工具名完成任务；`git diff` 为空。
- **命名**：`ignis-<domain>`（如 `ignis-operations`、`ignis-vault-init`）；核心 skill 与示例 skill 放同一约定。
- **后果**：+ 业务流程与插件核心解耦，K4 终止条件可测；− skill 作者需查 `GET /capabilities` 或 `tools/list` 选工具（能力自述为此服务）。

### D8 交付切分（PRD §6 薄切片先行）

| 切片 | 内容 | 对应任务 | 出口（可验收） |
|---|---|---|---|
| S0 记录与契约 | 本方案经 Operator 拍板 → RFC + 各单向门 ADR；插件 API 契约（字段级） | DEV-150、DEV-151 | RFC/ADR 编号可追溯；契约覆盖全部 v1 格与错误码 |
| S1 薄切片（原语层 + 扩展闭环） | catalog + 门管道 + 审计 + capabilities 骨架；O1、O2、O3、O4、O15、O16、O12、O13 基线、E3/E4/E7；上游 18 工具与 REST 兼容 | DEV-152（先） | 经 MCP 对真实 vault 完成文件/笔记 CRUD、patch、回收站、桥接命令；上游 8 测试通过；AC-G4 拒绝用例通过 |
| S2 语义对象 | O5 Property、O6 Tag、O7 Graph、O8 Canvas、O9 Base、O10 Dataview + 适配器协议 + Dataview 适配器 | DEV-152（中） | 每格 AC 可测；AC-E2、AC-O13E |
| S3 插件与服务对象 | O11 Obsidian Plugin（设置读写/备份）、O14 Ignis Server（回环白名单）、O13 完备 | DEV-152（后） | AC-O11*、AC-O14*、AC-O14X 负向 |
| S4 验证与交付件 | 验收测试与覆盖报告；skill 包/模板/示例；CI 门禁（上游测试、secret scan、governance）；文档 | DEV-153–156 | AC-O/E/G 全量报告 |

**切线与停止规则**：

- 切片之间**不并行改核心**：S1 的 catalog 与门管道接口先冻结（本文件 §4/§9），S2/S3 只做「登记 + handler + 测试」。
- 时间紧时的唯一合法削减 = 按 PRD §6 的 v2 清单砍整格，**不得**关安全门刷通过率（G-D）；一格的 op 与 AC 证据必须同时存在或同时不在（AC-G6）。
- **K1/K3 触发**：2 周内 R1 基线格在真实 Ignis 不通过 → 停二开路线；发生不可恢复数据丢失 → 立即退回只读。

### D9 接口形状约定（字段级留给 DEV-151）

| 主题 | 约定 |
|---|---|
| 错误载体 | 同一 `ApiError`（`errors.js`）双传输映射：REST `{message, errorCode, details?}`；MCP `tools/call` 返回 `isError: true`，`content[0].text` 为 JSON `{errorCode, message, details?, hint?}`；协议层错误用 JSON-RPC 标准码（`-32600/-32601/-32700/-32603`） |
| 错误码 | 5 位：`HTTP状态码 × 100 + 序号`（上游惯例）。上游已用码不动；新码按域分块（如 403 段：只读/路径/确认/公共路由；404 段：对象不存在/桥离线区分用 503）。确切分配表由 DEV-151 给全 |
| 提示字段 | `hint` 用于可操作错误（如二进制 >1 MiB：「改用 REST PUT/GET」；桥离线：「请打开该 vault 的 Ignis 标签页」） |
| 成功体 | 读返回资源对象；写返回 `{ok:true, …}` 或资源标识（如 `{oldPath,newPath}`）；批量操作用 `results[]` 逐项带 `ok/errorCode` |
| 分页/上限 | 列表类默认上限 + `limit/offset` 或 cursor（契约定）；MCP 二进制 1 MiB 上限沿用上游（`MAX_BINARY`） |
| 幂等与冲突 | 沿用上游参数语义：`allowOverwrite`/`overwrite`、`ifMatch`（patch）；冲突 409；其余 last-write-wins + 审计（PRD Q6） |
| 确认参数 | 不可逆操作用 `confirm`（字符串，必须等于目标标识）；不用布尔 `force` |
| 能力自述 | `GET /capabilities` 与 MCP 工具 `capabilities_list`：`{coreOps, adapters:[{id,name,sourcePlugin,available,operations}], extensions:[{id,name,vaultId,routes,mcpTools}]}`（按当前 vault 过滤） |
| 配置键（`config.json` + `IGNIS_LOCAL_REST_API_*` env 同名映射，上游键保留） | `readOnly`、`pathPolicy{allow,deny}`、`allowVaultDelete`、`confirmDestructive`、`allowPublicRoutes`、`audit{enabled,reads,maxBytes,maxFiles,failClosed}`、`admin{enabled}` |

---

## 5. 通用性约束 G1–G7 的架构落点

| 约束 | 架构落点 | 验证（AC） |
|---|---|---|
| G1 单一入口 | 所有对象操作经 catalog → REST/MCP；O1/O14 管管理面能力由 `admin.js` 收进同一鉴权面；skill/文档只指插件入口 | AC-G1（运行日志直连管理面写调用 = 0；审计可查） |
| G2 不按场景固化 | catalog 只有对象原语；场景只在 skill；核心不含 vault/用户/目录常量 | AC-G2（硬编码扫描 0 命中） |
| G3 研究优先与溯源 | fork 保留上游归属与 ref；`FORK.md` + `docs/research/source-map.md`（DEV-156）与矩阵逐格一致；新格附证据 | AC-G3 |
| G4 统一安全模型 | D3 门管道 + 审计 + 密钥隔离；catalog 声明驱动 | AC-G4（只读/路径/确认拒绝用例 100%；日志无正文/密钥） |
| G5 上游基线不回归 | 上游 `tests/` 原样保留；接缝局限 4 文件；CI 跑 `npm test` | AC-G5（8 文件全过） |
| G6 覆盖不注水 | 每个 op 带 `cell`；DEV-153 做 cell ⇄ op ⇄ 测试三向核对 | AC-G6 |
| G7 扩展入口可用 | E1 skill（D7）、E2 适配器（D4）、E3 ExtensionBridge（D4 保留）、E4 命令（O12）、E5 MCP 接入（D6）、E6 autopilot（平台配置）、E7 插件契约（D5）；E8 负向（无 eval/exec/proxy） | AC-E1–E8 |

---

## 6. 覆盖矩阵 v1 的实现路径与扩展点

图例：`R` 读/列举 · `Q` 查询 · `W` 写/改 · `M` 移/复制 · `D` 删/恢复 · `X` 执行/配置 · `E` 导出/校验；`—` 不适用；`v2` 明确后置（不登记 op）。

| 对象 | v1 格（PRD §8.1） | 主实现路径 / 模块 | 扩展点 |
|---|---|---|---|
| **O1 Vault** | R, W, M, D, X, E | R：`GET /vaults` + `admin /api/vault/info`；W/M/D/X：`admin /api/vault/{create,rename,remove,refresh}`（D 过 `allowVaultDelete=false` + 确认门）；E：`admin /api/fs/download-zip` + `isValidVaultName` 语义 | `lib/admin.js` 白名单表（仅此一处登记管理面路由） |
| **O2 Folder** | R, Q, W, M, D, E | R：`vault.js` 列举 + 树遍历（新 `folder.list/tree/stat`）；Q：搜索加 `pathPrefix` 过滤；W：`mkdir`/`createFolder`；M：在线经桥 `fileManager.renameFile`、离线 `links.js` 重写、目录递归复制；D：非空须 `recursive=true`，默认 `.trash`、`permanent` 走确认门；E：`download-zip` + 路径校验 | `operations/core.js`；`links.js` 供 O3/O7 共用 |
| **O3 Note** | R, Q, W, M, D, E | 全部复用上游 `/vault/*`、patch、document map、search；M 增加离线链接重写；D 的 `permanent` 走确认门；E 复用 YAML 校验 + `ifMatch` | 上游 `service.js`/`markdown.js` 基本不改 |
| **O4 Attachment** | R, Q, W, M, D, E | 复用上游二进制读写（MCP ≤1 MiB + REST 提示 `hint`）、MIME、移动/复制/删除；E：MIME + zip 包含附件 | 同上 |
| **O5 Property** | R, Q, W, D, X, E | R/Q/W/D/E：上游 patch frontmatter 原语 + JsonLogic `frontmatter.*`；X：`.obsidian/types.json` 走受保护路径（白名单内） | 路径门 `.obsidian` 白名单；`semantic.js` |
| **O6 Tag** | R, Q, W, D, E | R：上游 `/tags/` + note 元数据；Q：JsonLogic `tags`；W/D：新 `tag.add/remove` 包装 patch（frontmatter/inline/both，幂等、标签语法校验，移植 C 语义）；E：标签统计导出 | `semantic.js`；复用 `markdown.js` |
| **O7 Link/Graph** | R, Q, W, M, D, E | R/Q/E：上游 links/backlinks/unresolvedLinks + 新 `links.js` 图遍历（neighbors/traverse/path/statistics/tag-traverse，移植 A 语义）；W/M/D：patch 插删链接 + `links.js` 离线重写（与 O2-M/O3-M 共用） | `links.js` 单点；在线一律优先桥的 `fileManager.renameFile` |
| **O8 Canvas** | R, W, M, D, E | 文件级 CRUD 复用 vault 原语；E：新 `canvas.js` 校验 JSON Canvas（nodes/edges/id/引用完整性）；Q（节点/边语义编辑）为 v2 | `canvas.js` 校验器可单独扩展 |
| **O9 Base** | R, Q, W, M, D, E | R/W/E：服务端 `.base` YAML 解析（上游 `yaml.js`）list/read/create/export；Q：Bases 适配器（companion 调 Bases 运行时，PRD 源 A）；M/D 复用 vault 原语；X 为 v2 | E2 适配器协议；`adapters/bases.js`（若需） |
| **O10 Dataview** | R, Q, E | 适配器：R `dataview.detect`（插件安装/启用/API 可用）；Q `dataview.query`（`app.plugins.plugins.dataview.api.query`）；E `dataview.format`；桥离线/插件未启用返回明确错误码 | E2 适配器协议；v1 内置 `adapters/dataview.js` |
| **O11 Obsidian Plugin** | R, W, E | R：companion 插件检测（`app.plugins` 清单/enabled/manifests/hasApi）；W：启用/停用经 companion（或写 `community-plugins.json` + `needsReload` 提示）、`data.json` 与核心配置白名单走受保护路径（写前备份到 `ctx.dataDir/backups/plugins/<id>/`）；E：备份/恢复/JSON 校验；X/M/D 为 v2 | `plugins.js`；备份目录约定；`.obsidian` 白名单是唯一写入口 |
| **O12 Command** | R, X | 复用上游桥 `commands.list/execute`；X 增加命令白名单（配置）+ 只读门 + 交互型命令探测（`awaitingUserInteraction`，移植 A 语义） | companion `commands.execute`；白名单配置 |
| **O13 Plugin API/Ext** | R, Q, X, E | R/Q/X：上游 `ExtensionBridge`（`extensions.js`）+ `getPublicApi` 链路原样保留；X 增加适配器调用；E：`GET /capabilities` + `capabilities_list` | E3 与 E2 两条登记面；`capabilities.js` |
| **O14 Ignis Server** | R, W, E；X=不纳入 | `admin.js` 回环白名单：`/api/settings`（白名单键、脱敏）、`/api/plugins`（列表 + enable/disable）；E：本地校验规则（O14-E）；X：`/api/exec`、`/api/proxy` 不在白名单，负向测试 | `lib/admin.js` 路由表；无通用转发 |
| **O15 Trash** | R, Q, D, E | 新 `trash.js`：扫描 `.trash/**` 生成「原路径/回收路径/大小/时间」；按原路径查找；恢复（冲突 409 或 `overwrite=true`）；清空需确认；导出 JSON；`.trash` 写入保留给本模块 | `trash.js`；路径门保留区 |
| **O16 UI/Workspace** | R, X | 复用上游 `/active/*`、`/open/*`、`Accept: text/html` 渲染；桥离线 → 明确 503 错误码；M 为 v2 | 上游桥 RPC 方法 |

**v2 格（无 op、无验收要求）**：O5-M、O6-M、O8-Q、O9-X、O11-X、O14-X（负向禁止）、O16-M，以及 PRD §6 的其余 v2 项。

---

## 7. 给下游任务的接口（hand-off）

- **DEV-150（@index）**：从 §9 的已拍板项产出 ADR；RFC 记本方案的选项与权衡。建议 ADR 主题：fork 位置与同步（Q4）、密钥交付（Q5）、O14 纳入与 AGPL 边界（Q1）、vault 删除默认（Q11）、安全门默认集与公共扩展路由默认关（G4）、`.obsidian` 白名单（Q10）。
- **DEV-151（@valve）**：按 §4 D2/D9 的形状产出字段级契约 `docs/api/plugin-api-contract.md`：每个 v1 格的 op id、REST 路径/方法/参数、MCP 工具名/schema、错误码全表、确认参数、分页/上限、`capabilities` 响应、审计导出格式。必须与 catalog 的 `cell` 一一对应。
- **DEV-152（@valve）**：按 D8 切片顺序施工；接缝规则与 FORK.md 由该任务维护；新增 op 必须同时带门声明与测试。
- **DEV-153（@filter）**：对每个 `cell` 建验收项；额外必测：只读/路径/确认拒绝用例、`${IGNIS_API_KEY}` 在真实 Multica MCP 会话的展开（AC-E5）、AC-O14X 负向、审计无正文/密钥、secret scan。
- **DEV-154（@quill）**：skill 包按 D7 约定；示例 MCP 配置用 §4 D6 的形状与占位符；autopilot 示例走平台配置。
- **DEV-155（@merge）**：CI 检查上游 8 测试、fork 新测试、`dist == src` companion 拷贝、secret scan（0 命中）、PR 标题 lint、硬编码扫描。
- **DEV-156（@quill）**：README 安装/启用/配置（含 `IGNIS_LOCAL_REST_API_KEY` 与 Multica MCP 接入）、`docs/research/source-map.md`（自 PRD §12 迁移）、CHANGELOG。

---

## 8. 风险与未决问题

| # | 风险 / 未知 | 影响 | 缓解 |
|---|---|---|---|
| R1 | 上游升级与新结构冲突 | 中 | 接缝限 4 文件；FORK.md 清单；上游测试作契约；按需同步不追 main |
| R2 | 桥离线时依赖 Obsidian 运行时的格不可用（命令、活动文件、Dataview、Bases query、插件检测） | 中 | `availability` 预检 + `BRIDGE_OFFLINE` 错误码 + `capabilities.available=false`；skill 先查能力 |
| R3 | 离线链接重写与 Obsidian 行为有边角差异（别名、编码、块引用、大小写） | 中 | 在线一律 `fileManager.renameFile`；离线重写用夹具测试覆盖；`allowBrokenLinks=true` 时返回告警 |
| R4 | `${VAR}` header 展开只核实了 Claude Code/Codex 路径；其他 runtime 未知 | 中 | 验收 AC-E5 实测；不支持时回退为配置内字面量密钥（只写存储）；文档写明前提 |
| R5 | Multica 自托管默认明文存储 `custom_env`/`mcp_config` | 中 | §9 决策 8：启用 KMS；否则在 README 明示 |
| R6 | Ignis 管理路由语义变化导致 `admin.js` 失效 | 低 | pin Ignis 行为假设在 ref；`UPSTREAM_UNAVAILABLE` 明示；升级时回归 |
| R7 | 回环请求被 `ALLOWED_HOSTS` 主机检查拒绝 | 低 | 沿用入站 `Host` 头；部署文档说明；失败报明确错误码 |
| R8 | 公共扩展路由绕过鉴权 | 低 | 默认 `allowPublicRoutes=false`（D3-7）；开启需 Operator/配置显式动作 |
| R9 | 单 Bearer key 无个体身份，审计只能记 `bearer` | 低 | v1 单用户可接受；审计含 requestId 与来源 IP（可选）；多用户不在范围 |

**未决问题（不影响开工，按默认假设推进）**：多 vault 时 `X-Ignis-Vault` 是否由每个 agent 的 `IGNIS_VAULT` 区分（默认：共享 MCP 条目里写死 literal vault id，或按 agent 拆条目）；`capabilities` 是否需要 mermaid/表格输出形态（默认 JSON）。Q6/Q7/Q9/Q10 的默认假设沿用 PRD §13。

---

## 9. Operator 单向门决策清单（每项带推荐）

| # | 决策 | 选项 | 推荐 | 可逆性 | 阻塞 |
|---|---|---|---|---|---|
| 1 | **Q4** 插件 fork 位置与上游同步 | A 本仓库 `plugins/obsidian-ignis-rest-api/`（pin `v1.0.0@a0e793f`，手动同步，保留 LICENSE/署名）· B 独立仓库 · C 依赖安装（不成立） | **A** | 低—中 | DEV-152 |
| 2 | **Q5** 密钥交付链路 | A Ignis env 密钥 + 每 agent `custom_env: IGNIS_API_KEY` + workspace MCP library 条目 header `Bearer ${IGNIS_API_KEY}` · B 密钥字面量写进 MCP 配置 · C 自建密钥代理 | **A**（前提：agent runtime 为 Claude Code 或 Codex；回退 B） | 中 | DEV-151/154/155 |
| 3 | **Q1** O14 管理面纳入 | A 纳入 O14-R/W/E，经 `admin.js` 回环白名单；排除 `/api/exec`、`/api/proxy` · B 不纳入 · C 纳入但默认关闭 | **A**（`admin.enabled=true`，白名单见 §4 D5） | 中 | DEV-151/152 |
| 4 | **Q11** Vault 删除默认策略 | A `allowVaultDelete=false`；开启后必须 `confirm=<vault 名>` 并审计 · B 默认允许、仅需确认 | **A** | 低 | DEV-152 |
| 5 | **G4** 安全门默认集 | 只读默认 `false`；路径：`.git/**` 永久拒绝、`.trash/**` 保留给 O15、`.obsidian/**` 仅五类白名单；不可逆操作强制 `confirm`；审计 fail-closed；`allowPublicRoutes=false` | **推荐该默认集**（单项配置可调） | 低 | DEV-152 |
| 6 | **Q10** `.obsidian` 写白名单 | `community-plugins.json`、`core-plugins.json`、`appearance.json`、`types.json`、`plugins/<id>/data.json`；其余拒绝 | **推荐** | 低 | DEV-151 |
| 7 | **E3 公共扩展路由** 是否默认禁用 | A 默认禁用（`allowPublicRoutes=false`），偏离上游并记 FORK.md · B 保持上游放行 | **A**（G4 优先；需要时按配置开启） | 低 | DEV-152 |
| 8 | **Multica 侧静态加密** | A 部署 `MULTICA_DATA_KEY_KMS_KEY_ID`（及 key service）使 `custom_env`/MCP 配置密文落库 · B 接受自托管默认明文（文档明示） | **A**（若 Operator 不改部署，则 B + 明示风险） | 运维 | stage 4 前 |

**按 PRD 默认假设直接推进（如需否决请说明）**：Q3（多 vault + HTTPS 反代 + 在线增强/离线降级）、Q6（单小队、last-write-wins + `ifMatch`）、Q7（写配置后回报 `needsReload`，不自动重启 Ignis）、Q8（仅 Ignis，不支持桌面 Obsidian）、Q9（文档中文为主、标识/API 英文）、Q12（插件安装/卸载/更新为 v2）。

---

## 10. 证据附录

### 10.1 上游源码（verified，本机读取固定 ref）

- **R1 `Sxin0v0/obsidian-ignis-rest-api` @ `a0e793f`**（浅克隆核对 HEAD 即 `a0e793f`）：
  - `server-plugin/index.js:8-12`：`id: 'local-rest-api'`、`register(ctx)` 用 `ctx.dataDir` 载配置、`ctx.wss` 建桥、`mountRoutes(ctx.router)`。
  - `server-plugin/lib/config.js:8-18`：`IGNIS_LOCAL_REST_API_KEY` 优先于存储密钥；`config.json` 0600。
  - `server-plugin/lib/routes.js:4`：`BASE='/api/ext/local-rest-api'`；`:63` 未鉴权扩展路由先分发；`:64` 鉴权门；`:67` `/mcp` 挂载（需鉴权）；`:68` `/vaults`。
  - `server-plugin/lib/extensions.js:6-21`：`ExtensionBridge`（路由/MCP 工具注册、按 vault 匹配、RPC 回调）。
  - `server-plugin/lib/mcp.js:7-26`：18 个核心工具；`:33` 核心优先的工具合并；`:57-65` 协议版本与 `resources/read`。
  - `server-plugin/lib/vault.js:6-19`：`normalizeRelativePath` 拒绝 `..`、绝对路径、NUL；`:41-47` 默认删除移入 `.trash`（冲突后缀）。
  - `server-plugin/obsidian/dist/obsidian-local-rest-api.js`：`getPublicApi(manifest)` 提供 `addRoute/addPublicRoute/addMcpTool/unregister`；`file.move` 使用 `fileManager.renameFile`；`Commands.execute` 直接 `executeCommandById`（尚无白名单/交互检测）。
  - `tests/` 8 文件为 lib/中间件/端点级单测（`vault-search`、`markdown`、`mcp-rpc`、`raw-body`、`config-security`、`extensions-mcp`、`status-privacy`、`release-layout`）；未覆盖 HTTP `permanent` 删除与确认行为。
- **R2 `Nystik-gh/ignis` @ `10ad585`**（浅克隆核对 HEAD 即 `10ad585`）：
  - `apps/ignis-server/server/plugin-system/manager.js:19` `/api/ext/:pluginId`；`:33-36` 无启用 vault 不加载；`:106-115` `pluginCtx` 字段；`:180-195` 虚拟插件广播。
  - `plugin-system/discovery.js`：`plugins/<dir>/index.js` 需 `id/name/register`。
  - `apps/ignis-server/server/config.js:160` `port = process.env.PORT || 8080`。
  - `apps/ignis-server/server/index.js:81-85` `ALLOWED_HOSTS` 主机检查；`:103-110` 管理路由挂载。
  - `routes/vault.js:22-36` `isValidVaultName`；`:94-121` create；`:123-180` rename；`:182-213` remove（`fs.rm recursive force`）。
  - `routes/settings.js:13-27` 键集合；`:51-177` `validate()` 规则；`settings.js:46` env-only 键（`wsOrigins`、`allowedHosts`、`proxyAllowPrivate`）。
  - `routes/plugins.js`：`GET /` 列表；`POST /:pluginId/enable|disable`（body `{vault}`）。
  - `routes/fs.js:718` `GET /api/fs/download-zip?path=&vault=`。
  - `routes/exec.js:29-31`：`config.childProcessEnabled` 为假时 403 `EXEC_DISABLED`。
  - `docs/ARCHITECTURE.md` 「Plugins」节；`apps/docs/src/content/docs/security/authentication.md`（Ignis 无内置认证）；`using/limitations.md`（删除进 `.trash`）。

### 10.2 Multica 机制（Q5 核实）

**CLI 实测**（本机 `multica 0.14.1 (commit: 49e38a0be, built: 2026-12-04)`，`--help` 输出，verified）：

- `multica agent env get/set`：`Read and update an agent's custom environment variables (audited)`；`get` 默认 `****` 掩码，`--show-values` 才明文；`set` 整表替换，`****` 保留原值；`--custom-env-file`（建议 0600）/`--custom-env-stdin` 避免进入 shell history/`ps`；权限为 agent owner 或 workspace owner/admin；「every call is recorded」。
- `multica workspace mcp`：`Manages the workspace's library of MCP servers. A server added here is given to NO agent: it reaches an agent only when someone assigns it to that agent ('multica agent mcp add')`；`The stored configuration is write-only: reads return the server names and transports, never the urls, commands, headers, or env`；`workspace mcp add <server-name> --server-config-file` —「The payload is a single server entry, the same object shape that sits under a name in "mcpServers"」。
- `multica agent mcp`：`This is separate from the agent's OWN mcp_config ('agent update --mcp-config') … Both are merged at claim time; the agent's own entry wins on a name collision`。
- `multica agent create/update`：`--mcp-config-file` / `--mcp-config-stdin`；`--custom-env-file` / `--custom-env-stdin`。
- `multica skill create/import`、`multica agent skills add/set`：workspace skill 的创建/导入/挂载入口。

**multica-ai/multica @ `568ef1a` 源码与文档**（verified，本机读取）：

- `docs/agent-secret-encryption.md:5-11`：加密列 `agent.custom_env`、`agent.mcp_config`、`workspace_mcp_server.config`、`agent_task_queue.runtime_mcp_overlay`；AES-256-GCM；`MULTICA_DATA_KEY_KMS_KEY_ID` 未设置时保持明文存储并有启动告警。
- `apps/docs/content/docs/agents-create.mdx:131-155`：`custom_env` 存服务端库（KMS 加密可选，自托管默认明文），列表/详情只返回计数；仅 agent owner / workspace owner/admin 可解锁与修改；每次读写留审计；运行中的 agent 与机器凭据不能调用 env 端点；`PATH`/`HOME`/`MULTICA_*` 不可覆盖；MCP 配置的存储与显示规则同环境变量。
- `apps/docs/content/docs/daemon-runtimes.mdx:26`（custom env 在执行时发给 runtime）、`:151-171`（本地 MCP 合并规则：Multica 托管 > 工具用户级配置 > Claude 插件；合并在本机 daemon 完成）、`:337`（`MULTICA_*` 与任务临时目录变量由 daemon 拥有）。
- `server/pkg/agent/codex.go:817-893` + `server/pkg/agent/codex_mcp_env_headers_test.go`：**Claude Code 展开 header 中的 `${NAME}`**；Codex 侧将 `Authorization: Bearer ${NAME}` 翻译为 `bearer_token_env_var`，恰为 `${NAME}` 的 header 翻译为 `env_http_headers`；`${NAME:-default}` 与混合文本保持字面量（测试 `TestEnsureCodexMcpConfigLeavesDefaultedReferencesLiteral` 等）。
- `server/internal/service/builtin_skills/multica-platform/references/agents.md:243-341`：`custom_env` 读取/掩码/审计与 agent 被拒 403；`mcp_config` 三态更新与按密文规则脱敏；workspace MCP 库三层合并顺序与只写语义。
- `packages/views/agents/components/tabs/mcp-server-dialog.tsx:162-174`：HTTP 条目形状 `{type:"http", url, headers}`。

### 10.3 推断与假设

- **inferred**：Claude Code 在 `--mcp-config <file>` 下同样展开 `${NAME}`（Multica 源码注释与文档说明 header 展开；未在本任务跑真实 MCP 会话）。验收格：AC-E5。
- **inferred**：其他 runtime（OpenCode、Cursor 等）的 `${VAR}` 行为未知；默认 squad 使用 Claude Code runtime。
- **assumed**：单 Ignis 实例、单小队（PRD §2 明示无用量测量数据）；`X-Ignis-Vault` 的元数据头可在 Claude/Codex 的 MCP header 中透传（与 `Authorization` 同机制）。
- **assumed**：Ignis 容器重启/插件重载是可按文档执行的操作员动作（用于轮换与 Q7 的「需重载」）。
