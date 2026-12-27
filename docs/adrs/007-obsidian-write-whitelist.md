# ADR-007: `.obsidian/**` 写入只允许五类白名单路径（Q10）
Date: 2026-12-27 · Status: Accepted
Deciders: Operator @hualuo9700（DEV-149 → done）· Informed by: RFC-0001
Supersedes: — · Superseded by: —

## Context
`.obsidian/` 存放 Obsidian 的配置与插件状态；越界写入可能破坏工作区或引入任意插件代码。候选：允许整个 `.obsidian/**`（风险不可接受）vs 白名单（选定，按 PRD Q10 的 v1 清单）。

## Decision
We will restrict writes under `.obsidian/**` to `community-plugins.json`, `core-plugins.json`, `appearance.json`, `types.json`, and `plugins/<id>/data.json`; any other `.obsidian` path is denied with 403.

## Consequences
Good: O5-X（`types.json`）与 O11-W（插件设置、核心配置）在不开整个目录的前提下可实现；未知文件 fail-closed；`plugins/<id>/data.json` 写入前备份到 `ctx.dataDir/backups/plugins/<id>/`，O11-E 可恢复。
Bad: 其他 `.obsidian` 文件（如 `workspace.json`、`hotkeys.json`、CSS snippets）被拒绝，需要时才以配置修改 + 测试加入白名单；白名单判定依赖 `realpath` 校验父目录，符号链接、大小写或规范化边界若有漏洞即白名单绕过，须由安全测试覆盖。
Neutral: 判定顺序：结构合法 → 永久拒绝 → `.obsidian` 白名单 → `pathPolicy.allow` → `pathPolicy.deny`；`pathPolicy` 可另设全局 allow/deny。

## Revisit triggers
- 具体工作流需要白名单外的文件 → 逐项增加并附测试，不做整目录放行。
- Obsidian 变更插件设置或核心配置的文件位置/格式 → 复核白名单。
- 发现任何绕过白名单的路径（遍历、符号链接、大小写）→ 按安全缺陷修复并记录。
