# ADR-005: Vault 删除默认禁用，开启后必须 `confirm=<vault 名>`（Q11）
Date: 2026-12-27 · Status: Accepted
Deciders: Operator @hualuo9700（DEV-149 → done）· Informed by: RFC-0001
Supersedes: — · Superseded by: —

## Context
Ignis 的 `/api/vault/remove` 是 `fs.rm recursive force`，不可恢复；PRD G-B 要求不可恢复操作默认禁用或必须显式确认。候选：A 默认 `allowVaultDelete=false`，开启后必须 `confirm=<vault 名>` 并审计（选定）；B 默认允许、仅需确认。PRD 终止条件 K3：发生一次不可恢复数据丢失即停用写操作、退回只读。

## Decision
We will ship `allowVaultDelete=false` by default; when an operator enables it, `vault.delete` requires `confirm` equal to the vault name (exact, case-sensitive) and writes an audit record for both intent and result.

## Consequences
Good: 默认配置下任何 agent 运行都无法删除 vault；开启删除是一次显式配置动作；每次尝试都在审计日志可查。
Bad: Operator 经插件删除 vault 前必须改配置；确认是字符串比对，不是备份——带正确确认的删除仍不可恢复；`config.confirmDestructive=false` 可关闭确认门（仅测试/兼容诊断用），配置暴露即可能被误用，审计只能记录 `confirmUsed=false` 的事实。
Neutral: 确认缺失或不等返回 400，功能关闭返回 403；`vault.create/rename/remove/refresh` 经同一 `admin.js` 适配器。

## Revisit triggers
- 插件获得备份/快照原语 → 重新评估是否要求删除前自动备份。
- 同一 Ignis 实例出现第二个使用者或第二个小队 → 重新评估 `allowVaultDelete` 与 `confirmDestructive` 的访问边界。
- 发生任何未经确认的 vault 删除 → 立即修复并复核门管道（AC-G4 回归）。
