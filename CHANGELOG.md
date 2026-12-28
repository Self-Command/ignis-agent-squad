# Changelog

All notable changes to this project are documented here.
Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) · Versioning: [SemVer](https://semver.org/).
Entries are derived from [Conventional Commits](https://www.conventionalcommits.org/) (`feat` → Added, `fix` → Fixed, `docs` → Documentation; security-relevant changes → Security).

## [Unreleased]

## [1.1.0] - 2026-12-28

### Fixed

- MCP tool results keep `structuredContent` a JSON object, so strict MCP clients validate `tools/call` again: `search_simple` and `search_query` now return `{ items: [...] }` (text content mirrors the same JSON) instead of a top-level array, and other non-object results (e.g. a `vault_read` frontmatter target holding an array) omit `structuredContent` and stay in text content. Pagination remains in `_meta.pagination`; REST response shapes are unchanged.
- `POST /search` with the contract media type `application/vnd.olrapi.jsonlogic+json` now evaluates the real request body. Ignis's Express JSON middleware leaves `req.body` as an empty-object placeholder for vendor `+json` types, which previously made every rule return `[]`. Malformed or non-object bodies return `400 40094 INVALID_JSON` instead of a silent `[]`; the same raw-body fix covers `application/vnd.olrapi.patch-instruction+json` PATCH bodies.
- Removing the last frontmatter tag (`tag.remove`) no longer writes unparseable YAML: empty arrays/objects are serialized inline (`tags: []`, `key: {}`) instead of `key:\n  []`. The same fix keeps `property.set` with `[]`/`{}` values readable (`yaml.js` is now the fifth upstream-file seam — see `FORK.md`).
- REST targeted reads (`GET /vault/{path}/heading|block|frontmatter` and the `/active` alias) forward `Target-Scope` (`content` / `marker` / `markerAndContent`), matching MCP `vault_read` `scope`.
- `vault.create` enables `local-rest-api` for the new vault so it appears in `GET /vaults` and is manageable through the API (AC-O1W). `server.plugins.enable` / `server.plugins.disable` accept an explicit target vault via `?vault=` or the MCP `vault` argument, even when that vault is not yet in the plugin's enabled list.

### Security

- Every operation now runs one guard pipeline before its handler: Bearer auth → vault resolution → read-only gate → parameter validation → path gate → confirm gate → feature policy gate → audit → handler. New operations inherit every gate by registering in the Operation Catalog.
- `readOnly` mode (`readOnly=false` by default) rejects every mutating operation with `40301 READ_ONLY_MODE` before the handler runs and before parameters are validated.
- Irreversible operations require `confirm` equal to the target identifier: `permanent=true` file and folder deletes (`confirm=<normalized vault-relative path>`), `trash.purge` (`confirm=<vault id>` or `<trashPath>`), and `vault.delete` (`confirm=<vault name>`). Missing `confirm` returns `40092`; a mismatch returns `40093`.
- Vault deletion is disabled by default (`allowVaultDelete=false`). Enabling it still requires `confirm=<vault name>`; while disabled the call returns `40303 VAULT_DELETE_DISABLED`.
- Path gate: `.git/**` is always denied; `.trash/**` is reserved for trash operations; `.obsidian/**` writes are limited to five whitelisted paths (`community-plugins.json`, `core-plugins.json`, `appearance.json`, `types.json`, `plugins/<id>/data.json`). Everything else returns `40302 PATH_FORBIDDEN`.
- Seed-and-verify audit: every mutating operation writes an `intent` record before the handler and a `result` record after, in `ctx.dataDir/audit.jsonl`. If the `intent` record cannot be written, the write is refused with `50305 AUDIT_UNAVAILABLE`. Audit records never contain file content, request or response bodies, header values, API keys, or the submitted `confirm` value.
- Writes to whitelisted `.obsidian` config files are validated before writing (invalid JSON returns `40094` and leaves the file untouched), backed up to `ctx.dataDir/backups/`, and written atomically; responses carry `X-Needs-Reload: true`.
- Public extension routes registered with `addPublicRoute()` return `40305 PUBLIC_ROUTE_DISABLED` by default (`allowPublicRoutes=false`). Authenticated `addRoute()` routes and ExtensionBridge MCP tools are unchanged.
- The plugin exposes no arbitrary code evaluation and no proxy for Ignis `/api/exec` or `/api/proxy`: neither path is in the admin allowlist, and calls to `/exec` or `/proxy` on the plugin surface return `40400`. Ignis admin calls go through a fixed loopback allowlist (`127.0.0.1:${ctx.config.port}`) with no generic forwarder.
- Binary reads and writes over MCP are capped at 1 MiB; larger payloads return `41310 PAYLOAD_TOO_LARGE` with a `hint` to use the REST endpoint.

### Changed

- **Breaking (relative to upstream `Sxin0v0/obsidian-ignis-rest-api` v1.0.0):** `DELETE /vault/{path}?permanent=true` and `DELETE /folders?permanent=true` now require `confirm=<path>`; before the change, `permanent=true` deleted without confirmation. Migrate: add `confirm=<normalized vault-relative path>` (MCP: the `confirm` argument on `vault_delete` / `folder_delete`).
- **Breaking:** `vault.delete` / MCP `vault_remove` returns `40303` until `allowVaultDelete=true` is configured, even with a correct `confirm`.
- **Breaking:** `command.execute` / MCP `command_execute` requires the command id in `commandAllowlist`; the default is an empty list, so every command is refused with `40304 COMMAND_NOT_ALLOWED` until you add ids (see README「命令白名单」).
- **Breaking:** extension routes registered with `addPublicRoute()` return `40305` unless `allowPublicRoutes=true` is configured.
- **Breaking:** `Accept: text/html` reads return `50301 BRIDGE_OFFLINE` when no Ignis browser tab is connected, instead of an upstream fallback HTML render. Open the vault's Ignis tab for rendered Markdown, or read Markdown with `Accept: text/markdown`.
- `ifMatch` mismatch on `PATCH /vault/{path}` and MCP `vault_patch` returns `409` with `errorCode: 40930 STALE_VERSION` (transport-level mapping; library-level `412` behaviour and upstream tests are unchanged). Re-read the document map to get the current `version` and retry.
- MCP tool errors return `isError: true` with structured JSON text (`errorCode`, `message`, `details`, `hint`, `requestId`). REST errors gain a top-level `requestId` and the `X-Request-Id` response header.
- New list endpoints return `{ items, total, limit, offset, hasMore }`; upstream-shaped endpoints (`GET /vault/{path}` directory, `/search/simple/`, `/search`, `/tags/`, `/commands/`) keep their body shape and expose pagination through `X-Total-Count` / `X-Limit` / `X-Offset` / `X-Has-More` headers and MCP `_meta.pagination`.
- `vault.refresh` returns `429 REFRESH_COOLDOWN` (`errorCode: 42900`, `Retry-After` header) within the 10-second cooldown.
- Listing and search results omit `.obsidian`, `.trash`, `.git`, and `node_modules`.
- `plugin.enable` / `plugin.disable` use the browser companion when online (`needsReload: false`); offline they update `community-plugins.json` with a backup and return `needsReload: true`.

### Added

- `scripts/multica/provision-ignis-squad.mjs`: idempotent one-command provisioning for the Ignis squad in a Multica workspace. Imports the 3 skills, creates/reuses workspace MCP `ignis` (`Authorization: Bearer ${IGNIS_API_KEY}`), creates/updates the 4 agents with skill bindings, MCP mounts and `IGNIS_API_KEY` custom_env, creates the squad roster with instructions and roles, optionally creates the E6 autopilot and schedule trigger, then verifies the result. Supports `--help`, `--dry-run`, `--apply`; keys come from `IGNIS_API_KEY` or a 0600 file and are never logged or passed on command lines. Tests: `scripts/multica/tests/`.
- `scripts/multica/provision-ignis-squad.mjs --agent-provision`: agent-session-safe provisioning path. Multica rejects `workspace mcp add/update`, `agent env get/set` and `agent update --mcp-config-file` for agent sessions (403), while `multica agent create` accepts `--custom-env-file` and `--mcp-config-file`. The flag creates agents with their own `mcp_config` (`mcpServers.<name>`) and `IGNIS_API_KEY`, skips the workspace MCP library, replaces agents that lack either by archiving the old agent (never deleting) and creating a same-name replacement, migrates skill bindings, squad roles and squad leader, removes stale archived squad members, and verifies via `agent list --include-archived` (`mcp_config_redacted`, `has_custom_env`, `custom_env_key_count`) plus a duplicate-active-agent check. A second run mutates nothing.
- Plugin fork at `plugins/obsidian-ignis-rest-api/` (fork version `1.1.0`), based on `Sxin0v0/obsidian-ignis-rest-api` v1.0.0 (MIT), covering the 73 v1 matrix cells (16 objects × 7 operation families) through one Operation Catalog: 81 operations (79 fixed core ops, 79 MCP tools, plus 2 dynamic extension ops) with thin REST and MCP adapters.
- REST endpoint families: `/vaults` (list, info, create, rename, delete, refresh, export), `/folders` (create, move, copy, delete, tree, stat, export), `/properties` and `/properties/types`, `/tags` write endpoints and `/tags/export`, `/graph/links`, `/graph/query`, `/graph/broken-links`, `/canvas` and `/canvas/validate`, `/bases`, `/base`, `/base/query`, `/base/export`, `/base/validate`, `/dataview`, `/dataview/query`, `/plugins` (list, enable/disable, settings, config, backups), `/trash` (list, find, restore, purge, export), `/server` (settings, plugins), `/extensions`, `/capabilities`, `/ui/active`, and `/audit`.
- New MCP tools alongside the preserved upstream 18 tools (61 in total): `vaults_list`, `vault_info`, `vault_create`, `vault_rename`, `vault_remove`, `vault_refresh`, `vault_export`, `folder_tree`, `folder_stat`, `folder_create`, `folder_move`, `folder_copy`, `folder_delete`, `folder_export`, `attachment_search`, `property_list`, `property_set`, `property_add`, `property_delete`, `property_types_get`, `property_types_set`, `tag_add`, `tag_remove`, `tag_export`, `link_list`, `graph_query`, `link_broken`, `canvas_read`, `canvas_write`, `canvas_validate`, `base_list`, `base_read`, `base_query`, `base_create`, `base_export`, `base_validate`, `dataview_detect`, `dataview_query`, `plugin_list`, `plugin_enable`, `plugin_disable`, `plugin_settings_get`, `plugin_settings_set`, `plugin_config_get`, `plugin_config_set`, `plugin_backup_list`, `plugin_backup_restore`, `trash_list`, `trash_find`, `trash_restore`, `trash_purge`, `trash_export`, `server_settings_get`, `server_settings_update`, `server_plugins_list`, `server_plugin_enable`, `server_plugin_disable`, `extension_list`, `capabilities_list`, `ui_render`, and `audit_list`.
- Trash operations on `.trash`: list entries, find by original path, restore (returns `40920` on conflict unless `overwrite=true`, which moves the existing target to `.trash`), purge a single entry or the whole trash with `confirm`, and export the listing as JSON.
- Offline link rewriting on file and folder move/rename when no browser tab is connected; `allowBrokenLinks=true` skips rewriting and returns warnings. Responses report `linksRewritten`, `X-Links-Rewritten`, and `X-Link-Warnings`.
- Obsidian plugin and config management with backups: read and write `plugins/<id>/settings` (`data.json`, shallow merge or replace), read and write whitelisted config files, list backups, and restore a backup byte-for-byte.
- Ignis server management through the same authenticated entry: read whitelisted server settings (masked, env-only keys excluded), update whitelisted settings with full local validation, list server plugins, and enable/disable them per vault.
- Capability discovery: `GET /capabilities` and MCP `capabilities_list` report core operations, adapters with availability, and extensions for the resolved vault. `GET /extensions` and MCP `extension_list` list ExtensionBridge registrations.
- Audit export: `GET /audit` (with `format=json` or `format=jsonl`) and MCP `audit_list`, filterable by `op`, `vault`, `phase`, `outcome`, `requestId`, `from`, and `to`.
- Structured patch and document-map support via the preserved upstream routes, plus `ifMatch` on `property.set`, `property.add`, and `property.delete`.
- New response headers: `X-Request-Id`, `X-Needs-Reload`, `X-Links-Rewritten`, `X-Link-Warnings`, `X-Awaiting-User-Interaction`, and pagination headers.

### Fixed

- Browser companion `dataview.query`: unwrap the Dataview 0.5.x `api.query()` Result wrapper `{ successful, value }` (a failed Result now maps to `40091` / `INVALID_DQL` instead of silently returning an empty result).
- Browser companion `bases.query`: Obsidian 1.15.x core Bases exposes no public `api.query()`; when that method is absent the companion now invokes the plugin's registered `base:query` CLI handler through `window.handleCli` and maps its JSON rows to `{ columns, rows, total }`, so `POST /base/query` and `GET /base/export` return real view rows instead of `503` / `50303`. Real-runtime behaviour pinned by `tests-v1/companion-adapters.test.js`.
- `vault.rename` now migrates the plugin's `enabledVaults` list across a rename (disable the old id before Ignis moves the directory, enable the new id after, roll the old id back if the rename fails; `defaultVault` follows the rename). Previously the renamed vault stayed unreadable (`40401 not enabled`) until `server.plugins.enable?vault=<new>` or a restart, because Ignis `/api/vault/rename` only moves the directory.
- `vault.delete` now removes the vault from `enabledVaults` before Ignis removes the directory (and re-enables it if the remove fails; clears `defaultVault` when it named the deleted vault). Previously the deleted vault stayed in `GET /vaults` until a plugin restart. Pinned by `tests-v1/vault-lifecycle-enabled.test.js`.

### Documentation

- `templates/squad/README.md`, `templates/e5-mcp/README.md`, `templates/README.md`, root `README.md`: document the `--agent-provision` path (per-agent `mcp_config` at `agent create`, archive-and-replace semantics, verification via `agent list`), and record the 2026-12-28 real-workspace end-to-end run (79 Ignis MCP tools visible in an `ignis-analyst` run; `vaults_list` / `capabilities_list` succeeded).
- `templates/squad/README.md`: script usage first (`scripts/multica/provision-ignis-squad.mjs` with `--dry-run` / `--apply` / `--with-autopilot`, parameters, permissions, exit codes), manual creation steps kept as troubleshooting; root `README.md` and `templates/README.md` link to the script.
- `README.md`: install the plugin into Ignis, configure the Multica workspace MCP server and agent key, first-write quickstart, configuration reference, security defaults and command allowlist, operation cheatsheet, online/offline matrix, troubleshooting, and development commands.
- `docs/research/source-map.md`: provenance for all 16 × 7 matrix cells, aligned cell-by-cell with PRD §8, with pinned refs, licenses, and search evidence for every new cell.
- `docs/api/plugin-api-contract.md`: field-level REST and MCP contract for the v1 coverage matrix.
- `docs/product/0001-ignis-agent-squad.md`: requirements spec (coverage matrix, extension entries, acceptance criteria).
- `docs/architecture/0001-ignis-agent-squad-v1.md`, `docs/rfcs/0001-ignis-agent-squad-v1.md`, and `docs/adrs/001`–`009`: architecture design, decision record, and one-way-door ADRs.
- `plugins/obsidian-ignis-rest-api/FORK.md`: upstream pin, the four seam changes, fork additions, upstream deviations, and sync procedure.

[Unreleased]: https://github.com/Self-Command/ignis-agent-squad/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/Self-Command/ignis-agent-squad/releases/tag/v1.1.0
