# Ignis Agent Squad skill 包

Multica workspace skill 包：用 Ignis 插件的 MCP 工具组合覆盖矩阵原语，不写死 vault、用户名、目录结构或密钥（PRD AC-G2、契约 §9.1、架构 D7）。本目录是唯一来源——改 skill 改这里，不直接改工作区里的副本。

## 包含的 skill

| Skill | 类型 | 用途 | 引用格 |
|---|---|---|---|
| `ignis-operations` | 核心 | 原语速查（O1–O16 × R/Q/W/M/D/X/E）、安全门、错误恢复、组合流程 | 全部 v1 矩阵格 + `audit_list`（AC-G4） |
| `ignis-vault-init` | 示例 | 按调用方给定的结构建目录与模板笔记；dry-run、执行、回滚 | O1-R, O2-R, O2-W, O2-D, O3-R, O3-W, O3-D, O5-R, O5-W, O13-E, O15-R, O15-Q, O15-D |
| `ignis-vault-audit` | 示例 | 只读健康巡检：概况、断链、回收站、链接图；供 E6 autopilot 使用 | O1-R, O6-R, O7-Q, O7-E, O13-E, O15-R, O15-E（触发入口 E6） |

> PRD §11 / §12 中的 `vault-init` 按架构 D7 的命名规则写作 `ignis-vault-init`；核心 skill 与示例 skill 使用同一命名约定。

## 安装（导入并挂载）

前置：插件已按 `templates/e5-mcp/README.md` 配为 workspace MCP 并挂到目标 agent；否则运行中看不到这些工具。

### 方式 A：合入 main 后按 GitHub URL 导入（推荐）

```bash
multica skill import --url https://github.com/Self-Command/ignis-agent-squad/tree/main/skills/ignis-operations --output json
multica skill import --url https://github.com/Self-Command/ignis-agent-squad/tree/main/skills/ignis-vault-init --output json
multica skill import --url https://github.com/Self-Command/ignis-agent-squad/tree/main/skills/ignis-vault-audit --output json
multica skill list --output json
```

从返回的 `skill.id`（或 `skill list` 输出）记下每个 skill 的 id。重复导入默认 `--on-conflict fail`；更新自己导入过的同名 skill 时加 `--on-conflict overwrite`。

### 方式 B：本地打包后导入（合并前可用）

```bash
python -m zipfile -c ignis-operations.zip skills/ignis-operations
multica skill import --file ./ignis-operations.zip --output json
rm ./ignis-operations.zip
```

打包命令已验证：生成的 zip 内含 `ignis-operations/SKILL.md`（目录包装层可被导入端点接受，名称与描述取自 `SKILL.md` frontmatter）。三个 skill 分别打包、分别导入；生成的 zip 不要提交。

### 绑定到 agent

```bash
multica agent skills add <agent-id> --skill-ids <skill-id> --output json
multica agent skills list <agent-id> --output json
```

`add` 是追加；`set` 会整表替换（只传一个 id 会清掉已有绑定），不要拿 `set` 当追加用。绑定后以 `agent skills list` 里出现目标 skill id 为准。小队各 agent 的绑定见 `templates/squad/README.md`。

## 约定（D7 / 契约 §9.1，CI 可扫描）

1. **只允许两种引用**：MCP 工具名（如 `folder_create`）或相对插件 `BASE`（`/api/ext/local-rest-api`）的 REST 路径（如 `POST /folders`）。禁止出现 Ignis 管理面地址或宿主文件系统路径。
2. **零硬编码**：不写死 vault 名、用户名、目录结构、业务路径；所有可变值来自工具参数或 issue 上下文。
3. **不携带密钥**：skill 文本不出现 token 或密钥值；鉴权由 MCP 配置承担（见 `templates/e5-mcp/`）。
4. **格标注**：步骤或表格标注所用矩阵格与工具名（如 `O2-W folder_create`），便于 AC-G6 追溯。
5. **零代码扩展**：新业务用法 = 新增 `skills/ignis-<domain>/SKILL.md`；插件 catalog 与代码不变（AC-E1 以 `git diff` 为空为准）。

## 新增一个 skill（AC-E1 零代码扩展）

1. 新建 `skills/ignis-<domain>/SKILL.md`。frontmatter 写 `name`（与目录同名）与 `description`（说明何时加载，包含触发词）。
2. 正文写清：输入来源（issue 或对话，不写死）、步骤（每步标注矩阵格 + 已有 MCP 工具名）、安全规则、报告格式。
3. 只用已存在的工具：用 `capabilities_list` 或 MCP `tools/list` 查可用工具；缺少所需原语时停下来提需求，不要在 skill 里绕路。
4. 自检：目录内无管理面路径、无真实 vault/目录/用户名、无密钥；步骤都有格标注。
5. 导入并绑定后跑一次真实任务：`git diff` 应为空（插件代码未改）；`multica skill list --output json` 可见该 skill。

## 验证状态

- 内容依据：`docs/api/plugin-api-contract.md`（main `7fa336a`，含 PR #10 的 R1–R6 校订与 §1.10 附加式 schema 扩展注）、`docs/architecture/0001-ignis-agent-squad-v1.md` §4 D7，以及 PR #10 分支 `agent/valve/d41989cf391f`（`d5931dd`）实现。
- 已对照实现（静态 + 本地）：79 个 MCP 工具名、REST 方法与路径、错误码、env/header 名与实现一致；73/73 v1 格覆盖；目录结构与 frontmatter；本地打包命令（zip 内含 `ignis-operations/SKILL.md`）；Multica CLI 参数按 `multica 0.14.1 --help` 核对；`tools/list` 探针确认 79 工具及上游工具附加声明的可选 v1 参数；`npm run test:v1` 在 PR #10 代码上 45/45 通过（Node v24.22.2）。工具与参数见 `ignis-operations` 的「MCP 工具与参数」。
- **blocked（真实环境）**：在真实 Ignis + Multica 工作区导入并运行 skill（AC-E1、AC-E5）；`${IGNIS_API_KEY}` 在真实 MCP 会话中的展开（AC-E5）；E6 autopilot 端到端（AC-E6）。需运行中的插件（PR #10 部署）与部署环境；未实测前不写作已验证。
