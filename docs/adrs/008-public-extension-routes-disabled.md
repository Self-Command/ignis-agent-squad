# ADR-008: E3 公共扩展路由默认禁用（E3，偏离上游）
Date: 2026-12-27 · Status: Accepted
Deciders: Operator @hualuo9700（DEV-149 → done）· Informed by: RFC-0001
Supersedes: — · Superseded by: —

## Context
上游 R1 对 `authenticated=false` 的扩展路由在鉴权门之前分发（`routes.js:63`），第三方插件可经 `getPublicApi().addPublicRoute()` 注册无鉴权路由。PRD G4 要求所有写操作经受鉴权。候选：A 默认禁用 `allowPublicRoutes=false`，需要时显式开启（选定）；B 保持上游放行。

## Decision
We will set `allowPublicRoutes=false` by default: routes registered through `getPublicApi().addPublicRoute()` return 403 unless an operator explicitly enables them; authenticated `addRoute()` extensions and the `ExtensionBridge` wire format are unchanged.

## Consequences
Good: 默认关闭一个位于自托管实例插件上的无鉴权入口；G4「所有写经受鉴权」在默认配置成立；需要公共路由的部署可以显式开启。
Bad: 依赖公共路由的第三方扩展在默认配置下收到 403，需 Operator 开启 `allowPublicRoutes` 并重载；这是对上游行为的刻意偏离，须在 `FORK.md` 记录并随上游同步复核；对 AC-G5（上游 8 测试）的影响需由 DEV-152 运行 `npm test` 实测确认，本文不预判为无影响。
Neutral: 扩展工具调用经同一审计记录（只记扩展 id 与工具名，不记参数）；`addPublicRoute` 的注册与摘要仍可见。

## Revisit triggers
- 有具体扩展必须使用公共路由 → Operator 显式开启 `allowPublicRoutes=true` 并记录风险；上游提供按路由鉴权后改用。
- 上游同步改变了公共路由行为 → 复核偏离是否仍必要。
- 部署前置了已强制鉴权的反向代理 → 仍默认关闭（纵深防御），只有 Operator 明确要求才改默认。
