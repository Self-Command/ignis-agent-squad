# ADR-004: O14 管理面经回环白名单适配器纳入，排除 `/api/exec` 与 `/api/proxy`（Q1）
Date: 2026-12-27 · Status: Accepted
Deciders: Operator @hualuo9700（DEV-149 → done）· Informed by: RFC-0001
Supersedes: — · Superseded by: —

## Context
PRD Q1 的默认范围包含 Ignis 服务器管理面：服务器设置读写（白名单键）、服务器插件按 vault 启停、Vault 生命周期（创建/重命名/删除/刷新/导出）。Ignis 是 AGPL-3.0：只消费运行时接口，不复制源码（C1）。候选：A 在插件里 `require` Ignis 内部模块（耦合内部结构、AGPL 代码链接风险、Ignis 升级即断）；B 回环 HTTP 白名单适配器 `lib/admin.js`（选定）；C 不纳入 O14（与 PRD Q1 冲突，且 O1 vault 生命周期同样依赖管理面）。

## Decision
We will implement O14-R/W/E in v1 through a fixed-allowlist loopback HTTP adapter (`lib/admin.js`) calling `127.0.0.1:${ctx.config.port}`, with no generic proxy, and exclude `/api/exec` and `/api/proxy` by construction.

## Consequences
Good: 零 AGPL 代码复制、零 Ignis 文件修改；O14 与 O1 生命周期共用一条经鉴权、门管道与审计的路径；`/api/exec`、`/api/proxy` 不在白名单表内，AC-O14X 有负向可测保证。
Bad: 每次管理调用多一次本机 HTTP 往返；依赖 Ignis 管理路由在 `10ad585` 的既有语义——Ignis 升级若改动这些路由，`admin.js` 随之失效（返回 `UPSTREAM_UNAVAILABLE` 503，不静默降级）；白名单表需人工维护；若 `ALLOWED_HOSTS` 主机检查拒绝回环请求，需沿用入站 `Host` 头或由部署侧放行；回环不可达时 O14 与 O1 的写操作不可用。
Neutral: `admin.enabled=true` 默认开启；`/api/settings` 只透出 PRD 白名单键并剔除 env-only 键（`allowedHosts`、`wsOrigins`、`proxyAllowPrivate`）；写操作先在插件内本地校验再转发（AC-O14E）。

## Revisit triggers
- Ignis 升级改动或移除白名单表中的管理路由 → 更新路由表与回归测试；语义实质变化时重新评估选项 A 或 C。
- 出现添加通用代理，或把 `/api/exec`、`/api/proxy` 纳入白名单的需求 → 新的单向门决策，默认拒绝（PRD §5、E8 红线），须 Operator 以新 ADR 决定。
- 部署形态使回环调用不可达（非 127.0.0.1 或端口分离）→ 提供配置项，或明确列为不支持的部署。
