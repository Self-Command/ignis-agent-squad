# ADR-002: 插件 fork 落在本仓库 `plugins/obsidian-ignis-rest-api/`（Q4）
Date: 2026-12-27 · Status: Accepted
Deciders: Operator @hualuo9700（DEV-149 → done）· Informed by: RFC-0001
Supersedes: — · Superseded by: —

## Context
二开基线是上游 `Sxin0v0/obsidian-ignis-rest-api` v1.0.0（MIT，`a0e793f`）。v1 要同时演进插件实现、字段级契约（DEV-151）、skill 包与文档，并保持上游 `tests/` 8 个文件 100% 通过（AC-G5）。候选：A 本仓库 `plugins/obsidian-ignis-rest-api/` fork（选定）；B 独立仓库 fork；C npm 依赖安装（不成立：Ignis 直接 `require` `plugins/<name>/index.js`，镜像只 bind-mount 目录）。

## Decision
We will fork `Sxin0v0/obsidian-ignis-rest-api` v1.0.0 into `plugins/obsidian-ignis-rest-api/` in this repository, pin upstream at `v1.0.0@a0e793f`, keep upstream LICENSE and attribution, and sync upstream manually on demand via `FORK.md`.

## Consequences
Good: 单仓、单 CI——插件、契约、测试、skill、文档可在同一 PR 演进；AC-G3（source map）与 AC-G5（上游测试）在同一 CI 验证；上游文件只在 4 个接缝处改动（`index.js`、`routes.js`、`mcp.js`、`config.js`），同步成本有界。
Bad: 上游升级靠人工合并（`FORK.md` 维护改动清单与步骤）；fork 与上游逐日漂移——相对上游的刻意偏离（破坏性确认门、公共扩展路由默认关）与行为等价改动（`timingSafeEqual`）必须记入 `FORK.md` 并由测试钉住；companion 的 `dist/` 上游无源码，fork 引入 `obsidian/src/companion.js` 源 + 零依赖拷贝脚本，上游改动 dist 时需人工对比。
Neutral: 仓库体积增加一份上游快照；插件以 `plugin.id`（`local-rest-api`）挂载，与目录名无关；安装沿用上游 `install.sh` / bind-mount。

## Revisit triggers
- 一个季度内上游同步在 4 接缝之外产生 ≥2 次人工冲突 → 重新评估独立仓库 fork 或脱离上游。
- 本小队之外出现第二个直接消费该插件的使用者 → 重新评估独立仓库。
- 上游仓库归档、易主或许可证变化 → 评估永久自营 fork 并复核许可证记录。
- 上游发布安全修复或 C3/C4 依赖的行为变更 → 执行一次同步（触发动作，不是重开本决策）。
