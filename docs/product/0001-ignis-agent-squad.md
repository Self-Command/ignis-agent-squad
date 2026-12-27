# Ignis Agent Squad — 需求规格说明书（PRD）

Status: Draft
Owner: @wire · Date: 2026-12-27 · Issue: DEV-147
Repo: https://github.com/Self-Command/ignis-agent-squad

---

## 1. 问题（Problem）

Operator 自托管了一台 Ignis（在浏览器里运行 Obsidian 的服务器，vault 保存在服务器磁盘上），同时在 Multica 工作区里运行一支 agent 小队。今天想把「整理我的 vault、按我的要求建目录、改某个插件的设置、定期巡检笔记」这类事情交给小队，做不到，因为中间缺一层：

- Ignis 只提供浏览器里的 Obsidian 界面给「人」用；它自带的服务器 API（`/api/fs`、`/api/vault`、`/api/settings`、`/api/plugins`、`/api/exec`）是管理面，没有 Obsidian 对象语义（不认笔记元数据、命令、插件 API），而且没有内置鉴权，不能当 agent 的日常入口。
- `obsidian-ignis-rest-api` 插件已经把 Obsidian 的 REST/MCP 能力搬进了 Ignis，但它是 1.0.0 的单插件形态：没有文件夹级操作、没有插件设置读写、没有 Bases/Dataview 数据库语义、没有插件 API 的通用调用入口，也没有给 Multica 小队用的封装。
- Multica 有 agent、小队、skill、自动化、MCP、issue 这些积木，但没有 Ignis 的连接配置，也没有可复用的运维小队模板。

结果是：用户每一次 vault 操作、每一次插件配置、每一次例行维护，都要人手动在浏览器里点，或者临时写脚本直连没有鉴权的 Ignis 管理面——不可复用、不可审计、不可交给小队。

## 2. 证据（Evidence）

| 类型 | 内容 |
|---|---|
| reported（一手需求） | Operator 在 DEV-147 的原话：「二开 obsidian-ignis-rest-api 插件让 multica agent 小队通过它暴露出来的 ignis 能力作为入口……帮助用户的 ignis 构建好初始化的仓库，根据用户需求构建出文件夹组织……增删查改 obsidian 的文件夹、笔记、数据库等所有对象。还可以给用户配置插件的设置和调用插件暴露的 api 完成所有用户可以完成的工作。这个项目做成通用项目，通用的 multica agent 小队。后续功能可以通过给小队加入对应的技能添加……所有功能不能写死……第一原则是调研 GitHub 仓库……先给我明确需求。」 |
| verified（源码核实，2026-12-27 经 GitHub API 读取） | `Sxin0v0/obsidian-ignis-rest-api` v1.0.0（MIT，main = `a0e793f`）：挂载 `/api/ext/local-rest-api`，提供 `/vault/*`、`/active/*`、`/tags/`、`/commands/`、`/search/`、`/open/*`、`/openapi.yaml`，`/mcp/` 共 18 个工具，浏览器桥接（活动文件、命令、渲染、元数据、扩展路由/MCP 工具）；`tests/` 含 8 个测试文件。**缺口**：无文件夹建/改名/删接口；无插件设置接口；无 Bases/Dataview 语义；无通用插件 API 调用（仅 `getPublicApi` 扩展注册）；`/vaults` 只读。 |
| verified（源码核实） | `Nystik-gh/ignis`（AGPL-3.0，main = `10ad585`）：服务器 API 有 `/api/fs/{stat,readFile,writeFile,appendFile,mkdir,rename,copyFile,unlink,rmdir,rm,access,utimes,batch-read,tree,download,download-zip}`、`/api/vault/{list,info,refresh,create,rename,remove}`、`/api/settings`（GET/POST）、`/api/plugins`（列表、启用/停用服务器插件）、`/api/exec`；server-plugin 挂在 `/api/ext/:pluginId`。README 明确「no built-in auth」；README Features 列出支持 Obsidian 核心能力含 **bases**；`plugin-compatibility.md`：依赖 Node 原生模块/`child_process` 的插件受限或需要命令执行。 |
| verified（源码核实） | `multica-ai/multica`（Apache-2.0 + 附加条件，main = `568ef1a`）：CLI 与文档提供 `agent`（含 `skills`、`mcp`、`env`）、`squad`（create/member/set-role/export）、`skill`（create/import/update/files）、`autopilot`（create/trigger/runs/trigger-add）、`workspace mcp`、`issue`、`doc`、`project`、`repo checkout`；文档覆盖小队路由、SKILL.md、自动化 Runbook、MCP（Streamable HTTP）。 |
| verified（源码核实，候选来源） | `aaronsb/obsidian-mcp-plugin`（MIT，main = `df5655b`，★473）：Bases API（`src/utils/bases-api.ts`：list/read/create/query/export）、Dataview 插件 API 适配（`src/tools/dataview-tool.ts`）、插件检测（`src/utils/plugin-detector.ts`）、安全门（只读模式、路径排除、命令白名单、工具可见性，见 `docs/tools/system.md`）。`cyanheads/obsidian-mcp-server`（Apache-2.0，main = `98f57ce`，★734）：基于 Obsidian Local REST API 的 MCP 工具面与路径策略（README「Path policy」）。上游 `coddingtonbear/obsidian-local-rest-api`（MIT，main = `ef36bf3`，★3,326）。 |
| assumed（无数据，需试用验证） | 使用频率与用户规模：目前只有 Operator 一名用户、一个 Ignis 实例；无任何分析数据或历史工单。「每周若干次 vault 操作」是假设，不是测量值。 |

## 3. 用户（Users）

- **主要用户（v1）**：Operator——自托管 Ignis + 自建 Multica 工作区的单人或小团队负责人。他们用自然语言在 Multica issue / 对话里提需求，由小队通过插件 API 落到 Ignis。
- **次要用户（v1 即交付物）**：其他部署同一套通用模板的 Ignis 自托管者（按 README 复制小队模板 + 插件 + skills）。
- **明确不服务**：Obsidian 桌面版用户（本地 REST 插件路径）、Obsidian Sync 云端用户、需要多租户 SaaS/计费/用户体系的人、需要一套新的前端 UI 的人（界面仍然是 Ignis/Obsidian）。

## 4. 成功指标与护栏（Success metric + guardrail）

基线均为 **0**（项目尚未上线，无任何自动化运维任务）。指标在验收与试用期即可埋点：验收报告、插件审计日志、Multica issue/运行记录。

**成功指标**

| # | 指标 | 基线 → 目标 | 埋点方式 |
|---|---|---|---|
| S1 | v1 验收场景通过率（§7 中全部 AC） | 0% → 100% 通过（首轮 ≥85% 可接受，修复后 100%） | 验收报告逐条记录命令输出 / 读回校验 / 审计日志行 |
| S2 | 真实使用：Operator 接受后 2 周内，由小队完成的真实 vault 操作任务数 | 0 → ≥3 次，其中 ≥1 次零代码改动（只加 skill 或只用自然语言 issue） | Multica issue 与运行记录 |
| S3 | 新部署上手时间：从按 README 开始到小队完成第一次成功的插件 API 写入 | 不可完成 → ≤30 分钟（计时记录） | 上手演练记录 |

**护栏（与成功指标成对，防止刷指标）**

- **G1 唯一入口**：绕过插件直接写 Ignis 管理面 API（`/api/fs`、`/api/vault`、`/api/settings`、`/api/plugins`、`/api/exec`）或宿主文件系统的写操作 = **0**（审计日志与运行日志核对）。
- **G2 数据丢失**：由小队操作导致、且无法从 `.trash` 恢复的数据丢失 = **0**；破坏性操作（永久删除、覆盖、移动、改 `.obsidian` 配置）默认被拒绝，需显式确认参数。
- **G3 密钥**：仓库、skill、issue 评论、日志中出现的真实 API Key = **0**（secret scan + 日志抽查）。
- **G4 不靠关安全门刷通过率**：上游插件测试通过率必须保持 100%；只读模式与路径策略的拒绝用例通过率必须 100%。

## 5. 非目标（Non-goals）

- **不改 Ignis 上游源码**（不 fork Ignis）。需要 Ignis 缺失的能力时，优先在插件内实现；确属 Ignis 缺陷的走上游 issue 或记录为已知限制。
- **不创建/重命名/删除 Ignis vault 实例**（v1 范围是已启用 vault 内的内容与设置；见 Q1 默认假设）。
- **不新建 Obsidian 前端或管理面板 UI**。用户界面仍是 Ignis/Obsidian 与 Multica；v1 不新增面向终端用户的页面。
- **不实现同步、部署、备份基础设施**（假设 Ignis 与 Multica 已由用户部署并可达）。
- **不做多租户 SaaS、计费、独立 RBAC**；权限沿用 Multica 与 Ignis 反向代理既有机制。
- **不支持 Obsidian 桌面版的 `obsidian-local-rest-api` 原生插件路径**；仅 Ignis Server Plugin。
- **不做插件市场上架/安装/升级**（v1 只读取与配置**已安装**插件）。
- **不提供任意 JavaScript eval 作为插件 API 调用方式**（安全红线；改用扩展注册 + 内置适配器，见 R4.3）。
- **不在核心代码里写死任何用户专属的 vault 名、目录结构或业务流程**（由 skill/输入驱动，见 R5.2）。
- **不把 AI 自身知识当作能力来源**：没有可溯源 GitHub 来源的能力不进 v1（见 R1）。

## 6. 最薄可测切片（Thinnest testable slice）

**v1 = 一条链路、一个 vault、一支小队、一种扩展方式。**

1. 以 `Sxin0v0/obsidian-ignis-rest-api` v1.0.0 为基线 fork/移植的托管插件，补齐四处缺口：文件夹 CRUD、Bases/Dataview 语义、插件设置读写、插件 API 受控调用（扩展桥复用 + Dataview 适配器）；加只读/路径策略/审计日志。
2. 一套通用 Multica 小队模板（`squad export` 产物 + skills + MCP 绑定 + README）：核心 skill `ignis-operations` 教小队如何经插件 REST/MCP 操作、如何处理错误与破坏性操作确认；`vault-init` 完成初始化。
3. 一个可触发一次即可验证的 autopilot 示例（如「vault 健康巡检」），验证自动化接入。

**切片砍掉什么、为什么安全：**

| 砍掉（进入 v2 候选） | 为什么安全 |
|---|---|
| Bases 的 `view`/`evaluate` 与写回视图 | 先用文件级 YAML 读写 + query/export 覆盖「看和导出数据库」；求值器风险高、收益低 |
| 第三方插件通用适配器 SDK（v1 只保留扩展注册 + Dataview 适配器） | 新插件按「适配器 + skill」增量加，核心不写死；不影响核心链路 |
| 多 vault 批量运维、vault 生命周期管理 | 单 vault 先跑通，验证价值后再扩 |
| Webhook 触发的 autopilot 与自动修复类自动化 | 先验证 cron 示例；自动写回风险更高 |
| Ignis 服务器级设置（`/api/settings`）与服务器插件启停（`/api/plugins`） | 属于 Ignis 管理面且无内置鉴权，不在插件入口边界内 |
| Obsidian 社区插件安装/升级 | 用户可先在 Obsidian 界面装好插件，v1 解决「配置 + 调用」 |
| 管理面板/报告 UI、多语言界面 | 交互走 Multica issue；无新界面就不需要 @doop/@sigma 先行 |

## 7. 需求与验收标准（Requirements & Acceptance Criteria）

> 关系标签：**复用** = 直接采用源仓库代码/产物（最小适配）；**移植** = 把源仓库的功能逻辑/契约搬进本仓库重写适配；**新建** = 无可复用来源，必须附检索证据（R1.2）。源仓库固定 ref 与许可证见 §8。

### R1 调研溯源门禁（Research-first gate）

| ID | 需求 | 来源（关系） |
|---|---|---|
| R1.1 | 仓库维护 `docs/research/source-map.md`（初始内容即本 PRD §8）：每项能力一行，含能力 ID、源仓库 URL、固定 ref（tag 或 commit SHA）、关系（复用/移植/新建）、许可证、证据路径。 | 本项目规则（新建） |
| R1.2 | 任何「新建」能力必须附「无可用来源」证据：≥2 个检索过的候选仓库/issue 链接 + 不采用理由。 | 本项目规则（新建） |
| R1.3 | 许可证合规：复用/移植代码保留原许可证与署名；Ignis（AGPL-3.0）源码不得复制进本仓库，只能消费其运行接口/借鉴语义；`THIRD_PARTY_NOTICES` 列出来源与版权行。 | 本项目规则（新建） |

**验收标准**

- AC-R1.1：`docs/research/source-map.md` 存在；对 §7 每一个能力需求都有且仅有一行登记；随机抽查 3 行的 ref，用 `gh api` 能解析到真实 commit/tag；许可证列与源仓库 LICENSE 文件一致。
- AC-R1.2：source-map 中每个「新建」行都带 ≥2 个可打开的链接与理由；评审记录可追溯到复核人。
- AC-R1.3：对本仓库做源码比对，不含 `Nystik-gh/ignis` 的复制代码片段；`THIRD_PARTY_NOTICES` 至少列出 `Sxin0v0/obsidian-ignis-rest-api`（MIT）、`coddingtonbear/obsidian-local-rest-api`（MIT）、`aaronsb/obsidian-mcp-plugin`（MIT，若移植）及版权行；PR 评审记录中包含 source-map 行引用。

### R2 Ignis 接入层：二开 `obsidian-ignis-rest-api`，且它是唯一入口

| ID | 需求 | 来源（关系） |
|---|---|---|
| R2.1 | 以 `Sxin0v0/obsidian-ignis-rest-api` v1.0.0 为基线 fork/移植为托管插件；保留挂载 `/api/ext/local-rest-api`、REST、MCP `/mcp/`、`/openapi.yaml` 与上游测试。 | Sxin0v0/obsidian-ignis-rest-api（复用） |
| R2.2 | 鉴权与多 vault 路由：Bearer Token；`X-Ignis-Vault`、`?vault=`、默认 vault、MCP `vault` 参数。 | 同上（复用） |
| R2.3 | 唯一入口边界：小队对 vault 的一切读写经本插件 REST/MCP；不得直连 Ignis `/api/fs`、`/api/vault`、`/api/settings`、`/api/plugins`、`/api/exec` 或宿主文件系统。 | 同上 + Ignis 接口边界（复用/规则） |
| R2.4 | 结构化 Markdown 编辑与检索：patch（replace/prepend/append/delete/within/ifMatch）、document map、heading/block/frontmatter 寻址、simple 与 JsonLogic 搜索、tags、commands、active/open。 | 同上（复用） |

**验收标准**

- AC-R2.1：真实 Ignis 上：带 Bearer 的 `GET /api/ext/local-rest-api/` 返回 200；`GET /vaults` 返回已启用 vault 列表；MCP `tools/list` 至少包含上游 18 个工具名（§8 C1 列出）；`GET /openapi.yaml` 返回合法 YAML；上游 `tests/` 全部通过。
- AC-R2.2：无 token 或错 token → 401；正确 token → 200；两个 vault 中同路径同名文件的读写互不串库；未指定 vault 且未配置默认 vault → 返回明确 4xx，不落到错误 vault。
- AC-R2.3：一次完整验收运行后，插件审计日志含全部变更请求（时间/方法/路径/vault/状态）；运行日志与网络审计中直连 `/api/fs`、`/api/vault`、`/api/settings`、`/api/plugins`、`/api/exec` 的调用数为 0。
- AC-R2.4：对含标题、block ID、frontmatter 的测试笔记执行上游文档的 patch 示例，读回结果逐项匹配预期；simple 与 JsonLogic 搜索各返回预期命中；浏览器 tab 在线时 `commands` 返回命令列表，离线时返回明确错误码而非 500；`Accept: application/vnd.olrapi.note+json` 与 document-map 媒体类型返回对应结构。

### R3 所有 Obsidian 对象的增删查改

| ID | 需求 | 来源（关系） |
|---|---|---|
| R3.1 | 笔记/文件 CRUD：list、read、write、append、patch、delete（默认进 `.trash`，`permanent=true` 才硬删）、move、copy；二进制附件读写。 | Sxin0v0/obsidian-ignis-rest-api（复用） |
| R3.2 | 文件夹 CRUD：显式创建、列举、移动/重命名、删除；删除非空文件夹必须显式 `recursive=true`，否则 409；拒绝 `..`、绝对路径、NUL 字节。 | Ignis `routes/fs.js` 语义 + Obsidian Vault API（移植） |
| R3.3 | 数据库（Bases）与 Dataview：Bases 列表/读取/创建/查询（按视图）/导出（CSV/JSON/Markdown）；Dataview 在已安装且启用时按其插件 API 执行 DQL 查询；未启用时返回明确错误码。 | aaronsb/obsidian-mcp-plugin（移植）；Ignis Bases 支持（消费） |
| R3.4 | 「所有对象」v1 范围：`.md` 笔记、附件/二进制、文件夹、`.base` 文件、`.canvas` 文件（文件级 + JSON 合法性校验）、frontmatter/tags/block ID。 | 复用 + 移植 |
| R3.5 | UTF-8 路径：含中文、空格、emoji 的路径在创建、读取、搜索、移动中正确编解码。 | 复用 + 测试（新建用例） |

**验收标准**

- AC-R3.1：对测试 vault 依次执行创建、读取、覆盖、追加、移动、复制、回收站删除、永久删除，每次操作后独立读回校验；越权路径（`../`）被拒绝；写入一张 PNG 后读回字节一致。
- AC-R3.2：创建 `Projects/2026/Q1` 后 `GET /vault/Projects/2026/` 能列出；重命名 `Projects/2026` 为 `Projects/2026-archive` 后子文件路径同步且旧路径 404；默认删除后文件在 `.trash/` 可找到并可恢复；对非空文件夹不带 `recursive=true` 的删除返回 409 且无任何副作用；`../etc` 返回 400/403。
- AC-R3.3：创建 `.base` 文件后 `bases list` 可见；`bases query <path>`（指定视图）返回预期行集与列；`bases export --format csv` 输出可被解析的 CSV；在启用 Dataview 的 vault 中执行一条 DQL 返回结果；未启用 Dataview 时返回 `PLUGIN_NOT_ENABLED` 类错误且进程不崩溃。
- AC-R3.4：§R3.4 列出的每类对象至少有一个 CRUD 验收用例；非法 JSON 的 `.canvas` 写入被校验拒绝或标注告警（具体由 @valve 定契约）。
- AC-R3.5：创建、读取、搜索、移动 `笔记/项目 2026/🚀 启动.md` 全部成功，读回路径与内容一致。

### R4 插件设置与插件 API 调用（「完成所有用户可以完成的工作」）

| ID | 需求 | 来源（关系） |
|---|---|---|
| R4.1 | 列出/读取已安装与已启用的 Obsidian 插件（含核心插件）：id、名称、版本、是否启用、是否暴露 API 对象。 | aaronsb `plugin-detector.ts`（移植） |
| R4.2 | 插件设置读写：读写 `<vault>/.obsidian/plugins/<pluginId>/data.json`；读写核心配置白名单（`community-plugins.json`、`core-plugins.json`、`appearance.json` 等）；写前备份旧值，非法 JSON/未知插件被拒绝。 | 无现成通用方案（新建，检索证据见 §8 C9） |
| R4.3 | 插件 API 受控调用：(a) 复用上游 ExtensionBridge 的扩展路由与 MCP 工具；(b) 内置 Dataview 适配器读取 `app.plugins.plugins[id].api`；(c) 其他插件按「适配器 + skill」增量扩展，核心不写死；不提供任意 eval。 | 上游 extensions.js（复用）；aaronsb `dataview-tool.ts`（移植） |
| R4.4 | Obsidian 命令执行：`commands list/execute` 复用，增加白名单 + 只读门；需要交互弹窗的命令返回 `awaitingUserInteraction` 类结果。 | 上游（复用）+ aaronsb 三重门模型（移植） |

**验收标准**

- AC-R4.1：`plugins list` 返回全部插件条目；抽查 3 个与 Obsidian 设置界面「第三方插件」列表一致；暴露 API 的插件其 `hasApi=true`。
- AC-R4.2：对测试插件的设置键修改后读回一致；写前备份文件存在且可恢复；非法 JSON 与未知插件 id 被拒绝且原文件不变；修改 `community-plugins.json` 后 `plugins list` 的启用状态与文件一致（生效时机见 Q7）。
- AC-R4.3：一个测试扩展插件通过 `getPublicApi` 注册路由与 MCP 工具后，经插件 REST 与 MCP 均可调用（含上游 `tests/extensions-mcp.test.js` 用例）；Dataview 查询经适配器返回结果；未注册扩展的路径返回 404。
- AC-R4.4：白名单内命令执行成功并返回结果；白名单外命令被拒绝且错误码明确；打开对话框的命令返回 `awaitingUserInteraction=true`（或等价字段）而非挂起。

### R5 通用 Multica 小队与「加 skill 即扩展」

| ID | 需求 | 来源（关系） |
|---|---|---|
| R5.1 | 交付可复制的 Multica 小队模板：小队导出物 + 角色说明 + 小队指令（路由、边界、破坏性操作规则）+ 核心 skill `ignis-operations` + 插件 `/mcp/` 的 workspace MCP 绑定 + 安装 README。 | multica-ai/multica（复用平台能力，不复制代码） |
| R5.2 | 扩展方式 = 加 skill，不改代码：新业务能力只通过新增 Multica skill（`SKILL.md` + 参考文件）交付；核心代码与核心 skill 不含任何用户专属硬编码。 | multica-ai/multica skills（复用）；模板（新建） |
| R5.3 | 自动化：小队可通过 `multica autopilot` 创建/维护 cron 或 webhook 自动化（Runbook 引用 skill，执行方为小队）；v1 提供至少一个可立即触发的示例（如 vault 健康巡检）。 | multica-ai/multica autopilots（复用） |

**验收标准**

- AC-R5.1：在干净 Multica 工作区按 README 在 ≤30 分钟内创建出可用小队（`multica squad export` 产物可导入或按步骤创建）；该小队能领取一个 issue，经插件 API 完成一次读写并回报；`multica skill list` 可见导入的 skill；小队运行时插件 MCP 服务可用（`tools/list` 可见且至少一次工具调用成功）。
- AC-R5.2：演示新能力时不改任何代码（`git diff` 为空）——只导入一个新 skill 并挂到小队，小队即可完成一项新任务；对核心代码搜索测试用的 vault 名/目录名/用户名，命中数为 0。
- AC-R5.3：用 CLI 创建一个 autopilot → `multica autopilot trigger <id>` 立即运行一次 → `autopilot runs` 记录成功且产出可查看结果；依赖缺失时运行记录可见错误，不静默失败。

### R6 初始化 vault（仓库）与目录组织（按用户需求）

| ID | 需求 | 来源（关系） |
|---|---|---|
| R6.1 | 初始化 skill/runbook：输入用户需求（目录结构、命名约定、模板、示例笔记），通过插件 API 创建文件夹与笔记，并输出可复核的操作清单（路径、动作、结果）。 | 本项目新建（检索证据见 §8 C11） |
| R6.2 | 幂等与可回滚：执行前 dry-run 输出计划；重复执行不覆盖已有文件；失败可回滚本次创建的对象。 | 本项目新建 |
| R6.3 | 结构由用户输入驱动，不写死。 | 本项目新建 |

**验收标准**

- AC-R6.1：在空 vault 上按需求示例（如「项目/领域/资源」三区 + 模板）执行初始化：所有文件夹与文件存在、内容匹配；报告列出每一项操作与结果；已有文件未被改动。
- AC-R6.2：dry-run 不产生任何写入（执行前后文件树对比一致）；重复执行同一需求 → 0 个新建/覆盖（或仅补缺失项）；模拟中途失败后可回滚到执行前状态（文件树一致）。
- AC-R6.3：用两套完全不同的目录结构各执行一次均成功，期间无任何代码改动（`git diff` 为空）。

### R7 安全与可审计（横切护栏）

| ID | 需求 | 来源（关系） |
|---|---|---|
| R7.1 | 只读模式与路径策略：只读模式下拒绝一切写操作；支持路径允许/禁止清单（借鉴 aaronsb `.mcpignore`/cyanheads path policy）。 | aaronsb / cyanheads（移植策略模型） |
| R7.2 | 破坏性操作确认：永久删除、覆盖、移动、修改 `.obsidian` 配置需显式确认参数；`permanent=true` 默认关闭。 | aaronsb 安全门模型（移植） |
| R7.3 | 审计日志：每次插件 API 调用记录时间、方法、路径、vault、状态码、耗时、调用方；不记录正文与密钥；可导出。 | 本项目新建（模式借鉴） |
| R7.4 | 密钥管理：插件 API Key 只经 Multica 的环境变量/密钥机制注入，不写入仓库、skill 文本、issue 评论或日志。 | multica 平台能力（复用） |

**验收标准**

- AC-R7.1：开启只读模式后，写/删/移动/改设置调用全部被拒绝且错误码明确；禁止清单内的路径读写被拒绝；允许清单外路径被拒绝；读操作在只读模式下正常。
- AC-R7.2：不带确认参数的破坏性调用被拒绝；带确认参数的成功并写入审计日志；`permanent=true` 未显式给出时删除进 `.trash`。
- AC-R7.3：验收运行结束后，审计日志能逐条对应到执行过的操作；抽查日志不含 API Key 与笔记正文；可导出为文件。
- AC-R7.4：对仓库、skills、issue 评论做 secret scan → 无真实 Key；对日志做抽查 → 无 Key；验收文档只出现环境变量名。

---

## 8. 能力溯源表（初始 source map，构建期迁至 `docs/research/source-map.md`）

核实时间：2026-12-27，经 `gh api` 读取。固定 ref 为当日默认分支 HEAD 或发布 tag。

| ID | 能力 | 源仓库 @ ref | 关系 | 许可证 | 证据 |
|---|---|---|---|---|---|
| C1 | REST/MCP 插件基线（`/api/ext/local-rest-api`、`/vault/*`、`/mcp/` 18 工具、`/openapi.yaml`、多 vault、patch/document map、搜索、tags、commands、browser bridge、ExtensionBridge） | `Sxin0v0/obsidian-ignis-rest-api` @ `v1.0.0` = `a0e793f` | 复用 | MIT | `server-plugin/index.js`、`lib/routes.js`、`lib/mcp.js`、`lib/extensions.js`、`obsidian/dist/obsidian-local-rest-api.js`、`tests/` |
| C2 | 上游 REST/MCP 契约与工具命名 | `coddingtonbear/obsidian-local-rest-api` @ `ef36bf3` | 复用（经 C1 移植） | MIT | C1 README「上游兼容目标 5.1.x」 |
| C3 | Ignis 运行时、server-plugin 宿主与服务器 API 语义 | `Nystik-gh/ignis` @ `10ad585` | 消费（不改源码、不复制代码） | AGPL-3.0 | `apps/ignis-server/server/routes/{fs,vault,settings,plugins,exec}.js`、`plugin-system/manager.js`、`docs/using/{server-plugins,plugin-compatibility}.md` |
| C4 | 文件夹 CRUD 语义（mkdir / rename / rm / recursive） | 语义来自 `Nystik-gh/ignis` `routes/fs.js` 与 Obsidian Vault API | 移植（语义重写，不复制 AGPL 代码） | 语义借鉴 | 见 R3.2 |
| C5 | Bases 语义操作（list / read / create / query / export） | `aaronsb/obsidian-mcp-plugin` @ `df5655b` | 移植 | MIT | `src/utils/bases-api.ts`、`src/semantic/operations/bases.ts`、`docs/bases-mcp-reference.md` |
| C6 | Dataview 查询（插件 API `app.plugins.plugins.dataview.api.query`） | `aaronsb/obsidian-mcp-plugin` @ `df5655b` | 移植 | MIT | `src/tools/dataview-tool.ts`、`src/utils/plugin-detector.ts` |
| C7 | 插件检测与安全门（只读、路径排除、命令白名单、工具可见性） | `aaronsb/obsidian-mcp-plugin` @ `df5655b` | 移植 | MIT | `src/utils/plugin-detector.ts`、`docs/tools/system.md` |
| C8 | MCP 工具面/路径策略参考（可选借鉴） | `cyanheads/obsidian-mcp-server` @ `98f57ce` | 借鉴 | Apache-2.0 | README「Capability reference」「Path policy」 |
| C9 | 插件设置读写（`.obsidian/plugins/<id>/data.json`、`community-plugins.json`、`core-plugins.json`） | 无可用来源 | **新建** | — | 检索记录：GitHub `obsidian plugin settings mcp` 0 条、`obsidian plugin settings data.json` 0 条；`aaronsb` 的 `src/plugin-settings.ts` 只读写自身插件设置，非通用方案 |
| C10 | Multica 小队/技能/MCP/自动化编排 | `multica-ai/multica` @ `568ef1a` | 复用（平台能力，不复制代码） | Apache-2.0 + 附加条件 | `server/cmd/multica/{cmd_squad,cmd_skill,cmd_autopilot,cmd_agent,cmd_agent_mcp}.go`；`apps/docs/content/docs/{skills,squads,autopilots,multica-mcp}.zh.mdx` |
| C11 | 通用小队模板、`ignis-operations` / `vault-init` skills、上手 README | 无可用来源 | **新建** | — | 检索记录：GitHub `ignis multica` 0 条、`obsidian multica agent` 0 条 |
| C12 | 审计日志与破坏性确认实现 | 策略模型借鉴 C7/C8；实现新建 | 移植 + **新建** | — | 见 R7.2–R7.3 |

> 许可证备注：`Nystik-gh/ignis` 为 AGPL-3.0，因此本仓库只把它当作运行时/用户身份消费（HTTP 与 server-plugin 接口），不复制其源码；`multica-ai/multica` 为 Apache-2.0 加附加条件（`server/ee`、`packages/ee` 另有条款），本仓库只通过 CLI/API 使用，不复制其代码。

---

## 9. 开放问题与默认假设（Open questions）

每条都给出**默认假设**——Operator 不回复时按默认推进；回复后以回复为准。

| # | 问题 | 默认假设 | Owner | 何时定 |
|---|---|---|---|---|
| Q1 | 「构建好初始化的仓库」是指创建 Ignis vault 实例，还是初始化已有 vault 的内容？ | 在已启用 vault 内初始化内容（文件夹/笔记/模板）；创建 vault 实例由 Operator 在 Ignis UI 完成 | Operator | 接受本 PRD 时 |
| Q2 | 「数据库」指什么？ | Obsidian 核心 Bases（`.base` 文件）+ Dataview（已安装时） | Operator | 接受本 PRD 时 |
| Q3 | 目标 Ignis 的访问方式（URL/HTTPS/反代鉴权/多 vault/浏览器 tab 是否常开）？ | 单 vault；经 HTTPS 反代访问；REST/MCP 用插件 Bearer Token；浏览器桥接类功能在 tab 在线时可用，离线降级并返回明确错误码 | Operator / 部署方 | 验收环境准备时 |
| Q4 | 二开插件的代码放在哪：本仓库内 fork 还是独立仓库？ | 本仓库 `plugins/obsidian-ignis-rest-api/` 下 fork 维护，保留上游 LICENSE 与署名，上游升级手动同步 | @void（建议） | 架构设计时 |
| Q5 | 插件 API Key 如何交付给小队运行时？ | 走 Multica 的 agent 环境变量/密钥机制注入 MCP 配置与运行时（具体绑定由 @void 核实）；不入库、不入 skill 文本 | @void / @valve | 架构设计时 |
| Q6 | 多小队并发写同一 vault 的冲突策略？ | v1 单小队；乐观并发（`If-Match`/ETag 或最后写入胜出 + 审计），冲突返回 409 | @valve | API 契约时 |
| Q7 | 写入插件 `data.json` 后如何生效？ | 写入后需重载插件/重启 Ignis 才生效；v1 只保证文件一致，有可用命令时提供可选的触发重载 | @valve | API 契约时 |
| Q8 | 是否需要 Ignis 服务器级设置（`/api/settings`）与服务器插件启停（`/api/plugins`）？ | v1 不做，列 v2 候选 | Operator | 接受本 PRD 时 |
| Q9 | 是否支持 Obsidian 桌面版（非 Ignis）？ | 否，仅 Ignis Server Plugin | Operator | 接受本 PRD 时 |
| Q10 | 文档与界面语言？ | PRD 与上手文档中文为主；代码、标识、API 契约英文；README 可中英并列 | @quill | 文档阶段 |

---

## 10. 终止条件（Kill criteria，启动前约定）

- **K1**：Operator 接受本 PRD 后，若 2 周内无法在真实 Ignis 上通过 R2 基线验收（上游测试 + 真机 REST/MCP），终止二开路线，保留调研记录，重新评估方案。（工期以 @trigger 排期为准，此处只定义「该停」的条件。）
- **K2**：Operator 接受后 30 天内，小队在真实 vault 上完成的有效操作任务 < 3 次，则不再投入 v2；插件与 skills 作为工具库保留。
- **K3**：验收或试用中发生一次由小队操作导致、且无法从 `.trash` 恢复的数据丢失 → 立即停用写操作能力，退回只读，重新做安全设计评审。
- **K4**：R6 初始化在两次不同结构的试点中都需要改代码才能完成 → 判定「未做到不写死」，回退重新设计 skill 契约。

---

## 11. Definition of Ready 检查

- [x] 问题与证据经得起一轮推敲（需求为 Operator 原话；仓库事实已用源码核实并标注 verified/assumed）
- [x] 每条需求有可观测、可测试的验收标准（§7，R1–R7 共 26 条 AC）
- [x] 成功指标 + 护栏已命名，埋点方式已写明（§4）
- [x] 非目标存在且非空（§5）
- [x] 设计依赖已识别：v1 不新增用户界面，无需 @doop/@sigma 先行；架构与 API 契约由 @void/@valve 在 Operator 接受本 PRD 后先行（含插件 fork 形态、MCP/密钥绑定、冲突策略）

**下一步（Operator 接受本 PRD 之后）**：@void 出具架构与接口契约（含 Q4–Q7 的建议）→ @index 记录 ADR/RFC（如 @void 判定为架构显著变更）→ @valve 定义插件 API 契约（contract-first）→ 按 §6 切片拆分子任务施工。
