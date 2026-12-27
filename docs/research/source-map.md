# Source Map — 覆盖矩阵溯源（Ignis Agent Squad v1）

Status: Active · Owner: @quill · Date: 2026-12-27
来源：`docs/product/0001-ignis-agent-squad.md` §12（能力溯源表）迁移，并按 §8.1 总览矩阵与 §8.2 逐格需求展开。
验收：AC-G3 — 与 §8 矩阵逐格一致；抽查 3 个 ref 可解析；许可证与源仓库 LICENSE 一致；每个「新建」格附 ≥2 个检索链接与理由。

核实方法：2026-12-27 经 `gh api` 读取固定 ref 的提交 SHA、证据文件与仓库 LICENSE 原文；「新建」格的检索证据为 GitHub repository search（链接格式 `https://github.com/search?q=<query>&type=repositories`），表中记录核实当日的观察结果。

---

## 1. 固定 ref 与许可证（复核：全部可解析）

| 代号 | 仓库 | 固定 ref | 完整 commit SHA | 许可证（LICENSE 原文） | 本仓库关系 |
|---|---|---|---|---|---|
| **R1** | `Sxin0v0/obsidian-ignis-rest-api` | `a0e793f`（= v1.0.0） | `a0e793f110bfd63789b026eff90315ab8741d356` | MIT | fork 基线（`plugins/obsidian-ignis-rest-api/`），保留 LICENSE 与署名 |
| **R2** | `Nystik-gh/ignis` | `10ad585` | `10ad585a545d1ce5891d1b207f4b6516925bc15b` | AGPL-3.0-or-later（LICENSE 原文：GNU Affero General Public License, version 3 or later；GitHub API 的 `license.spdx_id` 为 `NOASSERTION`，以 LICENSE 原文为准） | 只消费 HTTP / server-plugin 接口、移植语义，**不复制代码** |
| **A** | `aaronsb/obsidian-mcp-plugin` | `df5655b` | `df5655be17643f3dfa92a2fc69124d63745e1841` | MIT | 移植/借鉴（Bases、Dataview、插件检测、图遍历、安全门语义） |
| **C** | `cyanheads/obsidian-mcp-server` | `98f57ce` | `98f57ce1626dff22b9ab5dfe3d135745ff911511` | Apache-2.0 | 移植/借鉴（标签增删、`pathPrefix` 搜索、路径策略） |
| **R3** | `multica-ai/multica` | `568ef1a` | `568ef1a0b7d0eee26f6221e893c09ad3d9004760` | Apache-2.0 + 附加条件（Multica License Part I；`server/ee`、`packages/ee` 另有条款；GitHub API 的 `license.spdx_id` 为 `NOASSERTION`，以 LICENSE 原文为准） | 复用平台能力（agent/squad/skill/MCP/autopilot），不复制代码 |
| **C2** | `coddingtonbear/obsidian-local-rest-api` | `ef36bf3` | `ef36bf3a7ec4a05a728e4e474d5a448c3aa33c0d` | MIT | 上游兼容目标（经 R1 移植） |
| **C15** | `guanweiqiang/obsidian-canvas-mcp` | —（未 pin） | — | 无许可证文件（仓库 `license: null`，★1） | 拒绝，不采用（O8-Q 列 v2） |

> 许可证备注：`Nystik-gh/ignis` 为 AGPL-3.0-or-later——本仓库只以运行时/用户身份消费其 HTTP 与 server-plugin 接口、借鉴语义，不复制源码；`multica-ai/multica` 为 Apache-2.0 加附加条件（`server/ee`、`packages/ee` 另有条款），只通过 CLI/API 使用，不复制代码。

---

## 2. 图例

| 标记 | 含义 |
|---|---|
| `R1` | `Sxin0v0/obsidian-ignis-rest-api` v1.0.0（MIT，复用） |
| `R2` | `Nystik-gh/ignis`（AGPL-3.0-or-later，只移植语义/接口，不复制代码） |
| `A` | `aaronsb/obsidian-mcp-plugin`（MIT，移植） |
| `C` | `cyanheads/obsidian-mcp-server`（Apache-2.0，借鉴/移植） |
| `R3` | `multica-ai/multica`（Apache-2.0 + 附加条件，复用平台能力，不复制代码） |
| `新` | 新建（附检索证据 `N-xx`，见 §5） |
| `v2` | 明确后置（不登记 op、无 v1 验收要求） |
| `—` | 不适用（该对象无此操作族需求） |
| `不纳入` | 负向排除（`O14-X`，验收为 `AC-O14X`） |

**关系口径**：「复用」= 直接使用 R1 既有实现/路径/语义（可保留原行为）；「移植」= 按来源语义重写，不复制代码（R2 一律如此）；「新建」= 无可用来源，需检索证据；「拒绝」= 已评估不采用。

**路径口径**：证据列中的路径相对各自仓库根目录——R1：`server-plugin/lib/...`、`obsidian/dist/...`、`tests/...`；R2：`apps/ignis-server/server/...`、`apps/docs/src/content/docs/...`；A：`src/...`、`docs/...`；C：`README.md`、`src/mcp-server/tools/definitions/...`。

---

## 3. 总览矩阵（与 PRD §8.1 逐格一致）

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

**计数核对**：73 个 v1 格 / 72 个 v1 AC（`O6-W` 与 `O6-D` 共用 `AC-O6W`）；1 个负向格 `O14-X`（`AC-O14X`）；7 个 v2 行（`O5-M`、`O6-M`、`O8-Q`、`O9-X`、`O11-X`、`O11-M/D`、`O16-M`）。与 PRD §8.2 导语及 PRD #5 勘误一致。

> 说明：PRD §8.1 的 O11 行把 `O11-M` 记为 `—`、`O11-D` 记为 `v2`，而 §8.2 与计数按合并行 `O11-M/D`（v2）表述。本表按 §8.1 原样逐格复制，§4.11 与 §6 保留合并行写法。

---

## 4. 逐格来源表（与 PRD §8.2 逐格一致）

每格一行：`来源` 列与 §3 总览逐格相同；`源仓库 @ ref`、`关系`、`许可证`、`证据` 展开 §8.2 的「来源」列与 §12 的能力记录；含 `新` 的格在 `检索证据` 列指向 §5 的 `N-xx`。

### 4.1 O1 Vault

| 格 | 来源 | 源仓库 @ ref | 关系 | 许可证 | 证据（文件/符号） | 检索证据 |
|---|---|---|---|---|---|---|
| O1-R | R1+R2 | R1 @ `a0e793f`; R2 @ `10ad585` | 复用（R1）+ 移植（R2） | MIT; AGPL-3.0-or-later（仅语义） | R1 `lib/routes.js`（`GET /vaults`、根状态 `enabledVaults`）；R2 `routes/vault.js`（`/api/vault/info` 语义）、`plugin-system/manager.js`（`ctx.getEnabledVaults()`） | — |
| O1-Q | — | — | 不适用（§8.2 无 O1-Q 需求） | — | — | — |
| O1-W | R2 | R2 @ `10ad585` | 移植（语义重写） | AGPL-3.0-or-later（仅语义） | `routes/vault.js` `/api/vault/create`、`isValidVaultName`（:22-36） | — |
| O1-M | R2 | R2 @ `10ad585` | 移植（语义重写） | AGPL-3.0-or-later（仅语义） | `routes/vault.js` `/api/vault/rename`（:123-180） | — |
| O1-D | R2 | R2 @ `10ad585` | 移植（语义重写） | AGPL-3.0-or-later（仅语义） | `routes/vault.js` `/api/vault/remove`（:182-213；已核实为 `fs.rm recursive force`，不可恢复） | — |
| O1-X | R2 | R2 @ `10ad585` | 移植（语义重写） | AGPL-3.0-or-later（仅语义） | `routes/vault.js` `/api/vault/refresh`（10 秒冷却由契约承接为 `42900`） | — |
| O1-E | R2 | R2 @ `10ad585` | 移植（语义重写） | AGPL-3.0-or-later（仅语义） | `routes/fs.js` `GET /api/fs/download-zip`（:718）+ `routes/vault.js` `isValidVaultName` | — |

### 4.2 O2 Folder

| 格 | 来源 | 源仓库 @ ref | 关系 | 许可证 | 证据（文件/符号） | 检索证据 |
|---|---|---|---|---|---|---|
| O2-R | R1+R2 | R1 @ `a0e793f`; R2 @ `10ad585` | 复用（R1）+ 移植（R2） | MIT; AGPL-3.0-or-later（仅语义） | R1 `lib/vault.js` 目录列举；R2 `routes/fs.js` `/api/fs/tree`、`/api/fs/stat` | — |
| O2-Q | C | C @ `98f57ce` | 移植（语义） | Apache-2.0 | C `README.md`「Capability reference」、`src/mcp-server/tools/definitions/obsidian-search-notes.tool.ts`（`pathPrefix` 语义） | — |
| O2-W | R2 | R2 @ `10ad585` | 移植（语义重写） | AGPL-3.0-or-later（仅语义） | R2 `routes/fs.js` `/api/fs/mkdir`；Obsidian `vault.createFolder`（runtime API，C4） | — |
| O2-M | R2+R1+新 | R2 @ `10ad585`; R1 @ `a0e793f` | 移植（R2）+ 复用（R1）+ **新建** | AGPL-3.0-or-later（仅语义）; MIT | R2 `routes/fs.js` `/api/fs/rename`；R1 companion `file.move`（`fileManager.renameFile`，`obsidian/dist/obsidian-local-rest-api.js`）；新建：离线链接重写 + 目录递归复制 | N-01 |
| O2-D | R2+R1 | R2 @ `10ad585`; R1 @ `a0e793f` | 移植（R2）+ 复用（R1） | AGPL-3.0-or-later（仅语义）; MIT | R2 `routes/fs.js` `rmdir`/`rm` 语义；R1 `lib/vault.js:41-47`（默认删除移入 `.trash`，冲突后缀） | — |
| O2-X | — | — | 不适用（§8.2 无 O2-X 需求） | — | — | — |
| O2-E | R2+R1 | R2 @ `10ad585`; R1 @ `a0e793f` | 移植（R2）+ 复用（R1） | AGPL-3.0-or-later（仅语义）; MIT | R2 `routes/fs.js:718` `download-zip`；R1 `lib/vault.js:6-19` `normalizeRelativePath` | — |

### 4.3 O3 Note

| 格 | 来源 | 源仓库 @ ref | 关系 | 许可证 | 证据（文件/符号） | 检索证据 |
|---|---|---|---|---|---|---|
| O3-R | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/routes.js` `/vault/{path}`；`lib/markdown.js` 文档映射；`lib/service.js` note 元数据；`lib/vault.js` `metadataForFile`（tags/frontmatter/stat/links/backlinks/unresolvedLinks） | — |
| O3-Q | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/search.js`（简单搜索 + JsonLogic 结构化搜索） | — |
| O3-W | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/routes.js` `PUT`/`POST`/`PATCH /vault/{path}`；`lib/markdown.js` patch 引擎（`replace/prepend/append/delete/within/ifMatch`）；`lib/vault.js` | — |
| O3-M | R1+新 | R1 @ `a0e793f` | 复用 + **新建** | MIT | R1 companion `file.move` / `file.copy`（`fileManager.renameFile`）；新建：离线链接重写 | N-01 |
| O3-D | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/vault.js:41-47` 默认进 `.trash`；`permanent=true` 硬删；`lib/routes.js` `DELETE /vault/{path}` | — |
| O3-X | — | — | 不适用（§8.2 无 O3-X 需求） | — | — | — |
| O3-E | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/yaml.js`（YAML 校验）；`lib/markdown.js:23` `versionOf`（`ifMatch` 6 位版本）；`lib/routes.js`（md/JSON/HTML 读取） | — |

### 4.4 O4 Attachment

| 格 | 来源 | 源仓库 @ ref | 关系 | 许可证 | 证据（文件/符号） | 检索证据 |
|---|---|---|---|---|---|---|
| O4-R | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/routes.js` 二进制 `GET`/`HEAD /vault/{path}`；`lib/mcp.js` `vault_read_binary`（`MAX_BINARY` 1 MiB） | — |
| O4-Q | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/search.js`（文件名/路径匹配） | — |
| O4-W | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/routes.js` raw body `PUT /vault/{path}`；`lib/mcp.js` `vault_write_binary` | — |
| O4-M | R1 | R1 @ `a0e793f` | 复用 | MIT | companion `file.move` / `file.copy`；`lib/routes.js` `MOVE`/`COPY /vault/{path}` | — |
| O4-D | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/vault.js:41-47`（默认 `.trash` / `permanent`） | — |
| O4-X | — | — | 不适用（§8.2 无 O4-X 需求） | — | — | — |
| O4-E | R1+R2 | R1 @ `a0e793f`; R2 @ `10ad585` | 复用（R1）+ 移植（R2） | MIT; AGPL-3.0-or-later（仅语义） | R1 `lib/mime.js`（MIME 识别）；R2 `routes/fs.js:718` `download-zip`（zip 含附件） | — |

### 4.5 O5 Property

| 格 | 来源 | 源仓库 @ ref | 关系 | 许可证 | 证据（文件/符号） | 检索证据 |
|---|---|---|---|---|---|---|
| O5-R | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/markdown.js` frontmatter 解析；文档映射 `frontmatterFields` | — |
| O5-Q | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/search.js` JsonLogic `frontmatter.<key>` | — |
| O5-W | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/markdown.js` patch frontmatter；`FrontmatterKeyCollisionError`（键冲突） | — |
| O5-M | v2 | — | 不适用（v2） | — | 属性重命名/全库迁移：无成熟来源，可先用查询 + patch 组合完成 | — |
| O5-D | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/markdown.js` patch frontmatter `delete` | — |
| O5-X | 新 | — | **新建**（与 O11 设置读写共用机制） | — | `.obsidian/types.json` 通用读写（`.obsidian` 白名单内，含备份/校验/原子写） | N-02 |
| O5-E | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/yaml.js`（非法 YAML 拒绝） | — |

### 4.6 O6 Tag

| 格 | 来源 | 源仓库 @ ref | 关系 | 许可证 | 证据（文件/符号） | 检索证据 |
|---|---|---|---|---|---|---|
| O6-R | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/routes.js` `/tags/`（计数含层级父标签）；note 元数据 tags | — |
| O6-Q | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/search.js` JsonLogic `tags` | — |
| O6-W | C+R1 | C @ `98f57ce`; R1 @ `a0e793f` | 移植（C）+ 复用（R1） | Apache-2.0; MIT | C `README.md`「Capability reference」`obsidian_manage_tags`（frontmatter/inline/both）、`src/mcp-server/tools/definitions/obsidian-manage-tags.tool.ts`；R1 `lib/markdown.js` patch 原语 | — |
| O6-M | v2 | — | 不适用（v2） | — | 标签重命名/合并：无成熟来源，可先用查询 + patch 组合完成 | — |
| O6-D | C+R1 | C @ `98f57ce`; R1 @ `a0e793f` | 移植（C）+ 复用（R1） | Apache-2.0; MIT | 同 O6-W（`tag.remove` 与 `tag.add` 共用 `AC-O6W`） | — |
| O6-X | — | — | 不适用（§8.2 无 O6-X 需求） | — | — | — |
| O6-E | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/routes.js` `/tags/` 统计（导出 JSON/CSV） | — |

### 4.7 O7 Link / Graph

| 格 | 来源 | 源仓库 @ ref | 关系 | 许可证 | 证据（文件/符号） | 检索证据 |
|---|---|---|---|---|---|---|
| O7-R | R1 | R1 @ `a0e793f` | 复用 | MIT | note 元数据 `links`/`backlinks`/`unresolvedLinks`；`lib/markdown.js` 文档映射（heading/block 目标） | — |
| O7-Q | R1+A | R1 @ `a0e793f`; A @ `df5655b` | 复用（R1）+ 移植（A） | MIT; MIT | R1 `lib/search.js` JsonLogic `links`/`backlinks`；A `docs/tools/graph.md`、`src/tools/graph-search*.ts`（neighbors/traverse/path/statistics/tag-traverse） | — |
| O7-W | R1+新 | R1 @ `a0e793f` | 复用 + **新建** | MIT | R1 `lib/markdown.js` patch 插删链接；新建：离线批量链接重写（与 O2-M/O3-M 共用） | N-01 |
| O7-M | R1+新 | R1 @ `a0e793f` | 复用 + **新建** | MIT | R1 `fileManager.renameFile`（在线）；新建：离线链接重写 + `allowBrokenLinks` 告警 | N-01 |
| O7-D | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/markdown.js` patch delete；`lib/vault.js` 删除后入链进入 `unresolvedLinks` | — |
| O7-X | — | — | 不适用（§8.2 无 O7-X 需求） | — | — | — |
| O7-E | R1 | R1 @ `a0e793f` | 复用 | MIT | `unresolvedLinks`（note 元数据） | — |

### 4.8 O8 Canvas

| 格 | 来源 | 源仓库 @ ref | 关系 | 许可证 | 证据（文件/符号） | 检索证据 |
|---|---|---|---|---|---|---|
| O8-R | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/routes.js` `GET /vault/{path}`（`.canvas` 原文） | — |
| O8-W | R1+新 | R1 @ `a0e793f` | 复用 + **新建** | MIT | R1 `lib/routes.js` `PUT /vault/{path}`；新建：JSON 合法性校验（非法不覆盖旧文件） | N-03 |
| O8-M | R1 | R1 @ `a0e793f` | 复用 | MIT | companion `file.move` / `file.copy` | — |
| O8-D | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/vault.js:41-47`（`.trash` / `permanent`） | — |
| O8-X | — | — | 不适用（§8.2 无 O8-X 需求） | — | — | — |
| O8-E | 新 | — | **新建** | — | JSON Canvas 结构校验（`nodes`/`edges` 计数与非法字段说明） | N-03 |
| O8-Q | v2 | —（候选 C15 已拒绝） | 拒绝（不纳入 v1） | — | 候选 `guanweiqiang/obsidian-canvas-mcp`（★1、无许可证、不成熟）；O8-Q 列 v2 | — |

### 4.9 O9 Base

| 格 | 来源 | 源仓库 @ ref | 关系 | 许可证 | 证据（文件/符号） | 检索证据 |
|---|---|---|---|---|---|---|
| O9-R | A+R1 | A @ `df5655b`; R1 @ `a0e793f` | 移植（A）+ 复用（R1） | MIT; MIT | A `src/utils/bases-api.ts`（`listBases`/`readBase`）、`docs/bases-mcp-reference.md`；R1 `lib/routes.js` 文件读取 | — |
| O9-Q | A | A @ `df5655b` | 移植 | MIT | A `src/utils/bases-api.ts` `queryBase` | — |
| O9-W | A+R1 | A @ `df5655b`; R1 @ `a0e793f` | 移植（A）+ 复用（R1） | MIT; MIT | A `src/utils/bases-api.ts` `createBase`；R1 `lib/routes.js` 文件写入 | — |
| O9-M | R1 | R1 @ `a0e793f` | 复用 | MIT | companion `file.move` / `file.copy` | — |
| O9-D | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/vault.js:41-47` | — |
| O9-E | A | A @ `df5655b` | 移植 | MIT | A `src/utils/bases-api.ts` `exportBase`（CSV/JSON/Markdown） | — |
| O9-X | v2 | — | 不适用（v2） | — | 表达式求值风险；A 的 ADR-201 仍不纳入 v1 | — |

### 4.10 O10 Dataview

| 格 | 来源 | 源仓库 @ ref | 关系 | 许可证 | 证据（文件/符号） | 检索证据 |
|---|---|---|---|---|---|---|
| O10-R | A | A @ `df5655b` | 移植 | MIT | A `src/utils/plugin-detector.ts`、`src/tools/dataview-tool.ts`（检测 `app.plugins.plugins.dataview.api`） | — |
| O10-Q | A | A @ `df5655b` | 移植 | MIT | A `src/tools/dataview-tool.ts`（`app.plugins.plugins.dataview.api.query`） | — |
| O10-E | A | A @ `df5655b` | 移植 | MIT | A `src/tools/dataview-tool.ts`（table/list/JSON 格式化） | — |
| O10-W | — | — | 不适用（§8.2 无 O10-W 需求） | — | — | — |
| O10-M | — | — | 不适用 | — | — | — |
| O10-D | — | — | 不适用 | — | — | — |
| O10-X | — | — | 不适用 | — | — | — |

### 4.11 O11 Obsidian Plugin

| 格 | 来源 | 源仓库 @ ref | 关系 | 许可证 | 证据（文件/符号） | 检索证据 |
|---|---|---|---|---|---|---|
| O11-R | A | A @ `df5655b` | 移植 | MIT | A `src/utils/plugin-detector.ts`（`app.plugins.enabledPlugins/manifests/plugins`）、`docs/tools/system.md` | — |
| O11-Q | — | — | 不适用 | — | — | — |
| O11-W | 新 | — | **新建** | — | `.obsidian/plugins/<id>/data.json`、`community-plugins.json`、`core-plugins.json`、`appearance.json`、`types.json` 通用读写；Obsidian `app.plugins` 内部 API；写前备份 + JSON 校验 + `needsReload` | N-02 |
| O11-M | — | — | 不适用（§8.1 本格为 `—`；§8.2 合并行 `O11-M/D` 归 v2） | — | 见 §6 的 `O11-M/D` 行 | — |
| O11-D | v2 | — | v2（合并行 `O11-M/D`） | — | §8.2 行 `O11-M/D` 无 v1 能力 | — |
| O11-X | v2 | — | v2 | — | 安装/卸载/更新插件：市场来源 + 执行任意插件代码风险 | — |
| O11-E | 新 | — | **新建** | — | 设置备份/恢复（`backups/plugins/<id>/`、`backups/config/<file>/`）+ JSON 校验 | N-02 |

### 4.12 O12 Command

| 格 | 来源 | 源仓库 @ ref | 关系 | 许可证 | 证据（文件/符号） | 检索证据 |
|---|---|---|---|---|---|---|
| O12-R | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/routes.js` `/commands/`；companion `Commands`（`lib/extensions.js` 桥） | — |
| O12-Q | — | — | 不适用 | — | — | — |
| O12-W | — | — | 不适用 | — | — | — |
| O12-M | — | — | 不适用 | — | — | — |
| O12-D | — | — | 不适用 | — | — | — |
| O12-X | R1+A | R1 @ `a0e793f`; A @ `df5655b` | 复用（R1）+ 移植（A） | MIT; MIT | R1 companion `Commands.execute`（`executeCommandById`）；A `docs/tools/system.md`、`src/utils/plugin-detector.ts`（只读/路径/命令白名单三重门、`awaitingUserInteraction` 交互检测） | — |
| O12-E | — | — | 不适用 | — | — | — |

### 4.13 O13 Plugin API / Extension

| 格 | 来源 | 源仓库 @ ref | 关系 | 许可证 | 证据（文件/符号） | 检索证据 |
|---|---|---|---|---|---|---|
| O13-R | R1+A | R1 @ `a0e793f`; A @ `df5655b` | 复用（R1）+ 移植（A） | MIT; MIT | R1 `lib/routes.js` 根状态 `apiExtensions`、`lib/extensions.js` ExtensionBridge；A `src/utils/plugin-detector.ts`（`hasApi`） | — |
| O13-Q | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/mcp.js:33`（`tools/list` 合并 ExtensionBridge 工具，核心优先去重） | — |
| O13-W | — | — | 不适用 | — | — | — |
| O13-M | — | — | 不适用 | — | — | — |
| O13-D | — | — | 不适用 | — | — | — |
| O13-X | R1+A+新 | R1 @ `a0e793f`; A @ `df5655b` | 复用（R1）+ 移植（A）+ **新建**（适配器协议） | MIT; MIT | R1 `lib/extensions.js:6-21`、companion `getPublicApi(manifest)`（`addRoute`/`addMcpTool`/`unregister`）；A `src/tools/dataview-tool.ts`（Dataview 适配）；新建：E2 适配器协议（注册/枚举/能力自述） | N-04 |
| O13-E | 新 | — | **新建** | — | 能力自述（`GET /capabilities` / `capabilities_list`：coreOps + adapters + extensions，按 vault 过滤） | N-04 |

### 4.14 O14 Ignis Server

| 格 | 来源 | 源仓库 @ ref | 关系 | 许可证 | 证据（文件/符号） | 检索证据 |
|---|---|---|---|---|---|---|
| O14-R | R2 | R2 @ `10ad585` | 移植（语义，经回环白名单适配器） | AGPL-3.0-or-later（仅语义） | R2 `routes/settings.js`（白名单键、`validate()`）、`routes/plugins.js`（列表）、`plugin-system/manager.js` | — |
| O14-Q | — | — | 不适用 | — | — | — |
| O14-W | R2 | R2 @ `10ad585` | 移植（语义，经回环白名单适配器） | AGPL-3.0-or-later（仅语义） | R2 `routes/settings.js:51-177`（`validate()` 规则）、`routes/plugins.js`（`POST /:pluginId/enable|disable`，body `{vault}`） | — |
| O14-M | — | — | 不适用 | — | — | — |
| O14-D | — | — | 不适用 | — | — | — |
| O14-X | 不纳入 | R2 @ `10ad585`（红线对象） | 拒绝（负向排除，无入口） | — | R2 `routes/exec.js`（`/api/exec`，experimental unsafe、默认关闭）、`/api/proxy`；不在 `admin.js` 白名单；验收 `AC-O14X`：调用 → `40400` | — |
| O14-E | R2 | R2 @ `10ad585` | 移植（语义） | AGPL-3.0-or-later（仅语义） | R2 `routes/settings.js` `validate()` 语义（非法值 400，不生效） | — |

### 4.15 O15 Trash

| 格 | 来源 | 源仓库 @ ref | 关系 | 许可证 | 证据（文件/符号） | 检索证据 |
|---|---|---|---|---|---|---|
| O15-R | 新 | R1 @ `a0e793f`（目录/元数据原语）· R2 @ `10ad585`（`.trash` 约定文档） | **新建**（引用 R1/R2 既有约定，无可用实现来源） | MIT; AGPL-3.0-or-later（仅文档约定） | 新建 `trash.js`；语义依据 R2 `apps/docs/src/content/docs/using/limitations.md`（「deleted files go to `.trash`」）与 R1 `lib/vault.js:41-47` | N-05 |
| O15-Q | 新 | 同上 | **新建** | — | 按 `originalPath` 查找回收项（best-effort 启发式，无 manifest） | N-05 |
| O15-W | — | — | 不适用 | — | — | — |
| O15-M | — | — | 不适用 | — | — | — |
| O15-D | 新 | R1 @ `a0e793f`（move/mkdir 原语） | **新建**（组合 R1 原语；清空需 `confirm`） | MIT（仅原语） | 恢复（冲突 409 / `overwrite`）、清空/永久删除（`confirm` 门）；依据 R2 文档约定 | N-05 |
| O15-X | — | — | 不适用 | — | — | — |
| O15-E | 新 | — | **新建** | — | 回收站清单导出 JSON（`GET /trash/export`、`trash_export`） | N-05 |

### 4.16 O16 UI / Workspace

| 格 | 来源 | 源仓库 @ ref | 关系 | 许可证 | 证据（文件/符号） | 检索证据 |
|---|---|---|---|---|---|---|
| O16-R | R1 | R1 @ `a0e793f` | 复用 | MIT | companion 活动文件（`/active`）、Markdown 渲染（`/vault/{path}` + `Accept: text/html`）、`lib/routes.js` `/active` | — |
| O16-Q | — | — | 不适用 | — | — | — |
| O16-W | — | — | 不适用 | — | — | — |
| O16-M | v2 | — | v2 | — | 已保存工作区（`?workspace=`）：无来源 API | — |
| O16-D | — | — | 不适用 | — | — | — |
| O16-X | R1 | R1 @ `a0e793f` | 复用 | MIT | `lib/routes.js` `/open/{path}`（`newLeaf`）；companion | — |
| O16-E | — | — | 不适用 | — | — | — |

---

## 5. 新建格的检索证据

每个含 `新` 的 v1 格至少附 2 条检索链接与理由。检索为 GitHub repository search；观察日期 2026-12-27。链接中的 query 可直接打开复核；命中数为当日观察值，可能随仓库新增变化。命中项的落选理由一并记录。

| 编号 | 覆盖的「新建」格 | 新建内容 | 检索链接（query） | 当日观察 | 结论与理由 |
|---|---|---|---|---|---|
| **N-01** | O2-M、O3-M、O7-W、O7-M | 离线链接重写（服务端改写引用）；目录递归复制 | 1. [`obsidian link rewrite rename`](https://github.com/search?q=obsidian+link+rewrite+rename&type=repositories)<br>2. [`obsidian mcp rename update links`](https://github.com/search?q=obsidian+mcp+rename+update+links&type=repositories) | 1. 0 条<br>2. 1 条：`farmerajf/obsidian-mcp-server`（★0，无许可证；独立 MCP 服务，非 Ignis server-plugin） | 无可用来源。在线路径复用 R1 companion `fileManager.renameFile`；离线（无浏览器标签页）只能由服务端重写链接，新建 `links.js`。目录递归复制无来源（R2 `fs.js` 仅单文件/目录级操作），新建。落选项无许可证，不可复用，且架构不同。 |
| **N-02** | O5-X、O11-W、O11-E | 插件设置 `data.json` 通用读写、插件启用/停用、核心配置白名单读写、备份/恢复、`types.json` | 1. [`obsidian plugin settings mcp`](https://github.com/search?q=obsidian+plugin+settings+mcp&type=repositories)<br>2. [`obsidian plugin settings data.json`](https://github.com/search?q=obsidian+plugin+settings+data.json&type=repositories)<br>3. [`obsidian plugin enable disable mcp`](https://github.com/search?q=obsidian+plugin+enable+disable+mcp&type=repositories)<br>4. [`obsidian plugin backup restore mcp`](https://github.com/search?q=obsidian+plugin+backup+restore+mcp&type=repositories)<br>5. [`obsidian types.json mcp`](https://github.com/search?q=obsidian+types.json+mcp&type=repositories) | 1. 2 条：`neosun100/obsidian-upic-plugin`（★2，MIT，uPic 图片上传插件，无关）；`MikolajSapek/vaultcraft-mcp`（★1，Apache-2.0，vaultcraft 插件的可选 MCP 服务，非通用插件设置读写）<br>2. 0 条<br>3. 0 条<br>4. 0 条<br>5. 0 条 | 无通用来源。`aaronsb/obsidian-mcp-plugin` 的 `src/plugin-settings.ts` 只读写自身插件设置（非通用方案，§12 C10）；其余命中非通用或不相关。新建 `plugins.js`（`.obsidian` 白名单写入口 + 备份/恢复）。 |
| **N-03** | O8-W（校验部分）、O8-E | JSON Canvas 合法性校验；`nodes`/`edges` 结构校验 | 1. [`obsidian canvas validate mcp`](https://github.com/search?q=obsidian+canvas+validate+mcp&type=repositories)<br>2. [`json canvas validate nodes edges`](https://github.com/search?q=json+canvas+validate+nodes+edges&type=repositories)<br>3. [`obsidian canvas mcp`](https://github.com/search?q=obsidian+canvas+mcp&type=repositories) | 1. 1 条：`shynfard/LogicSpec`（★1，Apache-2.0，YAML DSL 功能逻辑，不是 JSON Canvas 校验）<br>2. 0 条<br>3. 45 条：头部为独立 MCP 服务/画布应用，非 Ignis server-plugin 原语；语义编辑候选 `guanweiqiang/obsidian-canvas-mcp`（★1，无许可证）已拒绝并列 v2（C15） | 无可用校验来源。新建 `canvas.js`，依据 JSON Canvas 结构（`nodes`/`edges`）做合法性校验；O8-W 的文件写入复用 R1。 |
| **N-04** | O13-X（适配器协议部分）、O13-E | E2 适配器协议（注册/枚举/可用性）；能力自述 `GET /capabilities` | 1. [`obsidian adapter protocol mcp`](https://github.com/search?q=obsidian+adapter+protocol+mcp&type=repositories)<br>2. [`obsidian mcp capabilities list`](https://github.com/search?q=obsidian+mcp+capabilities+list&type=repositories)<br>3. [`ignis multica`](https://github.com/search?q=ignis+multica&type=repositories)<br>4. [`obsidian multica agent`](https://github.com/search?q=obsidian+multica+agent&type=repositories)<br>5. [`obsidian mcp adapter`](https://github.com/search?q=obsidian+mcp+adapter&type=repositories) | 1. 0 条<br>2. 0 条<br>3. 1 条：仅本仓库 `Self-Command/ignis-agent-squad` 自身<br>4. 1 条：同上<br>5. 6 条：无插件内适配器协议；如 `strangeyu911-tech/obsidian-vault-bridge`（★0，NOASSERTION）、`davidtandoh/keel-adapters`（★0，MIT，配置指南） | 无现成来源。E3 `ExtensionBridge` 复用 R1；Dataview 适配移植自 A；E2 适配器协议与能力自述新建（`adapters/registry.js`、`capabilities.js`）。 |
| **N-05** | O15-R、O15-Q、O15-D、O15-E | `.trash` 列出/查找/恢复/清空/导出 | 1. [`obsidian mcp trash restore`](https://github.com/search?q=obsidian+mcp+trash+restore&type=repositories)<br>2. [`obsidian trash mcp`](https://github.com/search?q=obsidian+trash+mcp&type=repositories)<br>3. [`obsidian trash restore`](https://github.com/search?q=obsidian+trash+restore&type=repositories) | 1. 0 条<br>2. 3 条：`Chefy3x/obsidian-mcp`（★0，MIT）、`patrice-bour/obsidian-hardened-mcp`（★1，Apache-2.0）、`farmerajf/obsidian-mcp-server`（★0，无许可证）——均为独立 MCP 服务，非 Ignis server-plugin，无法作为插件内统一原语复用<br>3. 6 条：头部为 Obsidian 桌面 UI 插件（`proog/obsidian-trash-explorer` ★75 MIT、`Fertion/Obsidian_Better_trash` ★13 MIT 等），不是 server-plugin 运行时 API | 无可用来源。语义依据 R2 `using/limitations.md`「deleted files go to `.trash`」与 R1 `lib/vault.js:41-47`；新建 `trash.js`（`originalPath` 为 best-effort 启发式，无 manifest；歧义用显式 `destination` 兜底）。 |

---

## 6. v2 与负向行（与 PRD §8.2 一致）

| 行 | 格 | 处理 | 依据 |
|---|---|---|---|
| O5-M | 属性重命名/全库迁移 | v2 | 无成熟来源，可先用查询 + patch 组合完成 |
| O6-M | 标签重命名/合并 | v2 | 同上 |
| O8-Q | Canvas 节点/边语义编辑 | v2 | 候选 `guanweiqiang/obsidian-canvas-mcp`（C15）★1、无许可证、不成熟；文件级 CRUD + JSON 校验已覆盖 |
| O9-X | Bases `view`/`evaluate` 与视图写回 | v2 | 表达式求值风险；A 的 ADR-201 沙箱仍不纳入 v1 |
| O11-X | 安装/卸载/更新插件 | v2 | 市场来源 + 执行任意插件代码风险 |
| O11-M/D | 插件对象移动/删除（合并行） | v2 | §8.2 合并行为 v2（§8.1 中 `O11-D` 记为 `v2`、`O11-M` 记为 `—`） |
| O16-M | 已保存工作区管理 | v2 | Ignis 无现成 API |
| O14-X | Ignis `/api/exec`、`/api/proxy` | 不纳入（负向 `AC-O14X`） | 安全红线：experimental unsafe + 无鉴权管理面；插件表面无入口，调用 `40400` |

---

## 7. 能力溯源（PRD §12 迁移：C1–C15）

核实时间：2026-12-27，经 `gh api` 读取。固定 ref 为当日默认分支 HEAD 或发布 tag。

| ID | 能力 | 源仓库 @ ref | 关系 | 许可证 | 证据 |
|---|---|---|---|---|---|
| C1 | REST/MCP 插件基线：`/api/ext/local-rest-api`、`/vault/*`、`/active/*`、`/tags/`、`/commands/`、`/search/*`、`/open/*`、`/openapi.yaml`、18 个 MCP 工具、多 vault 路由、patch/document map、note 元数据（含 links/backlinks/unresolvedLinks）、浏览器桥接、ExtensionBridge | `Sxin0v0/obsidian-ignis-rest-api` @ `a0e793f`（= v1.0.0） | 复用 | MIT | `server-plugin/lib/{routes,mcp,service,vault,search,markdown,extensions}.js`、`obsidian/dist/obsidian-local-rest-api.js`、`tests/`（8 文件） |
| C2 | 上游 REST/MCP 契约与工具命名 | `coddingtonbear/obsidian-local-rest-api` @ `ef36bf3` | 复用（经 C1 移植） | MIT | C1 README「上游兼容目标 5.1.x」 |
| C3 | Ignis 运行时、server-plugin 宿主与服务器 API：`/api/fs/*`、`/api/vault/{list,info,refresh,create,rename,remove}`、`/api/settings`、`/api/plugins`、`/api/exec`、`/api/proxy` | `Nystik-gh/ignis` @ `10ad585` | 消费接口 + 移植语义（不复制代码） | AGPL-3.0-or-later | `apps/ignis-server/server/routes/{fs,vault,settings,plugins,exec}.js`、`plugin-system/manager.js`、`docs/server/command-execution.md`、`docs/using/limitations.md` |
| C4 | 文件夹语义（mkdir/rename/rm/recursive；重命名链接更新） | `Nystik-gh/ignis` `routes/fs.js` 语义 + Obsidian `fileManager.renameFile`（R1 companion 已用） | 移植（语义重写） | 仅语义借鉴 | 见 O2（本文件 §4.2） |
| C5 | Bases 语义操作（list/read/create/query/export） | `aaronsb/obsidian-mcp-plugin` @ `df5655b` | 移植 | MIT | `src/utils/bases-api.ts`、`docs/bases-mcp-reference.md` |
| C6 | Dataview 查询（`app.plugins.plugins.dataview.api.query`） | `aaronsb/obsidian-mcp-plugin` @ `df5655b` | 移植 | MIT | `src/tools/dataview-tool.ts`、`src/utils/plugin-detector.ts` |
| C7 | 插件检测（enabled/manifests/plugins）与安全门（只读、路径排除、命令白名单、工具可见性、交互检测） | `aaronsb/obsidian-mcp-plugin` @ `df5655b` | 移植 | MIT | `src/utils/plugin-detector.ts`、`docs/tools/system.md` |
| C8 | 图遍历（neighbors/traverse/path/statistics/tag-traverse/backlinks） | `aaronsb/obsidian-mcp-plugin` @ `df5655b` | 移植 | MIT | `docs/tools/graph.md`、`src/tools/graph-search-*.ts` |
| C9 | 标签增删（frontmatter/inline/both）、路径前缀搜索、路径策略参考 | `cyanheads/obsidian-mcp-server` @ `98f57ce` | 移植/借鉴 | Apache-2.0 | README「Capability reference」（`obsidian_manage_tags`、`obsidian_manage_frontmatter`、`Path policy`）、`src/mcp-server/tools/definitions/obsidian-manage-tags.tool.ts`、`src/mcp-server/tools/definitions/obsidian-search-notes.tool.ts` |
| C10 | 插件设置通用读写（`.obsidian/plugins/<id>/data.json`、`community-plugins.json`、`core-plugins.json`、`appearance.json`、`types.json`） | 无可用来源 | **新建** | — | 检索记录见 §5 N-02；`aaronsb` 的 `src/plugin-settings.ts` 只读写自身插件设置，非通用方案 |
| C11 | 回收站（`.trash` 列出/查找/恢复/清空） | 无可用来源 | **新建** | — | 检索记录见 §5 N-05；语义依据 `Nystik-gh/ignis` 文档「deleted files go to `.trash`」与 R1 删除实现 |
| C12 | 离线链接重写（移动/重命名后服务端改写引用） | 无可用来源 | **新建** | — | 检索记录见 §5 N-01；在线路径复用 R1 companion `fileManager.renameFile` |
| C13 | 通用小队模板、`ignis-operations`/`vault-init` skills、适配器协议、审计日志 | 无可用来源 | **新建** | — | 检索记录见 §5 N-04；审计策略模型借鉴 C7/C9 |
| C14 | Multica 小队/技能/MCP/自动化编排 | `multica-ai/multica` @ `568ef1a` | 复用（平台能力，不复制代码） | Apache-2.0 + 附加条件 | `server/cmd/multica/{cmd_squad,cmd_skill,cmd_autopilot,cmd_agent,cmd_agent_mcp}.go`；`apps/docs/content/docs/{skills,squads,autopilots,multica-mcp}.zh.mdx` |
| C15 | Canvas 语义编辑候选（未采用） | `guanweiqiang/obsidian-canvas-mcp`（★1，无许可证） | 拒绝 | — | 不成熟、无许可证；O8-Q 列 v2 |

---

## 8. 一致性核对（AC-G3）

- **逐格一致**：§3 总览矩阵逐格复制 PRD §8.1；§4 每格 `来源` 列与 §3 相同，未合并、未新增、未删除任何格；§6 保留 §8.2 的 7 个 v2 行与负向 `O14-X`。
- **计数**：v1 矩阵格 73（O1 6 + O2 6 + O3 6 + O4 6 + O5 6 + O6 5 + O7 6 + O8 5 + O9 6 + O10 3 + O11 3 + O12 2 + O13 4 + O14 3 + O15 4 + O16 2）；v1 AC 72（`AC-O6W` 覆盖 `O6-W`+`O6-D`）；负向格 1（`O14-X`）；v2 行 7。
- **ref 可解析**（2026-12-27 经 `gh api repos/<owner>/<repo>/commits/<ref>` 复核）：`a0e793f` → `a0e793f110bfd63789b026eff90315ab8741d356`；`10ad585` → `10ad585a545d1ce5891d1b207f4b6516925bc15b`；`df5655b` → `df5655be17643f3dfa92a2fc69124d63745e1841`；`98f57ce` → `98f57ce1626dff22b9ab5dfe3d135745ff911511`；`568ef1a` → `568ef1a0b7d0eee26f6221e893c09ad3d9004760`；`ef36bf3` → `ef36bf3a7ec4a05a728e4e474d5a448c3aa33c0d`。
- **许可证一致**：R1/A/C/C2 为 MIT/Apache-2.0（`gh api repos/<repo>` 的 `license.spdx_id` 与 LICENSE 原文一致）；R2 的 LICENSE 原文为 GNU AGPL v3 or later（GitHub API 因文件头为项目声明而标 `NOASSERTION`），R3 的 LICENSE 原文为 Apache-2.0 + 附加条件（同样标 `NOASSERTION`），两者均以 LICENSE 原文为准；C15 无 LICENSE 文件（`license: null`），因此拒绝采用。
- **新建检索**：§5 的 5 个编号覆盖全部 15 个含 `新` 的 v1 格（O2-M、O3-M、O5-X、O7-W、O7-M、O8-W、O8-E、O11-W、O11-E、O13-X、O13-E、O15-R、O15-Q、O15-D、O15-E），每个至少 2 条检索链接并写明理由。
