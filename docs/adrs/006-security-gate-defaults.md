# ADR-006: G4 安全门默认集——单一门管道在 handler 之前执行（G4）
Date: 2026-12-27 · Status: Accepted
Deciders: Operator @hualuo9700（DEV-149 → done）· Informed by: RFC-0001
Supersedes: — · Superseded by: —

## Context
PRD G4 要求只读模式、路径允许/禁止清单、破坏性确认、审计日志、密钥隔离横切所有写操作；上游 R1 没有统一门与审计。候选：逐 handler 自检（上游形态，漏检不可见）vs 单一门管道（选定）；只读默认 `true` vs `false`（选定 `false`，否则首次上手无法写入，PRD S3 不成立）。

## Decision
We will run every operation through one guard pipeline — auth → vault → readOnly → path → confirm → audit → handler — before the handler, with defaults: `readOnly=false`; `.git/**` permanently denied; `.trash/**` reserved for O15; `.obsidian/**` whitelist only (ADR-007); irreversible operations require `confirm`; audit fail-closed; `allowPublicRoutes=false` (ADR-008).

## Consequences
Good: 新 op 登记即自动受 G4 约束；拒绝用例（只读/路径/确认）集中测试一次覆盖全部 op（AC-G4）；写前 intent 落盘失败即拒绝写入，不会出现无记录的成功写。
Bad: 每次写多两次审计文件 I/O（intent + result），单小队负载可忽略但需在验收中观测；相对上游是刻意偏离（`permanent=true` 删除需确认、公共扩展路由默认关），须在 `FORK.md` 记录并由测试钉住；审计是本地追加式 JSONL（10 MiB × 10 轮转），不是防篡改存储，也不远端归档。
Neutral: `audit.reads=false` 默认不记读操作；审计落 `ctx.dataDir/audit.jsonl`，永不记录文件内容、请求体、header 原值、API key；鉴权沿用上游 Bearer，比较改为 `crypto.timingSafeEqual`；`confirm` 必须与目标标识逐字节相等，不用布尔 `force`。

## Revisit triggers
- 验收观测到审计 I/O 对写延迟有用户可见影响 → 评估批量/异步写，但保持写前 intent 的 fail-closed 语义。
- 同一 vault 出现多用户或多小队 → 审计需要个体身份（当前仅记 `bearer`）。
- 发现任何绕过 `policy.run()` 的写路径 → 视为 AC-G4 回归，停止并修复。
- Operator 要求开启公共扩展路由、关闭确认门或关闭只读 → 按 ADR-008 / ADR-005 / 新 ADR 单独决定，不改本默认集。
