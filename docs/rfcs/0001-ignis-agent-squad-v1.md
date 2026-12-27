# RFC-0001: Ignis Agent Squad v1 — Operation Catalog 单源 + 统一门管道

Status: Decided
Author: @void（架构方案，PR #2）· Archivist: @index · Reviewers: Operator @hualuo9700, @trigger · Class: 3（单向门）
Comment window closes: 2026-12-27（已关闭）

- 架构方案原文：`docs/architecture/0001-ignis-agent-squad-v1.md`（PR #2，分支 `agent/void/6f68b92a7134`）
- 需求规格：`docs/product/0001-ignis-agent-squad.md`（PR #1）
- Issues：DEV-149（方案与 Operator 决策清单）· DEV-150（本 RFC 与 ADR 归档）
- 下游：DEV-151 字段级契约 · DEV-152 插件 fork 实现 · DEV-153 验收 · DEV-154 skill 包 · DEV-155 CI/发布 · DEV-156 文档

## 问题

PRD 把 v1 定义为「16 对象 × 7 操作族」的覆盖矩阵（72 个 v1 格）+ 8 个扩展入口（E1–E8）+ 7 条通用性约束（G1–G7）。上游 `Sxin0v0/obsidian-ignis-rest-api` v1.0.0（MIT，`a0e793f`）已提供文件/笔记级 REST、18 个 MCP 工具、patch、多 vault 路由与浏览器桥，但 `server-plugin/lib/routes.js` 与 `server-plugin/lib/mcp.js` 是两份手写清单：没有统一安全门与审计，schema 与错误码各写一遍。

若沿用该形态补齐约 50 个新格，每格要在 REST 与 MCP 各实现一次，安全门、错误码与能力自述会随格数增加而分叉——AC-G4（统一安全模型）与 AC-G6（逐格可验证）无法守住。这是「补功能」与「建结构」之间的选择：v1 的核心问题不是多写几个 handler，而是让两个传输层与安全门在结构上不可能分叉。

## 约束（不可协商）

| # | 约束 | 来源 |
|---|---|---|
| C1 | 不 fork、不改 Ignis 上游；不复制 AGPL 源码（只经 `ctx`、WS、回环 HTTP 消费能力） | PRD §5、§12 |
| C2 | 插件仍是标准 Ignis server plugin：导出 `id/name/register(ctx)`，挂载 `/api/ext/local-rest-api`（E7） | PRD §9 E7 |
| C3 | 上游 `tests/` 8 个文件 100% 通过；上游文件只改 4 个接缝 | PRD AC-G5 |
| C4 | 零新增运行时依赖，可 bind-mount 到 Ignis 镜像 | R1 README / package.json |
| C5 | 单一入口：skill 与文档只指插件入口；直连 Ignis 管理面的写调用验收为 0 | PRD G1、G-A |
| C6 | 单一小队、单用户、无多租户/RBAC/前端 UI | PRD §3、§5 |
| C7 | 不可逆操作默认禁用或必须显式 `confirm` | PRD G-B、AC-G4 |
| C8 | 密钥不入库、不入 skill、不入日志、不入 issue | PRD G-C |

## Options considered

### Option A: 沿用上游形态——`routes.js` 与 `mcp.js` 各加一份

**A 的论据**：零新抽象，第一格当天可交付；上游测试与行为原样保留；评审只看单个 handler 是否安全。对 1–2 个增量功能，这是成本最低的路径。

**如何运作**：新格直接写进上游 `routes.js` 的路由与 `mcp.js` 的 `TOOLS` / `callTool`；安全门与审计由每个 handler 自行调用。

**代价与风险**：每格两份实现（约 50 格 → 两套 schema、两套错误映射、两套门检查）；漏掉一个门检查不会被发现；AC-G6 要求 `cell ⇄ op ⇄ 测试` 三向核对，没有登记表时无从核对。

### Option B: Operation Catalog 单源 + REST/MCP 薄适配（推荐）

**B 的论据**：每格只登记一次——op id、矩阵 `cell`、schema、门声明、传输绑定、handler；新增一格是一个登记 + 一组测试，而不是两个 handler。安全门、审计、能力自述、错误映射从声明派生，结构上不可能只在一个传输层生效。上游 18 个 MCP 工具名与既有 REST 路径原样保留。

**如何运作**：`operations/catalog.js` 为单源；`routes.js` 与 `mcp.js` 只留薄接缝；`policy/guards.js` 在 handler 之前执行固定管道 `auth → vault → readOnly → path → confirm → audit`；每个 op 声明 `mutating` / `destructive` / `cell`，只读门、确认门与 MCP 注解由此派生。

**代价与风险**：多一层间接（约 150 行注册表 + 适配代码）；catalog 成为新的核心，评审重点从「接口」转到「登记表与门」；在字段级契约（DEV-151）之前定形状，形状若有误，返工的是核心而非单个 handler。

### Option C: 只做 MCP，REST 冻结为上游兼容层

**C 的论据**：新格只写一遍，约一半工作量；MCP 已是 agent 的主消费面；上游 REST 冻结后零回归风险。

**代价与风险**：PRD 中以 REST 为验收介质的格（大文件二进制、REST 验收记录）与既有 REST 使用者被割裂；AC-G1「单一入口」语义变弱；这是需求范围的削减，需要 Operator 改 PRD，不是工程师可以自行决定的事。

## Trade-off summary

| | A 沿用上游形态 | B Operation Catalog 单源 | C 只做 MCP |
|---|---|---|---|
| Delivery cost | 首格最快；约 50 格 × 2 套实现，总量最大 | 多约 150 行注册表；每格一次登记 + 测试 | 新格约为 B 一半；REST 验收格无法交付 |
| Operational cost (the 2 a.m. cost) | 两份清单漂移；门漏检只能逐 handler 排查 | 单点登记、单点审计；核心变为 catalog | 两套语义并存，排障跨入口 |
| Reversibility | 起步易、回头难（两套实现需合并） | 契约与测试围绕 catalog 成型，建成后难拆 | 中：可再补 REST，但需重做适配 |
| Risk & blast radius | AC-G4 / AC-G6 在结构上无法守住 | 形状判断错误时核心返工；由 DEV-151 契约钉死 | 自行削减范围（须 Operator 决定） |

## Recommendation

**Option B**（→ ADR-001）。方案同时给出 8 项 Operator 单向门决策的推荐，全部被接受：

| # | 决策 | 选定 | ADR |
|---|---|---|---|
| 1 | Q4 插件 fork 位置与上游同步 | 本仓库 `plugins/obsidian-ignis-rest-api/`，pin `v1.0.0@a0e793f`，手动同步，保留 LICENSE/署名 | [ADR-002](../adrs/002-ignis-plugin-fork-location.md) |
| 2 | Q5 密钥交付 | Ignis env `IGNIS_LOCAL_REST_API_KEY` → 每 agent `custom_env: IGNIS_API_KEY` → workspace MCP 条目 `Authorization: Bearer ${IGNIS_API_KEY}`；不支持 `${VAR}` 的 runtime 回退字面量密钥 | [ADR-003](../adrs/003-plugin-api-key-delivery.md) |
| 3 | Q1 O14 管理面 | 纳入 O14-R/W/E，经 `lib/admin.js` 回环白名单（`127.0.0.1:${ctx.config.port}`，固定路由表）；排除 `/api/exec`、`/api/proxy` | [ADR-004](../adrs/004-o14-admin-plane-loopback-adapter.md) |
| 4 | Q11 Vault 删除 | 默认 `allowVaultDelete=false`；开启后必须 `confirm=<vault 名>` + 审计 | [ADR-005](../adrs/005-vault-delete-disabled-by-default.md) |
| 5 | G4 安全门默认集 | 只读默认关；`.git/**` 拒绝、`.trash/**` 保留给 O15、`.obsidian/**` 仅白名单；不可逆操作强制 `confirm`；审计 fail-closed；`allowPublicRoutes=false` | [ADR-006](../adrs/006-security-gate-defaults.md) |
| 6 | Q10 `.obsidian` 白名单 | `community-plugins.json`、`core-plugins.json`、`appearance.json`、`types.json`、`plugins/<id>/data.json` | [ADR-007](../adrs/007-obsidian-write-whitelist.md) |
| 7 | E3 公共扩展路由 | 默认禁用（偏离上游，记 `FORK.md`） | [ADR-008](../adrs/008-public-extension-routes-disabled.md) |
| 8 | Multica 静态加密 | 部署 `MULTICA_DATA_KEY_KMS_KEY_ID`；否则接受自托管默认明文并在 README 明示 | [ADR-009](../adrs/009-multica-at-rest-encryption.md) |

选定之后，其余结构随之确定（细节见架构方案 §4 D1–D9）：E2 适配器协议新建、E3 `ExtensionBridge` 原样保留（v1 内置 Dataview 适配器）；E1 skill 只引用统一 MCP 工具名或插件 REST 路径、零硬编码；交付按 D8 的薄切片 S0–S4 顺序推进，S1 的 catalog 与门管道接口先冻结。

**反对 B 的最强理由**：这是一层在任何一格被真实使用之前引入的间接；薄切片先行本意是先跑起来，而 B 要求先定表再写第一格。若对矩阵形状判断有误，返工的是 catalog 而不是一个 handler。

**回应**：不建表的成本不是一次性的——它按格计费（约 50 格 × 2 个传输层 × 门检查）；B 的薄切片 S1 本身就在 catalog 上交付，关键约定（op id、`cell`、门声明、双传输绑定）由 DEV-151 的字段级契约钉死。若 S1 出口未达成，按 D8 的停止规则（K1/K3）处理，而不是在补完 50 格之后重构。

### 未选方案登记（防止重复讨论）

| 决策点 | 未选项 | 不选的理由 |
|---|---|---|
| 密钥交付 | B 密钥字面量写进 MCP 配置 | 可行（配置按 secret 存储/脱敏），但轮换需整份替换；仅作不支持 `${VAR}` 的 runtime 的回退 |
| 密钥交付 | C 自建密钥代理 | 违反「最少新部件」；单用户自托管下运维成本大于收益 |
| O14 | A `require` Ignis 内部模块 | 耦合内部结构与 AGPL 代码链接风险；Ignis 升级即断 |
| O14 | C 不纳入 O14 | 与 PRD Q1 默认冲突；O1 vault 生命周期与导出同样依赖管理面 |
| fork 位置 | B 独立仓库 fork | 两套 CI/PR/权限；source map 与契约跨仓漂移；验收跨仓取样 |
| fork 位置 | C 作为 npm 依赖安装 | 不成立：Ignis 直接 `require` `plugins/<name>/index.js`，镜像只 bind-mount 目录 |

## Open questions

| # | 问题 | 现状（epistemic） | Owner | 何时解决 |
|---|---|---|---|---|
| 1 | `${IGNIS_API_KEY}` 在真实 Multica MCP 会话中的展开 | inferred：Claude Code / Codex 路径据源码与文档核实，未经真实会话实测；其他 runtime 未知 | @filter（AC-E5） | stage 4 验收（DEV-153） |
| 2 | 多 vault 时 `X-Ignis-Vault` 的取值（共享条目写死 literal vault id，或按 agent 拆条目） | 未决，默认写死 literal vault id | @valve | DEV-151 契约 |
| 3 | `MULTICA_DATA_KEY_KMS_KEY_ID` 是否部署（ADR-009） | 未核实：部署动作，无法由仓库验证 | Operator | stage 4 前 |
| 4 | 字段级契约：精确 REST 路径、参数名、错误码分配、分页 | 有意留白：本 RFC 只记录形状 | @valve | DEV-151 |

## Decision log

- 2026-12-27 — Operator @hualuo9700：将 DEV-149 置 `done`（timeline：actor `hualuo9700`，11:13:52Z，未附评论）。@trigger 在 DEV-150 记录以此视为对 §9 全部 8 项推荐的确认。→ ADR-001 … ADR-009 filed（同日）。
  - 记录说明：确认形式为状态翻转而非文字批复；如任一项并非 Operator 本意，按 ADR 规则以新 ADR 取代，不改本记录的实质。
  - 归档时机：方案先在 DEV-149 评审、Operator 确认，随后同日归档本 RFC（早于 DEV-152 构建）；评审窗口随确认关闭，无未决评论。
