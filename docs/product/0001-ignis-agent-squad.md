# Ignis Agent Squad — 需求规格说明书（PRD）

Status: Draft · v2（按 Operator 2026-12-27 反馈重写：以「对象 × 操作 × 扩展入口」完整覆盖矩阵组织需求；原场景分组降为 §11 用法示例）
Owner: @wire · Date: 2026-12-27 · Issue: DEV-147
Repo: https://github.com/Self-Command/ignis-agent-squad

---

## 1. 问题（Problem）

Operator 自托管了一台 Ignis（在浏览器里运行 Obsidian 的服务器，vault 保存在服务器磁盘上），在 Multica 工作区里运行一支 agent 小队。今天想让小队把「我的 Ignis/Obsidian 里的一切操作」当成可调用的能力来用——读、写、移动、删除、查询任何对象，配置插件、调用插件 API，并按需要组合成自己的流程——做不到，缺的是一层**完整而通用的操作面**：

- Ignis 只对「人」提供 Obsidian 浏览器界面；它的服务器 API（`/api/fs`、`/api/vault`、`/api/settings`、`/api/plugins`、`/api/exec`）是管理面，没有 Obsidian 对象语义，且没有内置鉴权（README 明确「no built-in auth」）。
- `obsidian-ignis-rest-api` 插件已经把 REST/MCP 搬进了 Ignis，但只覆盖了一部分对象与操作：文件夹只能列不能建/删，没有属性/标签的独立操作，没有 Bases/Dataview，没有插件设置读写与通用插件 API 调用，没有回收站、没有 vault 生命周期。
- Multica 有 agent、小队、skill、自动化、MCP，但没有 Ignis 的连接与可复用模板。

**缺口的本质不是几个功能，而是一张没有画完的「对象 × 操作」表**：表上任何一格缺失，小队就只能做场景清单里写死的那几件事，而不是像用户本人一样操作 Ignis/Obsidian。本 PRD 用一张完整的覆盖矩阵定义需求：每一格都要有明确归属——复用、移植、新建，或明确不纳入。

## 2. 证据（Evidence）

| 类型 | 内容 |
|---|---|
| reported（Operator，一手） | DEV-147 原始需求：「二开 obsidian-ignis-rest-api 插件让 multica agent 小队通过它暴露出来的 ignis 能力作为入口……增删查改 obsidian 的文件夹、笔记、数据库等所有对象。还可以给用户配置插件的设置和调用插件暴露的 api 完成所有用户可以完成的工作……所有功能不能写死……第一原则是调研 GitHub 仓库。」 |
| reported（Operator，退回意见） | 2026-12-27：「这个 prd 不够通用，我希望是 multica agent 小队对 ignis obsidian 的操作是完整的，不是根据场景和固定功能划分的。」 |
| verified（源码核实，2026-12-27，`gh api` 读取） | 矩阵 §8 每格的「源仓库现状」均已对照三个源仓库源码逐项核对：`Sxin0v0/obsidian-ignis-rest-api` v1.0.0（MIT，`a0e793f`）、`Nystik-gh/ignis`（AGPL-3.0，`10ad585`）、`multica-ai/multica`（Apache-2.0 + 附加条件，`568ef1a`）；另核对候选来源 `aaronsb/obsidian-mcp-plugin`（MIT，`df5655b`）与 `cyanheads/obsidian-mcp-server`（Apache-2.0，`98f57ce`）。逐项证据见 §12。 |
| assumed（无测量数据） | 使用频率与规模：目前仅 Operator 一名用户、一个 Ignis 实例；无任何用量数据。「每周若干次操作」是假设，不是测量值。 |

## 3. 用户（Users）

- **主要用户（v1）**：Operator——自托管 Ignis + 自建 Multica 工作区的单人或小团队负责人；用自然语言在 Multica issue/对话里提需求，小队经统一入口落到 Ignis。
- **次要用户（v1 即交付物）**：其他 Ignis 自托管者，按 README 复制通用插件、小队模板与 skills。
- **明确不服务**：Obsidian 桌面版用户、Obsidian Sync 云端用户、多租户 SaaS/计费/用户体系需求者、需要新前端 UI 的人（界面仍是 Ignis/Obsidian 与 Multica）。

## 4. 成功指标与护栏（Success metric + guardrail）

基线均为 **0**（项目未上线）。埋点：验收报告（按矩阵格逐格记录）、插件审计日志、Multica issue/运行记录。

**成功指标**

| # | 指标 | 基线 → 目标 | 埋点方式 |
|---|---|---|---|
| S1 | 覆盖矩阵 **v1 格通过率**（§8–§10 标注 AC 的全部格） | 0% → 100%（首轮 ≥85% 可接受，修复后 100%） | 验收报告逐格记录：命令输出、读回校验、审计日志行 |
| S2 | **通用性（零代码扩展）**：两个不同用法示例 + 一个新导入 skill 在零代码改动下通过；核心硬编码扫描命中数 | 0 → 2 + 1 个用法通过；硬编码 0 命中 | `git diff` 为空、skill 导入记录、代码搜索输出 |
| S3 | **上手时间**：新部署按 README 到第一次成功的插件 API 写入 | 不可完成 → ≤30 分钟（计时） | 上手演练记录 |
| S4 | **真实使用**：Operator 接受后 2 周内小队完成的真实操作任务数 | 0 → ≥3 次，其中 ≥1 次零代码改动 | Multica issue 与运行记录 |

**护栏（成对，防刷指标）**

- **G-A 唯一入口**：绕过插件直连 Ignis 管理面（`/api/fs`、`/api/vault`、`/api/settings`、`/api/plugins`、`/api/exec`）或宿主文件系统的写操作 = **0**。
- **G-B 数据丢失**：由小队操作导致、且无法从 `.trash` 或备份恢复的数据丢失 = **0**；不可恢复操作（vault 删除、清空回收站、`permanent` 删除）默认禁用或必须带显式确认（`confirm=<名称>`）。
- **G-C 密钥**：仓库、skill、issue 评论、日志中出现真实 API Key = **0**（secret scan + 日志抽查）。
- **G-D 不靠关安全门刷通过率**：上游插件测试保持 100%；只读模式、路径策略、破坏性确认的拒绝用例通过率必须 100%。
- **G-E 覆盖不注水**：每个 v1 格必须有独立验收记录，不得用「复用上游」口号代替逐格验证。

## 5. 非目标（Non-goals）

- **不改、不 fork Ignis 上游源码**；需要 Ignis 能力时在插件内移植语义或消费其运行时接口。不复制 AGPL 源码。
- **不新增 Obsidian 前端或管理面板 UI**（用户界面仍是 Ignis/Obsidian 与 Multica）。
- **不实现同步、部署、备份基础设施**（假设 Ignis 与 Multica 已部署可达）。
- **不做多租户 SaaS、计费、独立 RBAC**。
- **不支持 Obsidian 桌面版原生 Local REST API 路径**，仅 Ignis Server Plugin。
- **不提供任意 JS eval**；**不代理 Ignis `/api/exec` 与 `/api/proxy`**（Ignis 文档明确 `/api/exec` 为 experimental unsafe、默认关闭，属于远程代码执行面，违反最小权限）。
- **不做插件市场安装/卸载/更新**（v2；涉及下载并执行任意插件代码）。
- **不在核心代码/核心 skill 里写死任何用户、vault、目录结构、业务流程或具体第三方插件**（第三方插件能力只经适配器/扩展入口接入）。
- **不为「场景」增加核心功能**：场景只能由 Multica skill 组合矩阵原语表达。

## 6. 最薄可测切片（Thinnest testable slice）

v1 的「薄」不体现在砍掉对象或场景，而体现在**每格只做一层统一原语**：每类对象 × 每种操作都有且只有一个规范实现与一组验收，不叠加场景流程；已有来源直接复用/移植，不重新发明。

**首个可测切片（先交付）**：原语层 + 扩展闭环——O1 Vault、O2 Folder、O3 Note、O4 Attachment、O15 Trash、O16 UI 状态、O12 Command、O13 Extension 基线、E1/E5 扩展入口、G 横切安全与审计。交付后即可经 MCP 对真实 vault 做完整文件/笔记操作，并由 skill 组合成任意流程。
**同一 v1 内补齐**：语义对象（O5–O10）、插件对象（O11）、服务对象（O14）。

**明确砍到 v2（及理由）**

| v2 候选 | 为什么可以砍 |
|---|---|
| 插件市场安装/卸载/更新（O11-X） | 下载并执行任意插件代码的风险高；用户可先在 Obsidian 界面装好，v1 解决「配置 + 调用」 |
| 属性重命名/全库迁移（O5-M）、标签重命名/合并（O6-M） | 无成熟来源，可先用查询 + patch 组合完成 |
| Canvas 节点/边语义编辑（O8-Q） | 唯一候选 `guanweiqiang/obsidian-canvas-mcp`（★1、无许可证）不成熟；文件级 CRUD + JSON 校验已覆盖读写 |
| Bases `view`/`evaluate` 与视图写回（O9-X） | 表达式求值风险高；`query`/`export` 已覆盖「看和导出数据库」 |
| 已保存工作区管理（O16-M） | Ignis 无现成 API，属于 UI 偏好 |
| Ignis `/api/exec`、`/api/proxy`（O14-X） | 安全红线：experimental unsafe + 无鉴权管理面 |
| Dataview 之外第三方插件的适配器（E2） | 适配器协议 v1 就位，适配按需增量加，核心不改 |
| 通用 `If-Match`/ETag 并发（Beyond patch `ifMatch`） | v1 单小队；patch 已有 `ifMatch`，其余 last-write-wins + 审计 |

## 7. 需求模型：通用性约束 + 对象 + 操作 + 扩展入口

### 7.1 通用性约束（横切，全部可测）

| ID | 约束 | 验收 |
|---|---|---|
| G1 | **单一入口**：所有对象操作经插件 REST/MCP；管理面能力（vault 生命周期、Ignis 服务器设置/服务器插件）以移植方式收进同一鉴权入口。 | AC-G1 |
| G2 | **不按场景固化**：需求只以矩阵格存在；新增业务用法只能新增 Multica skill（零代码）。 | AC-G2 |
| G3 | **研究优先与溯源**：每格标注来源仓库 + 固定 ref + 关系（复用/移植/新建）+ 许可证；「新建」需 ≥2 个检索证据；source map 与矩阵逐格一致。 | AC-G3 |
| G4 | **统一安全模型**：只读模式、路径允许/禁止清单、破坏性确认、审计日志、密钥隔离横切所有写操作。 | AC-G4 |
| G5 | **上游基线不回归**：上游插件测试 100% 通过。 | AC-G5 |
| G6 | **覆盖不注水**：每个 v1 格有独立验收记录。 | AC-G6 |
| G7 | **扩展入口可用**：E1–E7 均验证；新增插件/场景不改核心。 | AC-G7 |

### 7.2 对象模型（Objects）

| ID | 对象 | 边界说明 |
|---|---|---|
| O1 | **Vault** | Ignis vault 实例：列表、详情、创建/重命名/删除、刷新索引、导出 |
| O2 | **Folder** | 文件夹：列举、递归树、创建、移动/重命名/复制、删除、导出 |
| O3 | **Note** | Markdown 笔记：全文、标题、块、frontmatter、结构化编辑、移动/复制/删除 |
| O4 | **Attachment** | 附件与二进制文件（图片、PDF 等） |
| O5 | **Property** | frontmatter 属性：键值、类型（`.obsidian/types.json`） |
| O6 | **Tag** | 标签：frontmatter tags 与 inline `#tag`，层级标签 |
| O7 | **Link / Graph** | 内部链接、反向链接、未解析链接、块/标题引用、链接图遍历 |
| O8 | **Canvas** | `.canvas` 文件（JSON Canvas：nodes/edges） |
| O9 | **Base** | Obsidian Bases 数据库（`.base`：视图、过滤、导出） |
| O10 | **Dataview** | Dataview DQL 查询（经 Dataview 插件 API） |
| O11 | **Obsidian Plugin** | 核心/社区插件：清单、启用状态、设置 `data.json`、核心配置白名单 |
| O12 | **Command** | Obsidian 命令：列出、执行（白名单） |
| O13 | **Plugin API / Extension** | 插件 API 调用：扩展路由、扩展 MCP 工具、适配器（Dataview 等） |
| O14 | **Ignis Server** | Ignis 服务器管理面：服务器设置、服务器插件启停（经插件鉴权面移植） |
| O15 | **Trash** | `.trash` 回收站：列出、查找、恢复、清空 |
| O16 | **UI 状态 / 工作区** | 活动文件、打开文件、Markdown 渲染、已保存工作区 |

### 7.3 操作族（Operation families）

| 代码 | 操作族 | 包含的统一原语 |
|---|---|---|
| **R** | 读 / 列举 | list, read, stat, get metadata |
| **Q** | 查询 / 检索 | search（全文/结构化）、query（语义）、graph（遍历） |
| **W** | 写 / 改 | create, write/overwrite, append, patch, set（属性/设置/标签） |
| **M** | 移动 / 复制 | move, rename, copy |
| **D** | 删除 / 恢复 | delete（trash / permanent）、restore、purge |
| **X** | 执行 / 调用 / 配置 | execute, invoke, enable/disable, refresh |
| **E** | 导出 / 校验 | export, validate |

**矩阵格 ID = 对象 + 操作族**（如 `O3-W` = Note 的写/改），每格对应一条验收标准 `AC-<格>`。

## 8. 覆盖矩阵 A：对象 × 操作（完整覆盖，逐格对照源仓库）

### 8.1 总览

图例：`R1` = `Sxin0v0/obsidian-ignis-rest-api` v1.0.0（MIT，复用）· `R2` = `Nystik-gh/ignis`（AGPL-3.0，只移植语义/接口，不复制代码）· `A` = `aaronsb/obsidian-mcp-plugin`（MIT，移植）· `C` = `cyanheads/obsidian-mcp-server`（Apache-2.0，借鉴/移植）· `新` = 新建（附检索证据）· `v2` = 明确后置 · `—` = 不适用。

| 对象 \ 操作 | R 读/列举 | Q 查询 | W 写/改 | M 移/复制 | D 删/恢复 | X 执行/配置 | E 导出/校验 |
|---|---|---|---|---|---|---|---|
| **O1 Vault** | R1+R2 | — | R2 | R2 | R2 | R2 | R2 |
| **O2 Folder** | R1+R2 | C | R2 | R2+R1+新 | R2+R1 | — | R2+R1 |
| **O3 Note** | R1 | R1 | R1 | R1+新 | R1 | — | R1 |
| **O4 Attachment** | R1 | R1 | R1 | R1 | R1 | — | R1+R2 |
| **O5 Property** | R1 | R1 | R1 | v2 | R1 | 新 | R1 |
| **O6 Tag** | R1 | R1 | C+R1 | v2 | C+R1 | — | R1 |
| **O7 Link/Graph** | R1 | R1+A | R1+新 | R1+新 | R1 | — | R1 |
| **O8 Canvas** | R1 | v2 | R1+新 | R1 | R1 | — | 新 |
| **O9 Base** | A+R1 | A | A+R1 | R1 | R1 | v2 | A |
| **O10 Dataview** | A | A | — | — | — | — | A |
| **O11 Obsidian Plugin** | A | — | 新 | — | v2 | v2 | 新 |
| **O12 Command** | R1 | — | — | — | — | R1+A | — |
| **O13 Plugin API/Ext** | R1+A | R1 | — | — | — | R1+A+新 | 新 |
| **O14 Ignis Server** | R2 | — | R2 | — | — | 不纳入 | R2 |
| **O15 Trash** | 新 | 新 | — | — | 新 | — | 新 |
| **O16 UI/Workspace** | R1 | — | — | v2 | — | R1 | — |

**覆盖核对结论（已核实的事实，非推断）**

- **R1 覆盖**：Notes/附件/属性/标签/链接的读、写、patch、搜索、移动、复制、删除；Vault 列表；Folder 列目录（无显式建/删/改）；Command 列表/执行；UI 状态；扩展注册（`extensions.js` + `getPublicApi`）；MCP 18 工具。**R1 的 note 元数据同时返回 tags、frontmatter、stat、links、backlinks、unresolvedLinks**（`lib/vault.js` 的 `metadataForFile` 与 companion `metadata.file` 均核实），JsonLogic 结构化搜索的上下文包含这些字段（`lib/search.js`）。
- **R1 缺口**（矩阵中标记为 R2/A/C/新 的格）：文件夹建/改/删/复制/树；属性类型；标签增删；图遍历；Canvas 语义；Bases/Dataview；插件清单/设置/启用；回收站；Vault 生命周期与管理面。
- **R2 覆盖**：`/api/fs/{stat,readFile,writeFile,appendFile,mkdir,rename,copyFile,unlink,rmdir,rm,access,utimes,batch-read,tree,download,download-zip}`、`/api/vault/{list,info,refresh,create,rename,remove}`、`/api/settings`（GET/POST，键：proxyMode、tabTitle、缓存/大小限制、proxyAllowlist、directFetchHosts、trustedVaults、ignoreRules）、`/api/plugins`（GET、`/:id/enable`、`/:id/disable`）、`/api/exec`（experimental unsafe，默认关闭）。
- **R2 缺口**：无 Obsidian 对象语义（元数据、命令、插件 API）；`/api/vault/remove` 为 `fs.rm` 不可恢复；`/api/exec` 不可安全暴露。
- **A 覆盖**：Bases（list/read/create/query/export，另 view/evaluate）、Dataview 查询、插件检测、图遍历（neighbors/traverse/path/statistics/tag-traverse）、安全门（只读、路径排除、命令白名单）。
- **C 覆盖**：HTTP MCP 工具面（frontmatter/tags 管理、search、move、commands）、路径策略（read/write/deny paths）。
- **R3 覆盖**：Multica 的 agent/squad/skill/MCP/autopilot/issue/doc 平台能力（Vault 之外的编排层，见 §9 E1/E5/E6）。

### 8.2 逐格需求与验收标准

以下每格一行：v1 能力、来源、验收标准。本表共列 **73 个 v1 矩阵格**，对应 **72 个 v1 AC**（`O6-W` 与 `O6-D` 共用 **AC-O6W**）；另有 1 个负向格 `O14-X`（不纳入，验收为负向 **AC-O14X**）与 7 个 `v2` 行（`O5-M`、`O6-M`、`O8-Q`、`O9-X`、`O11-X`、`O11-M/D`、`O16-M`），`v2` 行不要求 v1 验收。

#### O1 Vault

| 格 | v1 能力 | 来源 | 验收标准 |
|---|---|---|---|
| O1-R | 列出已启用 vault 与默认 vault；读取指定 vault 详情（名称、启用状态、统计、能力摘要） | R1 复用（`/vaults`、根状态）；R2 移植（`/api/vault/info` 语义） | **AC-O1R**：`vaults` 返回已启用列表与 defaultVault；指定 vault 的 info 返回名称、启用状态与统计；不存在/未启用 → 明确 404 |
| O1-W | 创建 vault（`name`） | R2 移植（`/api/vault/create`，校验规则同 `isValidVaultName`） | **AC-O1W**：创建 `demo-2026` → 返回 id/路径、出现在列表、磁盘生成 `.obsidian/`；非法名（`../x`、`.hidden`、`CON`、含 `/`）→ 400；已存在 → 409 |
| O1-M | 重命名 vault | R2 移植（`/api/vault/rename`） | **AC-O1M**：重命名后旧名 404、新名可读且文件不变；新名冲突 → 409 |
| O1-D | 删除 vault：**默认禁用**（插件配置 `allowVaultDelete=false`）；开启后必须带 `confirm=<vault名>`；不可恢复 | R2 移植（`/api/vault/remove`，已核实为 `fs.rm recursive force`） | **AC-O1D**：默认配置调用 → 403；开启并带 `confirm=<名称>` → 成功且写审计；缺确认或值不匹配 → 400 且 vault 仍在 |
| O1-X | 刷新/重建 vault 索引 | R2 移植（`/api/vault/refresh`） | **AC-O1X**：测试夹具在磁盘直接新增文件（不经小队）后调用 refresh → 列表/搜索可见 |
| O1-E | 导出 vault 为 zip；vault 名合法性校验 | R2 移植（`/api/fs/download-zip` + `isValidVaultName`） | **AC-O1E**：导出 zip 可解压、文件清单一致；非法名被拒绝 |

#### O2 Folder

| 格 | v1 能力 | 来源 | 验收标准 |
|---|---|---|---|
| O2-R | 列目录（目录条目带 `/`）；递归文件树（含 size/mtime）；单路径 stat | R1 复用（目录列举）；R2 移植（`/api/fs/tree`、`/api/fs/stat`） | **AC-O2R**：列目录返回排序条目；递归树返回全部路径与 stat；不存在的目录 404 |
| O2-Q | 目录内搜索（路径前缀过滤） | C 移植（`pathPrefix` 语义） | **AC-O2Q**：搜索只返回指定前缀内命中，带不带尾 `/` 结果一致 |
| O2-W | 显式创建文件夹（含嵌套 `a/b/c`，幂等）；写入时隐式建父目录保留 | R2 移植（`/api/fs/mkdir` + Obsidian `vault.createFolder`） | **AC-O2W**：创建 `Projects/2026/Q1` 成功且可列举；重复创建幂等；非法路径 400 |
| O2-M | 移动/重命名（链接更新：在线用 `fileManager.renameFile`，离线服务端重命名 + 重写或显式 `allowBrokenLinks`）；递归复制 | R2 移植（`/api/fs/rename`）+ R1 复用（companion `file.move`）+ 新（离线重写、目录复制） | **AC-O2M**：重命名 `Projects/2026` → `Projects/2026-archive` 后子文件随迁、旧路径 404、引用链接指向新路径（在线/离线各验一次）；复制文件夹递归一致；目标冲突 409 除非 `overwrite=true` |
| O2-D | 删除：非空必须 `recursive=true` 否则 409；默认进 `.trash`；`permanent=true` 硬删 | R2 移植（`rmdir`/`rm` 语义）+ R1 复用（`.trash` 约定） | **AC-O2D**：非空无 `recursive` → 409 且无副作用；带 recursive → 整树进 `.trash` 可在 O15 列出恢复；`permanent=true` 不可恢复 |
| O2-E | 导出文件夹 zip；路径安全校验（拒绝 `..`、绝对路径、NUL） | R2 移植（`download-zip`）+ R1 复用（`normalizeRelativePath`） | **AC-O2E**：zip 解压内容一致；`../etc`、`/abs` → 400/403 |

#### O3 Note

| 格 | v1 能力 | 来源 | 验收标准 |
|---|---|---|---|
| O3-R | 整文件读取；note 元数据 JSON（frontmatter/tags/stat/links/backlinks/unresolvedLinks/content）；document map；目标读取（heading/block/frontmatter × content/marker/markerAndContent） | R1 复用 | **AC-O3R**：5 种读法均返回预期结构；缺失 404；3 篇互链笔记的 links/backlinks/unresolvedLinks 与实际一致 |
| O3-Q | 简单全文搜索（带上下文）；JsonLogic 结构化搜索（path/content/frontmatter/tags/stat/links/backlinks/unresolvedLinks） | R1 复用 | **AC-O3Q**：简单搜索命中带上下文；JsonLogic 按 frontmatter、tags、backlinks 条件分别返回预期集合 |
| O3-W | 创建/覆盖（PUT）、追加（POST）、结构化 patch（replace/prepend/append/delete/within/ifMatch/目标缺失创建/表格行/frontmatter） | R1 复用 | **AC-O3W**：创建/覆盖/追加读回一致；patch 各类操作与上游测试一致；`ifMatch` 不匹配 → 409 且文件不变 |
| O3-M | 移动/重命名/复制；移动后内部链接一致（与 O7-M 共用机制） | R1 复用 + 新（离线链接重写） | **AC-O3M**：MOVE/COPY 成功；冲突 409 除非 `allowOverwrite=true`；移动后引用者链接指向新路径（在线/离线均验） |
| O3-D | 删除：默认进 `.trash`（返回回收位置），`permanent=true` 硬删 | R1 复用 | **AC-O3D**：默认删除后原路径 404、`.trash` 可查；`permanent=true` 后 `.trash` 也无；删除不存在 → 404 |
| O3-E | 读取即导出（md/JSON/HTML）；YAML 校验；并发 `ifMatch` 校验 | R1 复用 | **AC-O3E**：非法 YAML frontmatter 写入 → 明确错误码且文件保持原内容；document map 返回 headings/blocks/frontmatterFields |

#### O4 Attachment（二进制文件）

| 格 | v1 能力 | 来源 | 验收标准 |
|---|---|---|---|
| O4-R | 读取二进制（REST 整文件）；MCP 二进制读（≤1 MiB，超限明确报错并提示走 REST）；stat | R1 复用 | **AC-O4R**：PNG/PDF 读回哈希一致；>1 MiB 经 MCP 返回明确错误与 REST 提示 |
| O4-Q | 按文件名/路径搜索（含扩展名） | R1 复用 | **AC-O4Q**：按文件名可命中附件 |
| O4-W | 写入二进制（REST PUT/POST；MCP ≤1 MiB） | R1 复用 | **AC-O4W**：写入后读回哈希一致 |
| O4-M | 移动/重命名/复制附件 | R1 复用 | **AC-O4M**：移动/复制后字节一致，原路径 404 |
| O4-D | 删除（默认 `.trash` / `permanent`） | R1 复用 | **AC-O4D**：默认进 `.trash`；`permanent=true` 硬删 |
| O4-E | MIME 识别；zip 导出包含附件 | R1 复用（`lib/mime.js`）+ R2 移植（zip） | **AC-O4E**：MIME 正确；vault/文件夹 zip 包含附件 |

#### O5 Property（frontmatter 属性）

| 格 | v1 能力 | 来源 | 验收标准 |
|---|---|---|---|
| O5-R | 读 note 的全部 frontmatter 键值；document map 列出字段名 | R1 复用 | **AC-O5R**：读回键值与类型正确；document map 列出字段名 |
| O5-Q | JsonLogic 按 `frontmatter.<key>` 查询 | R1 复用 | **AC-O5Q**：`frontmatter.status == "draft"` 查询命中预期笔记 |
| O5-W | 设置/更新（类型化 `value`：string/number/boolean/array/object）、追加单个属性；键冲突 → 409 | R1 复用（patch frontmatter，`FrontmatterKeyCollisionError`） | **AC-O5W**：写入各类型值读回类型一致；键冲突 409；追加后读回正确 |
| O5-D | 删除属性 | R1 复用 | **AC-O5D**：删除后该键消失，其余键不变 |
| O5-X | 属性类型定义读写（`.obsidian/types.json`） | 新（与 O11 设置读写共用机制） | **AC-O5X**：读写 `types.json` 一致；非法 JSON 拒绝 |
| O5-E | YAML 校验（非法值拒绝） | R1 复用（`lib/yaml.js`） | **AC-O5E**：非法 YAML 值被拒绝且文件不变 |
| O5-M | 属性重命名/全库迁移 | v2 | — |

#### O6 Tag

| 格 | v1 能力 | 来源 | 验收标准 |
|---|---|---|---|
| O6-R | 标签列表与计数（含层级父标签）；note tags（去重） | R1 复用（`/tags/`、note 元数据） | **AC-O6R**：`a/b/c` 使 `a`、`a/b` 计数正确；note tags 去重 |
| O6-Q | 按标签查询（JsonLogic `tags`） | R1 复用 | **AC-O6Q**：按标签查询返回所有带该标签的笔记 |
| O6-W | 添加/移除标签（位置：`frontmatter` / `inline` / `both`），幂等 | C 移植（`obsidian_manage_tags` 语义）+ R1 复用（patch 原语） | **AC-O6W**：三种位置分别增删后读回正确；重复添加不重复；非法标签被拒绝 |
| O6-D | 移除标签 | 同 O6-W | **AC-O6W**（同上） |
| O6-E | 标签统计导出 | R1 复用 | **AC-O6E**：`/tags/` 统计可导出 JSON/CSV |
| O6-M | 标签重命名/合并 | v2 | — |

#### O7 Link / Graph

| 格 | v1 能力 | 来源 | 验收标准 |
|---|---|---|---|
| O7-R | 读取 links、backlinks、unresolvedLinks；标题/块引用（document map + 目标读取） | R1 复用 | **AC-O7R**：A→B、C→B 加一处断链：B.backlinks=[A,C]、A.links=[B]、unresolvedLinks 含断链 |
| O7-Q | JsonLogic 按 links/backlinks 查询；图遍历（neighbors/traverse/path/statistics/tag-traverse） | R1 复用 + A 移植（graph 工具） | **AC-O7Q**：按 backlinks 过滤返回预期；图遍历结果与测试图结构一致 |
| O7-W | 经 patch 插入/更新/删除链接；离线批量链接重写 | R1 复用 + 新（离线重写，与 O2-M/O3-M 共用） | **AC-O7W**：插入 `[[B]]` 后 links 含 B；删除后 backlinks 移除；离线移动后旧路径引用被改写 |
| O7-M | 移动/重命名时链接一致性（在线 `fileManager.renameFile`；离线重写；`allowBrokenLinks=true` 才允许断链） | R1 复用 + 新 | **AC-O7M**：在线/离线移动后 backlinks 无断链；显式 `allowBrokenLinks=true` 时返回告警 |
| O7-D | 删除链接（patch）；删除笔记后悬空链接可见 | R1 复用 | **AC-O7D**：删除链接后 backlinks 更新；删除笔记后其入链进入 unresolvedLinks |
| O7-E | 断链检查（输出 unresolvedLinks 清单） | R1 复用 | **AC-O7E**：断链检查输出未解析链接清单 |

#### O8 Canvas

| 格 | v1 能力 | 来源 | 验收标准 |
|---|---|---|---|
| O8-R | 读取 `.canvas`（JSON 文本） | R1 复用 | **AC-O8R**：读取返回原文，内容一致 |
| O8-W | 创建/覆盖 `.canvas`；JSON 合法性校验 | R1 复用 + 新（校验） | **AC-O8W**：合法写入成功；非法 JSON 被拒绝且不覆盖旧文件 |
| O8-M | 移动/复制 `.canvas` | R1 复用 | **AC-O8M**：移动/复制后内容一致，原路径 404 |
| O8-D | 删除 `.canvas`（`.trash` / permanent） | R1 复用 | **AC-O8D**：默认进 `.trash`；`permanent=true` 硬删 |
| O8-E | JSON Canvas 结构校验（`nodes`/`edges`） | 新 | **AC-O8E**：校验返回节点/边计数与非法字段说明 |
| O8-Q | 节点/边语义查询与编辑 | v2（候选来源 `guanweiqiang/obsidian-canvas-mcp` ★1、无许可证，不成熟） | — |

#### O9 Base（Obsidian Bases）

| 格 | v1 能力 | 来源 | 验收标准 |
|---|---|---|---|
| O9-R | 列出 bases（路径、名称、视图名）；读取/解析 `.base` YAML；文件级读取 | A 移植（`BasesAPI.listBases/readBase`）+ R1 复用 | **AC-O9R**：`bases list` 返回路径与视图名；`readBase` 返回解析后的 YAML |
| O9-Q | 按视图查询（行集与列） | A 移植（`queryBase`） | **AC-O9Q**：对含 3 条记录的 base 查询返回预期行集与列；与 Obsidian 打开同一视图抽样一致 |
| O9-W | 创建 `.base`（YAML 校验）；更新走文件级原语 | A 移植（`createBase`）+ R1 复用 | **AC-O9W**：创建后可被 list/query；非法 YAML 拒绝；引用不存在的属性给出明确告警 |
| O9-M | 移动/复制 `.base` | R1 复用 | **AC-O9M**：与文件一致 |
| O9-D | 删除 `.base` | R1 复用 | **AC-O9D**：与文件一致 |
| O9-E | 导出 CSV/JSON/Markdown；YAML 引用校验 | A 移植（`exportBase`） | **AC-O9E**：CSV 可解析且行数一致；JSON/MD 与查询结果一致 |
| O9-X | `view`/`evaluate` 与视图写回 | v2（表达式求值风险；A 用 ADR-201 专门处理求值沙箱，仍不纳入 v1） | — |

#### O10 Dataview

| 格 | v1 能力 | 来源 | 验收标准 |
|---|---|---|---|
| O10-R | 检测 Dataview 安装/启用/API 可用 | A 移植（`plugin-detector.ts`） | **AC-O10R**：启用时 `hasApi=true`；未安装/未启用返回 `PLUGIN_NOT_ENABLED` 类错误 |
| O10-Q | 执行 DQL 查询并返回结果 | A 移植（`dataview-tool.ts`，`app.plugins.plugins.dataview.api.query`） | **AC-O10Q**：LIST/TABLE 查询返回预期行；无结果返回空集而非错误 |
| O10-E | 查询结果格式化（表格/列表/JSON） | A 移植 | **AC-O10E**：JSON 输出与 Obsidian 中结果抽样一致 |

#### O11 Obsidian Plugin

| 格 | v1 能力 | 来源 | 验收标准 |
|---|---|---|---|
| O11-R | 插件清单：id、名称、版本、启用状态、hasApi（含核心插件） | A 移植（`plugin-detector.ts`：`app.plugins.enabledPlugins/manifests/plugins`） | **AC-O11R**：列表含全部已安装/启用插件；抽查 3 个与 Obsidian 设置界面一致；Dataview 的 hasApi 正确 |
| O11-W | 启用/停用插件（持久化到 `community-plugins.json` 或 Obsidian API）；读写插件设置 `data.json`（写前备份）；读写核心配置白名单（`community-plugins.json`、`core-plugins.json`、`appearance.json`、`types.json`） | 新（检索证据见 §12 C10；Obsidian `app.plugins` 内部 API） | **AC-O11W**：启用/停用后 `plugins list` 与 `community-plugins.json` 一致，重启保持；写 `data.json` 一个键读回一致并生成备份；非法 JSON、未知插件、非白名单 `.obsidian` 文件被拒绝且原文件不变；生效时机按 Q7 回报 |
| O11-E | 设置备份/恢复；JSON 校验 | 新 | **AC-O11E**：用备份恢复后与备份前逐字节一致 |
| O11-X | 安装/卸载/更新插件 | v2（市场来源 + 执行任意插件代码风险） | — |
| O11-M/D | — | — | — |

#### O12 Command

| 格 | v1 能力 | 来源 | 验收标准 |
|---|---|---|---|
| O12-R | 列出 Obsidian 命令（id+name，tab 在线） | R1 复用 | **AC-O12R**：在线返回命令列表；离线返回明确错误码（非 500） |
| O12-X | 执行命令：白名单 + 只读门；交互型命令检测 | R1 复用 + A 移植（三重门、`awaitingUserInteraction`） | **AC-O12X**：白名单内成功；白名单外拒绝（错误码明确）；只读模式拒绝；弹窗命令返回 `awaitingUserInteraction=true` |

#### O13 Plugin API / Extension

| 格 | v1 能力 | 来源 | 验收标准 |
|---|---|---|---|
| O13-R | 扩展摘要（已注册扩展的路由与 MCP 工具）；插件 hasApi | R1 复用（根状态 `apiExtensions`）+ A 移植 | **AC-O13R**：测试扩展注册后 `apiExtensions` 列出它、`plugins list` hasApi=true |
| O13-Q | MCP `tools/list` 合并内置工具与扩展工具 | R1 复用 | **AC-O13Q**：`tools/list` 含扩展注册的工具 |
| O13-X | 扩展路由调用；扩展 MCP 工具调用；Dataview 适配器经统一原语调用；适配器协议（注册/枚举/能力自述） | R1 复用 + A 移植（Dataview）+ 新（适配器协议） | **AC-O13X**：测试扩展经 REST 与 MCP 调用成功；未注册路径 404；Dataview 适配器调用成功；API 表面无任意 eval 入口 |
| O13-E | 能力自述（适配器/扩展可枚举） | 新 | **AC-O13E**：能力清单含名称、来源插件、支持的操作 |

#### O14 Ignis Server

| 格 | v1 能力 | 来源 | 验收标准 |
|---|---|---|---|
| O14-R | 读取服务器设置（R2 白名单键，脱敏）；列出服务器插件（含启用 vault） | R2 移植（`/api/settings`、`/api/plugins` 语义收进插件鉴权面） | **AC-O14R**：读取返回白名单键（无密钥字段）；服务器插件列表与 Ignis 一致 |
| O14-W | 更新允许的服务器设置键（`proxyMode`、`tabTitle`、缓存/大小限制、`proxyAllowlist`、`directFetchHosts`、`trustedVaults`、`ignoreRules`）；服务器插件按 vault 启用/停用 | R2 移植（`settings.js` validate 语义、`plugins.js`） | **AC-O14W**：修改 `tabTitle`/`writeCoalesceMs` 后读回生效；启用/停用服务器插件后列表反映变化 |
| O14-E | 设置值校验（非法值 400，不生效） | R2 移植 | **AC-O14E**：负数、越界、非法枚举被拒绝且不生效 |
| O14-X | `/api/exec`、`/api/proxy` | 不纳入（Ignis 文档标注 experimental unsafe、默认关闭；安全红线） | **AC-O14X**（负向）：插件 API 表面不存在 `/api/exec`、`/api/proxy` 代理入口（调用 404；评审确认） |

#### O15 Trash

| 格 | v1 能力 | 来源 | 验收标准 |
|---|---|---|---|
| O15-R | 列出 `.trash` 条目（原路径、回收路径、大小、时间） | 新（R1 目录/元数据 + R2 文档约定「deleted files go to `.trash`」） | **AC-O15R**：删除一个文件后，回收站列表返回原路径与回收路径 |
| O15-Q | 按原路径查找回收项 | 新 | **AC-O15Q**：按原路径可查到对应回收项 |
| O15-D | 恢复（移回原路径，冲突处理）；清空/永久删除回收站（需确认） | 新（组合 R1 move/mkdir；清空需 `confirm`） | **AC-O15D**：恢复后回原路径且内容一致；原路径已存在 → 409 或 `overwrite=true`；清空无 `confirm` 拒绝，带确认后条目消失且不可恢复 |
| O15-E | 回收站清单导出 | 新 | **AC-O15E**：清单可导出 JSON |

#### O16 UI 状态 / 工作区

| 格 | v1 能力 | 来源 | 验收标准 |
|---|---|---|---|
| O16-R | 活动文件路径；Markdown 渲染为 HTML（在线渲染；离线 fallback 或明确错误） | R1 复用 | **AC-O16R**：在线返回活动文件路径与合法 HTML；离线明确错误 |
| O16-X | 打开文件（`/open/{path}`，`newLeaf`） | R1 复用 | **AC-O16X**：在线打开后活动文件变为该路径；离线错误 |
| O16-M | 已保存工作区（`?workspace=`） | v2（无来源 API） | — |

## 9. 覆盖矩阵 B：扩展入口（Extension entries）

**扩展方式分两层**：Multica skill 组合「操作原语」表达流程；插件侧扩展入口让新的插件能力进入同一套原语。核心代码不写死任何具体流程或第三方插件。

| ID | 扩展入口 | 职责 | 接入方式 | 来源 | v1 |
|---|---|---|---|---|---|
| E1 | **Multica skill** | 组合矩阵原语形成流程、模板、领域知识；不新增隐藏 API | `multica skill` 创建/导入并挂到 agent；`$` 临时挂载 | R3 复用（`cmd_skill.go`、docs/skills.zh） | 必须 |
| E2 | **插件适配器（Adapter）** | 把第三方 Obsidian 插件 API 映射为统一对象操作 | 插件内注册适配器（协议新建）；v1 内置 Dataview 适配器 | A 移植（Dataview）+ 新（协议） | 必须（1 个）+ 按需 |
| E3 | **扩展注册（ExtensionBridge）** | 第三方插件经 `getPublicApi(manifest)` 注册 HTTP 路由与 MCP 工具，自动进入统一入口 | companion 插件 API；R1 `extensions.js` | R1 复用 | 必须 |
| E4 | **Obsidian 命令** | 调起 Obsidian 内置/插件命令 | `commands list/execute` + 白名单 | R1 复用 + A 移植 | 必须 |
| E5 | **MCP 客户端入口** | 插件 `/mcp/` 作为 workspace MCP 挂给 Multica agent | `multica workspace mcp` / `agent mcp add` | R1 复用 + R3 复用 | 必须 |
| E6 | **Multica autopilot** | 定时/Webhook 触发小队执行 Runbook（引用 skill） | `multica autopilot create/trigger/runs` | R3 复用 | 必须（1 个示例） |
| E7 | **Ignis server-plugin 契约** | 本插件以 `/api/ext/local-rest-api` 挂载并按 vault 启停；新能力遵循同一契约 | Ignis plugin-system（`plugin-config.json`、`ctx`） | R2 消费 + R1 复用 | 必须 |
| E8 | **禁止入口** | 任意 JS eval；`/api/exec`、`/api/proxy` 代理 | 不提供 | — | 必须为负向 |

**验收标准**

- **AC-E1**：导入一个新 skill 并挂到小队后，零代码改动（`git diff` 为空）完成一项新任务；`multica skill list` 可见；核心 skill 不含用户/vault 硬编码。
- **AC-E2**：新增适配器只需注册、不改核心操作路由，经统一原语暴露并计入能力自述；v1 至少 Dataview 适配器通过。
- **AC-E3**：测试扩展 `getPublicApi` 注册后，路由与 MCP 工具均可见可调（同 AC-O13X）。
- **AC-E4**：同 AC-O12X。
- **AC-E5**：按 README 把插件 `/mcp/` 配为 workspace MCP 并挂到 agent；agent 运行时 `tools/list` 可见且至少一次调用成功。
- **AC-E6**：创建 autopilot → `trigger` 立即运行 → `autopilot runs` 成功且有结果；依赖缺失时错误可见、不静默失败。
- **AC-E7**：插件在真实 Ignis 上经 `/api/ext/local-rest-api` 挂载并按 vault 启停；上游 `tests/`（8 个文件）全部通过。
- **AC-E8**：插件 API 表面不存在任意 eval 或 `/api/exec`、`/api/proxy` 代理；代码评审确认。

**横切约束验收**

- **AC-G1**：验收运行后，运行/网络日志中直连 `/api/fs`、`/api/vault`、`/api/settings`、`/api/plugins`、`/api/exec` 的写调用 = 0；所有写操作在审计日志可查。
- **AC-G2**：对核心代码与核心 skill 搜索测试用 vault 名/目录名/用户名 → 0 命中；新增业务用法只新增 skill（`git diff` 为空）。
- **AC-G3**：`docs/research/source-map.md` 与 §8 矩阵逐格一致；抽查 3 个 ref 可解析；许可证与源仓库 LICENSE 一致；每个「新建」格附 ≥2 个检索链接与理由。
- **AC-G4**：只读模式拒绝所有写；禁止/未允许路径被拒绝；破坏性操作无确认被拒绝；审计日志不含正文与密钥、可导出；secret scan 0 命中。
- **AC-G5**：上游 `tests/` 全部通过（8 个测试文件）。
- **AC-G6**：每个 v1 矩阵格在验收报告中有独立记录（通过/失败 + 证据）。
- **AC-G7**：新增测试用 skill 与测试用扩展插件（不改核心代码）均能经统一入口生效。

## 10. 验收汇总（可测性一览）

| 区域 | AC 编号 |
|---|---|
| Vault | AC-O1R, AC-O1W, AC-O1M, AC-O1D, AC-O1X, AC-O1E |
| Folder | AC-O2R, AC-O2Q, AC-O2W, AC-O2M, AC-O2D, AC-O2E |
| Note | AC-O3R, AC-O3Q, AC-O3W, AC-O3M, AC-O3D, AC-O3E |
| Attachment | AC-O4R, AC-O4Q, AC-O4W, AC-O4M, AC-O4D, AC-O4E |
| Property | AC-O5R, AC-O5Q, AC-O5W, AC-O5D, AC-O5X, AC-O5E |
| Tag | AC-O6R, AC-O6Q, AC-O6W, AC-O6E |
| Link / Graph | AC-O7R, AC-O7Q, AC-O7W, AC-O7M, AC-O7D, AC-O7E |
| Canvas | AC-O8R, AC-O8W, AC-O8M, AC-O8D, AC-O8E |
| Base | AC-O9R, AC-O9Q, AC-O9W, AC-O9M, AC-O9D, AC-O9E |
| Dataview | AC-O10R, AC-O10Q, AC-O10E |
| Obsidian Plugin | AC-O11R, AC-O11W, AC-O11E |
| Command | AC-O12R, AC-O12X |
| Plugin API / Extension | AC-O13R, AC-O13Q, AC-O13X, AC-O13E |
| Ignis Server | AC-O14R, AC-O14W, AC-O14E, AC-O14X（负向） |
| Trash | AC-O15R, AC-O15Q, AC-O15D, AC-O15E |
| UI / Workspace | AC-O16R, AC-O16X |
| 扩展入口 | AC-E1 … AC-E8 |
| 通用性与安全 | AC-G1 … AC-G7 |

## 11. 用法示例（非需求）

以下仅是**组合矩阵原语**的示例，不是需求包；任何新用法同理，只写新 skill，不改核心。每个示例标注它组合的矩阵格。

| 示例 | 组合的矩阵格 | 载体 |
|---|---|---|
| 初始化 vault 与目录组织（按用户给的目录结构、模板建文件夹与笔记，dry-run + 回滚） | O1-R, O2-W, O2-R, O3-W, O5-W, O15-D | skill `vault-init` |
| 模板化建笔记（读模板 → 创建 → 填属性） | O3-R, O3-W, O5-W | skill `ignis-operations` |
| 整理/重构笔记（查链接 → 移动 → 链接一致 → 断链检查） | O7-Q, O3-M, O7-M, O7-E | skill |
| 数据库报表（Bases 查询/导出；Dataview 查询） | O9-Q, O9-E, O10-Q | skill |
| 配置插件并调用插件 API | O11-R, O11-W, O13-X, O12-X | skill + 适配器 |
| 周期巡检（cron autopilot → 断链检查、回收站检查、报告） | E6, O7-E, O15-R, O15-E | autopilot + skill |
| 新能力 = 新 skill（如「周报生成」「标签清理」） | 任意矩阵格组合 | 仅新增 skill |

## 12. 能力溯源表（source map；构建期迁至 `docs/research/source-map.md`）

核实时间：2026-12-27，经 `gh api` 读取。固定 ref 为当日默认分支 HEAD 或发布 tag。

| ID | 能力 | 源仓库 @ ref | 关系 | 许可证 | 证据 |
|---|---|---|---|---|---|
| C1 | REST/MCP 插件基线：`/api/ext/local-rest-api`、`/vault/*`、`/active/*`、`/tags/`、`/commands/`、`/search/*`、`/open/*`、`/openapi.yaml`、18 个 MCP 工具、多 vault 路由、patch/document map、note 元数据（含 links/backlinks/unresolvedLinks）、浏览器桥接、ExtensionBridge | `Sxin0v0/obsidian-ignis-rest-api` @ `a0e793f`（= v1.0.0） | 复用 | MIT | `server-plugin/lib/{routes,mcp,service,vault,search,markdown,extensions}.js`、`obsidian/dist/obsidian-local-rest-api.js`、`tests/`（8 文件） |
| C2 | 上游 REST/MCP 契约与工具命名 | `coddingtonbear/obsidian-local-rest-api` @ `ef36bf3` | 复用（经 C1 移植） | MIT | C1 README「上游兼容目标 5.1.x」 |
| C3 | Ignis 运行时、server-plugin 宿主与服务器 API：`/api/fs/*`、`/api/vault/{list,info,refresh,create,rename,remove}`、`/api/settings`、`/api/plugins`、`/api/exec`、`/api/proxy` | `Nystik-gh/ignis` @ `10ad585` | 消费接口 + 移植语义（不复制代码） | AGPL-3.0 | `apps/ignis-server/server/routes/{fs,vault,settings,plugins,exec}.js`、`plugin-system/manager.js`、`docs/server/command-execution.md`、`docs/using/limitations.md` |
| C4 | 文件夹语义（mkdir/rename/rm/recursive；重命名链接更新） | `Nystik-gh/ignis` `routes/fs.js` 语义 + Obsidian `fileManager.renameFile`（R1 companion 已用） | 移植（语义重写） | 仅语义借鉴 | 见 O2 |
| C5 | Bases 语义操作（list/read/create/query/export） | `aaronsb/obsidian-mcp-plugin` @ `df5655b` | 移植 | MIT | `src/utils/bases-api.ts`、`docs/bases-mcp-reference.md` |
| C6 | Dataview 查询（`app.plugins.plugins.dataview.api.query`） | `aaronsb/obsidian-mcp-plugin` @ `df5655b` | 移植 | MIT | `src/tools/dataview-tool.ts`、`src/utils/plugin-detector.ts` |
| C7 | 插件检测（enabled/manifests/plugins）与安全门（只读、路径排除、命令白名单、工具可见性、交互检测） | `aaronsb/obsidian-mcp-plugin` @ `df5655b` | 移植 | MIT | `src/utils/plugin-detector.ts`、`docs/tools/system.md` |
| C8 | 图遍历（neighbors/traverse/path/statistics/tag-traverse/backlinks） | `aaronsb/obsidian-mcp-plugin` @ `df5655b` | 移植 | MIT | `docs/tools/graph.md`、`src/tools/graph-search-*.ts` |
| C9 | 标签增删（frontmatter/inline/both）、路径前缀搜索、路径策略参考 | `cyanheads/obsidian-mcp-server` @ `98f57ce` | 移植/借鉴 | Apache-2.0 | README「Capability reference」（`obsidian_manage_tags`、`obsidian_manage_frontmatter`、`Path policy`） |
| C10 | 插件设置通用读写（`.obsidian/plugins/<id>/data.json`、`community-plugins.json`、`core-plugins.json`、`appearance.json`、`types.json`） | 无可用来源 | **新建** | — | 检索记录：`obsidian plugin settings mcp` 0 条、`obsidian plugin settings data.json` 0 条；`aaronsb` 的 `src/plugin-settings.ts` 只读写自身插件设置，非通用方案 |
| C11 | 回收站（`.trash` 列出/查找/恢复/清空） | 无可用来源 | **新建** | — | 检索记录：`obsidian mcp trash restore` 0 条；语义依据 `Nystik-gh/ignis` 文档「deleted files go to `.trash`」与 R1 删除实现 |
| C12 | 离线链接重写（移动/重命名后服务端改写引用） | 无可用来源 | **新建** | — | 检索记录：`obsidian link rewrite rename` 0 条；在线路径复用 R1 companion `fileManager.renameFile` |
| C13 | 通用小队模板、`ignis-operations`/`vault-init` skills、适配器协议、审计日志 | 无可用来源 | **新建** | — | 检索记录：`ignis multica` 0 条、`obsidian multica agent` 0 条；审计策略模型借鉴 C7/C9 |
| C14 | Multica 小队/技能/MCP/自动化编排 | `multica-ai/multica` @ `568ef1a` | 复用（平台能力，不复制代码） | Apache-2.0 + 附加条件 | `server/cmd/multica/{cmd_squad,cmd_skill,cmd_autopilot,cmd_agent,cmd_agent_mcp}.go`；`apps/docs/content/docs/{skills,squads,autopilots,multica-mcp}.zh.mdx` |
| C15 | Canvas 语义编辑候选（未采用） | `guanweiqiang/obsidian-canvas-mcp`（★1，无许可证） | 拒绝 | — | 不成熟、无许可证；O8-Q 列 v2 |

> 许可证备注：`Nystik-gh/ignis` 为 AGPL-3.0——本仓库只以运行时/用户身份消费其 HTTP 与 server-plugin 接口、借鉴语义，不复制源码；`multica-ai/multica` 为 Apache-2.0 加附加条件（`server/ee`、`packages/ee` 另有条款），只通过 CLI/API 使用，不复制代码。

## 13. 开放问题与默认假设（Open questions）

每条带**默认假设**：Operator 不回复时按默认推进；回复后以回复为准。

| # | 问题 | 默认假设 | Owner | 何时定 |
|---|---|---|---|---|
| Q1 | 「完整操作面」的边界是否包含 Ignis 服务器管理面？ | 包含 **Vault 生命周期（创建/重命名/删除/刷新/导出）、服务器设置读写（白名单键）、服务器插件按 vault 启停**，全部以移植方式收进插件鉴权入口；**不包含** `/api/exec`、`/api/proxy`（安全红线） | Operator | 接受本 PRD 时 |
| Q2 | 「数据库」指什么？ | Obsidian 核心 Bases（`.base`）+ Dataview（已安装且启用时） | Operator | 接受本 PRD 时 |
| Q3 | 目标 Ignis 的访问方式（URL/HTTPS/反代/多 vault/浏览器 tab 状态）？ | 支持多 vault；经 HTTPS 反代访问；REST/MCP 用插件 Bearer Token；浏览器 tab 在线时增强（命令、活动文件、链接更新、渲染），离线时核心文件操作仍可用，依赖 tab 的操作返回明确错误码 | Operator / 部署方 | 验收环境准备时 |
| Q4 | 二开插件的代码放哪：本仓库内 fork 还是独立仓库？ | 本仓库 `plugins/obsidian-ignis-rest-api/` 下 fork，保留上游 LICENSE 与署名；上游升级手动同步 | @void（建议） | 架构设计时 |
| Q5 | 插件 API Key 如何交付给小队运行时？ | 走 Multica 的 agent 环境变量/密钥机制注入 MCP 配置与运行时（具体绑定由 @void 核实）；不入库、不入 skill 文本 | @void / @valve | 架构设计时 |
| Q6 | 多小队并发写同一 vault 的冲突策略？ | v1 单小队；patch 复用 `ifMatch`；其余写 last-write-wins + 审计；通用 ETag/If-Match 列 v2 | @valve | API 契约时 |
| Q7 | 写入插件设置 `data.json` / 核心配置后如何生效？ | 写入后需重载插件或重启 Ignis 才生效；v1 保证文件一致并明确回报「需重载」，不自动重启 Ignis | @valve | API 契约时 |
| Q8 | 是否支持 Obsidian 桌面版（非 Ignis）？ | 否，仅 Ignis Server Plugin | Operator | 接受本 PRD 时 |
| Q9 | 文档与界面语言？ | PRD 与上手文档中文为主；代码、标识、API 契约英文 | @quill | 文档阶段 |
| Q10 | `.obsidian/` 内哪些文件属于可写白名单？ | v1 白名单：`community-plugins.json`、`core-plugins.json`、`appearance.json`、`types.json`、`plugins/<id>/data.json`；其他文件默认拒绝，按需增补白名单 | @valve | API 契约时 |
| Q11 | Vault 删除的默认策略？ | 默认禁用（`allowVaultDelete=false`）；开启后必须 `confirm=<vault 名>` 并写审计；不可恢复已明示 | Operator | 接受本 PRD 时 |
| Q12 | 插件安装/卸载/更新是否在 v1？ | 否，v2（市场来源 + 执行任意插件代码风险） | Operator | 接受本 PRD 时 |

## 14. 终止条件（Kill criteria）

- **K1**：Operator 接受本 PRD 后，若 2 周内无法在真实 Ignis 上通过 R1 基线格（O3/O4/O12/O13/O16 的复用格 + 上游测试），终止二开路线，保留调研记录重新评估。（工期以 @trigger 排期为准，此处只定义「该停」的条件。）
- **K2**：Operator 接受后 30 天内，小队在真实 vault 上完成的有效操作任务 < 3 次，则不再投入 v2；插件与 skills 作为工具库保留。
- **K3**：任一验收/试用中发生一次由小队操作导致、且无法从 `.trash` 或备份恢复的数据丢失 → 立即停用写操作能力，退回只读，重新做安全设计评审。
- **K4**：两个不同用法示例中任一个需要改核心代码才能完成（而不是新增 skill）→ 判定「未做到不按场景固化」，回退重新设计原语/扩展入口。

## 15. Definition of Ready 检查

- [x] 问题与证据经得起一轮推敲（Operator 原话 + 退回意见；源仓库事实已用源码核实并标注 verified/assumed）
- [x] 每条需求有可观测、可测试的验收标准（§8–§10：73 个 v1 矩阵格对应 72 个 v1 AC〔O6-D 与 O6-W 共用 AC-O6W〕+ 负向 AC-O14X；E1–E8 扩展入口；G1–G7 横切约束）
- [x] 成功指标 + 护栏已命名，埋点方式已写明（§4）
- [x] 非目标存在且非空（§5）
- [x] 设计依赖已识别：v1 不新增用户界面，无需 @doop/@sigma 先行；架构与 API 契约由 @void/@valve 在 Operator 接受后先行（含 Q4–Q7、Q10）

**下一步（Operator 接受后）**：@void 出架构与接口契约（含插件 fork 形态、适配器协议、MCP/密钥绑定、冲突策略）→ @index 记录 ADR/RFC（如判定为架构显著变更）→ @valve 定义插件 API 契约（contract-first）→ 按 §6 的里程碑顺序拆分子任务施工。
