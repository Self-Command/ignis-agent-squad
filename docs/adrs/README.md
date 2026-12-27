# Architecture Decision Records

Append-only history of consequential decisions. Filing rules live in the `adr` skill; the short version: within a day of the decision, good AND bad consequences, supersede instead of edit.

| # | Title | Date | Status | Tags |
|---|---|---|---|---|
| [ADR-001](001-operation-catalog-single-source.md) | Operation Catalog 作为唯一操作源，REST 与 MCP 为薄适配 | 2026-12-27 | Accepted | architecture, catalog, api |
| [ADR-002](002-ignis-plugin-fork-location.md) | 插件 fork 落在本仓库 `plugins/obsidian-ignis-rest-api/`（Q4） | 2026-12-27 | Accepted | fork, licensing, upstream-sync |
| [ADR-003](003-plugin-api-key-delivery.md) | 插件 API Key 经 agent `custom_env` 与 MCP header 引用交付（Q5） | 2026-12-27 | Accepted | security, secrets, multica, mcp |
| [ADR-004](004-o14-admin-plane-loopback-adapter.md) | O14 管理面经回环白名单适配器纳入，排除 `/api/exec` 与 `/api/proxy`（Q1） | 2026-12-27 | Accepted | o14, security, agpl, admin |
| [ADR-005](005-vault-delete-disabled-by-default.md) | Vault 删除默认禁用，开启后必须 `confirm=<vault 名>`（Q11） | 2026-12-27 | Accepted | safety, data-loss, vault |
| [ADR-006](006-security-gate-defaults.md) | G4 安全门默认集——单一门管道在 handler 之前执行（G4） | 2026-12-27 | Accepted | security, guards, audit |
| [ADR-007](007-obsidian-write-whitelist.md) | `.obsidian/**` 写入只允许五类白名单路径（Q10） | 2026-12-27 | Accepted | security, path-policy, obsidian |
| [ADR-008](008-public-extension-routes-disabled.md) | E3 公共扩展路由默认禁用（E3，偏离上游） | 2026-12-27 | Accepted | security, extensions, upstream-deviation |
| [ADR-009](009-multica-at-rest-encryption.md) | Multica 静态加密：部署 `MULTICA_DATA_KEY_KMS_KEY_ID`，否则明示明文风险 | 2026-12-27 | Accepted | security, secrets, multica, ops |
