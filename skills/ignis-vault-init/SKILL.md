---
name: ignis-vault-init
description: 按调用方给出的结构初始化 Ignis/Obsidian vault：创建文件夹、按模板生成笔记、设置 frontmatter 属性；先 dry-run 再执行，可经 .trash 回滚。适用于「建目录结构」「按模板批量建笔记」「把一个结构应用到 vault」这类任务。
---

# Vault 初始化与目录结构（ignis-vault-init）

按调用方在 issue 或对话里给出的结构，在现有 vault 中创建文件夹、按模板生成笔记并设置属性。**先 dry-run，后执行；只创建计划内的内容，绝不覆盖已有内容。**

## 输入（从 issue 或对话读取，不在本 skill 写死）

- 目标 vault（MCP 配置未固定时由调用方给出）
- `folders`：要创建的目录路径列表
- `notes`：每篇笔记的 `path`、内容来源（内联 `content`，或模板路径 + 占位符替换，如 `{{title}}`、`{{date}}`）、`properties`（键值）
- 是否允许覆盖已存在的笔记（默认否）

缺少输入时先问调用方；不要编造目录结构或业务路径。

## 步骤

1. **能力与策略检查**（O13-E `capabilities_list`）：确认目标 vault 已解析；若 `policy.readOnly` 为 `true`，写操作会被 `40301` 拒绝，直接报告并停止。
2. **读取现状**（O1-R `vault_info`；O2-R `folder_stat`）：对 `folders` 逐项与每个 `notes.path` 查 `folder_stat { path }`——存在则返回 `type`，`40400` 表示不存在；需要看全貌时用 `folder_tree`（O2-R，注意 `hasMore`）。
3. **Dry-run 计划**（不写任何内容）：列出
   - 将创建（`create`）的文件夹与笔记；
   - 已存在、将跳过（`skip`）的文件夹（`folder_create` 幂等）；
   - 已存在、将冲突（`conflict`）的笔记（默认不覆盖）；
   - 将写入的属性（键与值类型）。
   把计划交给调用方确认；**未确认前不执行第 4–6 步**。
4. **执行——文件夹**（O2-W `folder_create`）：按路径从父到子依次创建；记录返回的 `created:true/false`。`40920` 表示同名文件已存在，记入冲突并继续其它项。
5. **执行——笔记**（O3-R `vault_read` 读模板 → O3-W `vault_write`）：只写 dry-run 中不存在的笔记，或调用方明确允许覆盖的笔记。内容来自模板替换或内联内容。`40005` 表示 frontmatter YAML 非法，文件未改变，修正后重试。
6. **执行——属性**（O5-W `property_set`）：对已写入的笔记按计划设置属性；`value` 支持 string/number/boolean/array/object（不支持 `null`）。
7. **读回验证**（O3-R `vault_read`；O5-R `property_list`）：逐篇确认笔记存在、frontmatter 键值正确；有差异就报告，不要声称成功。

## 回滚

回滚只撤销**本次创建**的内容，按逆序执行，默认进 `.trash` 可恢复（O15-D）。

1. 先删本次创建的笔记：`vault_delete { path }`（O3-D，默认进 `.trash`）；随后用 `trash_find { path }`（O15-Q）记下回收项的 `trashPath`，写进报告。
2. 再删本次创建且只含本次内容的文件夹：`folder_delete { path, recursive: true }`（O2-D）；返回 `trashedTo` 记入报告。不要对含原有内容的文件夹用 `recursive:true`。
3. 若误删或覆盖了原有内容：`trash_list` 或 `trash_find { path }`（O15-R / O15-Q）找到回收项 → `trash_restore { trashPath, destination? }`（O15-D）恢复。`40920` 表示原路径被占用：先与调用方确认，再决定是否传 `overwrite:true`（现有目标会先移入 `.trash`，返回 `displacedTo`）。
4. 读回确认（`folder_stat` / `vault_read`；`40400` = 已不存在）。
5. 不要把 `permanent:true` 或 `trash_purge` 当作回滚手段；不可恢复操作不在本 skill 范围内。

## 安全规则

- 写前必须 dry-run 并得到调用方确认；未确认不写。
- 不覆盖既有笔记（`vault_write` 是整替换）；默认跳过并列入报告。需要修改既有笔记时改用 `vault_patch`（O3-W）并带 `ifMatch`。
- 不删除、不移动预先存在的内容；回滚只针对本次创建项。
- 不更新 `.obsidian` 配置、不启停插件、不改服务器设置（不在本 skill 范围）。
- 不把密钥或完整笔记正文写进评论；报告只用路径、计数与工具返回字段。

## 报告格式

- 计划：将创建 / 将跳过 / 冲突（逐条路径）。
- 执行结果：`created` / `skipped` / `conflicts` / `properties`，每项带返回字段。
- 验证：读回结果。
- 回滚：逆序步骤与回收位置（`trashedTo` 或 `trashPath`）；说明可从 `.trash` 恢复。

## 依据与验证状态

- 依据：`docs/api/plugin-api-contract.md`（main `7fa336a`，含 PR #10 的 R1–R6 校订与 §1.10 附加式 schema 扩展注）矩阵格 O1-R、O2-R、O2-W、O2-D、O3-R、O3-W、O3-D、O5-R、O5-W、O13-E、O15-R、O15-Q、O15-D。
- 已对照实现（静态 + 本地 harness）：所用工具名、参数与错误码与 PR #10（`d5931dd`）一致；`tests-v1` 覆盖 folder/property/trash 等路径，45/45 通过（Node v24.22.2）。
- 状态：**blocked（真实环境）**——尚未在真实 Ignis 上执行本 skill 的 dry-run → 写入 → 回滚全流程（AC-E1 实测待部署环境与 DEV-153）。
