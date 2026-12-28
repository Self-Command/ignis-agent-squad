# FORK.md — upstream pin, local changes, sync procedure

This directory is a fork of `Sxin0v0/obsidian-ignis-rest-api` used as the single
entry point for the Ignis Agent Squad v1 operation surface (contract:
`docs/api/plugin-api-contract.md`, architecture: `docs/architecture/0001-ignis-agent-squad-v1.md`).

## Upstream pin

| Field | Value |
|---|---|
| Repository | https://github.com/Sxin0v0/obsidian-ignis-rest-api |
| Tag | `v1.0.0` |
| Commit | `a0e793f110bfd63789b026eff90315ab8741d356` (`a0e793f`) |
| License | MIT (LICENSE, AUTHORS.md, NOTICE.md, UPSTREAM_LICENSE.md, THIRD_PARTY_NOTICES.md, MARKDOWN_PATCH_LICENSE.md kept verbatim) |
| Fork version | `1.1.0` (adds the v1 Operation Catalog; upstream REST/MCP compatibility preserved) |

The repository snapshot keeps upstream files unchanged except the five seams
below. Everything else is additive (new files under `server-plugin/lib/`,
`server-plugin/obsidian/src/`, `tests-v1/`, `FORK.md`).

Release versioning adds one non-code deviation: `server-plugin/obsidian/manifest.json`
keeps the fork version (`1.1.0`) in sync with `package.json`, so the `Release`
workflow's version gate passes.

## Upstream files changed at the five seams

| Seam | File | Change |
|---|---|---|
| Assembly | `server-plugin/index.js` | Wires `AuditLog`, `AdminClient`, registers the catalog (`require('./lib/operations')`), version `1.1.0` |
| REST | `server-plugin/lib/routes.js` | Request-ID + CORS additions; timingSafeEqual bearer check; public-route default deny (40305); catalog REST routes; `/vault/*` and `/active/*` mapped to catalog ops through the guard pipeline; extension route dispatch with 15s timeout; structured error bodies (`details`, `hint`, `requestId`); `rawBody` reads an unread vendor `+json` stream left behind as Express's `{}` placeholder; JSON parse failures map to `40094`; `Target-Scope` forwarded on targeted GET/HEAD; `?vault=` target for `server.plugins.enable/disable` |
| MCP | `server-plugin/lib/mcp.js` | `tools/list` merges upstream 18 tools + catalog tools (61 new) + extension tools; `tools/call` dispatches through the catalog + guard pipeline with structured error results (`isError`, `structuredContent`, `_meta.requestId`, `_meta.pagination`); upstream 18 tool names and annotations preserved verbatim, input schemas extended additively with the optional v1 catalog parameters (difference #8) |
| Config | `server-plugin/lib/config.js` | New keys `readOnly`, `pathPolicy`, `allowVaultDelete`, `confirmDestructive`, `allowPublicRoutes`, `admin`, `commandAllowlist`, `audit` + `IGNIS_LOCAL_REST_API_*` env mapping |
| YAML dump | `server-plugin/lib/yaml.js` | `dumpYaml` keeps empty arrays/objects inline (`key: []` / `key: {}`); before, nested empty collections serialized as `key:\n  []`, which `parseYaml` rejects, so removing the last frontmatter tag wrote a file the plugin could no longer read (F-02) |

Untouched upstream files include `errors.js`, `vault.js`, `service.js`,
`markdown.js`, `markdown-compat.js`, `search.js`, `mime.js`,
`extensions.js`, `browser-rpc.js`, all 8 upstream test files, docs and
attribution files. Upstream `tests/markdown.test.js` still passes unchanged.

## New files (fork additions)

| Path | Purpose |
|---|---|
| `server-plugin/lib/operations/{catalog,core,semantic,plugins,server,helpers}.js` | Operation Catalog (81 ops, 79 core fixed MCP tools, 73/73 v1 cells) |
| `server-plugin/lib/ops/{catalog,util}.js` | Catalog registry + shared validation/markers |
| `server-plugin/lib/policy/{engine,paths,confirm}.js` | Fixed guard pipeline: auth → vault → op → readOnly → params/schema → path → confirm → policy gate → audit intent → handler → audit result |
| `server-plugin/lib/api-error.js` | Fork error codes (40091–50402) reusing upstream `ApiError` |
| `server-plugin/lib/audit.js` | Append-only JSONL audit (`ctx.dataDir/audit.jsonl`), rotation, fail-closed intent, filtered read |
| `server-plugin/lib/admin.js` | Loopback allowlist adapter (`127.0.0.1:${ctx.config.port}`), fixed route table, no generic forwarding, no `/api/exec` or `/api/proxy` |
| `server-plugin/lib/trash.js`, `links.js`, `canvas.js`, `bases.js`, `config-guard.js` | Trash listing/restore/purge, offline link rewrite + graph helpers, JSON Canvas validation, Bases YAML parser/validation, `.obsidian` config write guard + backups |
| `server-plugin/lib/adapters/{registry,dataview}.js`, `capabilities.js` | E2 adapter protocol (v1 built-in Dataview), capability self-description |
| `server-plugin/obsidian/src/companion.js` | Readable companion source (upstream `dist/` had no source); adds `adapter.invoke` (Dataview), `bases.query`, `folder.move/copy`, `plugins.list/enable/disable`, interaction capture in `commands.execute`, adapter registration |
| `scripts/build-companion.js` | Zero-dependency copy: `obsidian/src/companion.js` → `obsidian/dist/obsidian-local-rest-api.js` |
| `tests-v1/` | Fork test suite (catalog coverage, gates, REST, MCP, admin, companion-independent) |

## Differences from upstream (contract §7)

1. **Guard pipeline & audit**: every catalog op runs auth → vault → op → readOnly → params/schema → path → confirm → policy → audit intent → handler → audit result. `/active/*` methods map to the same ops and gates; `MOVE`/`COPY` on `/active` return `40500` (`active_move_not_supported`).
2. **ifMatch**: lib layer keeps upstream 412 (`tests/markdown.test.js:15` untouched). The catalog `note.patch` / `property.*` handlers compare `ifMatch` before patching and raise `409 40930 STALE_VERSION` with `details: {expected, actual}`; the file is not modified. Transport tests cover REST `PATCH` and MCP `vault_patch`.
3. **Confirm gates**: `DELETE ?permanent=true` (`file.delete`, `folder.delete`) and `trash.purge` require `confirm` equal to the normalized path / vault id / trashPath. `vault.delete` is disabled by default (`allowVaultDelete=false` → `40303`). `confirmDestructive=false` disables the confirm requirement for tests/diagnostics only (audit records `confirmUsed:false`).
4. **Public extension routes**: `addPublicRoute()` routes return `40305 PUBLIC_ROUTE_DISABLED` unless `allowPublicRoutes=true` (ADR-008).
5. **Read-only extension calls fail closed**: `extension.route` is rejected `40301` in read-only mode; `extension.tool` passes only with `annotations.readOnlyHint === true`.
6. **`ui.render`**: `Accept: text/html` uses the Obsidian renderer (`render.markdown`); offline returns `50301` (no fallback HTML). The upstream `service.renderHtml` gap is fixed by the catalog `ui.render` handler rather than editing `service.js`.
7. **New endpoints**: `/vaults/{vault}`, `/folders*`, `/properties*`, `/graph*`, `/canvas*`, `/bases`, `/base*`, `/dataview*`, `/plugins*`, `/trash*`, `/server*`, `/extensions`, `/capabilities`, `/ui/active`, `/audit`.
8. **MCP**: new tools + structured JSON error text + `_meta.pagination` / `_meta.requestId`; upstream 18 tool names and annotations preserved verbatim. Their `inputSchema` is extended **additively** with the optional parameters contract §6 documents: `vault_list` / `tag_list` / `command_list` (`limit` / `offset`), `search_simple` / `search_query` (`pathPrefix` / `limit` / `offset`), `vault_delete` (`confirm`), `vault_move` (`allowBrokenLinks`). Existing properties, types, `required` lists and `additionalProperties:false` are unchanged, so upstream clients passing upstream arguments are unaffected.
9. **Path/whitelist/config guard**: listings filter `.obsidian`, `.trash`, `.git`, `node_modules`; `note.write` validates `.md` frontmatter YAML (`40005`) and `.base` YAML (`40095`); generic `.obsidian` whitelist writes validate JSON (`40094`, no disk write), snapshot old bytes into `ctx.dataDir/backups/`, write atomically, and signal `X-Needs-Reload: true`; `note.patch` on `.obsidian` config → `40091` (`patch_not_supported_for_obsidian_config`); binary writes to whitelist paths → `40091`.
10. **Plugin enable/disable**: live via the companion when the tab is online (`needsReload:false`); offline writes `community-plugins.json` through the config guard (`needsReload:true`).
11. **`commandAllowlist`** (default `[]`, fail-closed) — not listed in DEV-149 D9; see contract §3.7 and the README (DEV-156) for enabling.
12. **Auth comparison** uses `crypto.timingSafeEqual` (behaviour equivalent for correct keys).
13. **Error bodies** add `details`, `hint`, `requestId` and the `X-Request-Id` response header (additive to `{message, errorCode}`).
14. **Vault lifecycle vs. `enabledVaults`**: Ignis `/api/vault/rename` and `/api/vault/remove` only touch the vault directory and do not update `plugin-config.json` (and Ignis' `/api/plugins/:id/disable` rejects ids whose directory is already gone). The catalog handlers therefore disable the old id through the loopback admin API before the rename/remove, enable the new id after a rename (rolling the old id back if the Ignis call fails), update/clear `config.defaultVault` in memory when it named the old vault, and tolerate Ignis unloading the plugin mid-request when the last enabled vault is renamed (re-registered by the follow-up enable). Pinned by `tests-v1/vault-lifecycle-enabled.test.js`.

## Companion / inferred behaviour

`server-plugin/obsidian/src/companion.js` is derived from the upstream
`dist/obsidian-local-rest-api.js` bundle (no upstream source existed). The new
browser-side methods (`bases.query`, `plugins.list/enable/disable`, command
interaction capture, folder move/copy, adapter host) are written against the
Obsidian plugin API surface and are **inferred** (see contract §12 "未验证/推断标注");
they are exercised through the mocked bridge RPC in `tests-v1/` and must be
verified against a real Ignis/Obsidian tab in DEV-153.

Runtime-shape notes (verified against Obsidian 1.15.1 / Dataview 0.5.x in DEV-161):

- `dataview.query` unwraps Dataview 0.5.x's `api.query()` Result wrapper
  `{ successful, value }`; a failed Result returns `INVALID_DQL` (`40091`).
- Obsidian 1.15.1's core Bases plugin exposes no public `api.query(file, view, opts)`.
  `bases.query` uses `api.query` when a runtime provides it; otherwise it invokes
  the core plugin's registered `base:query` CLI handler via
  `window.handleCli(['base:query', 'path=…', 'view=…', 'format=json'])` and maps the
  returned row objects to `{ columns, rows, total }` (rows are keyed by the view's
  display column names). When neither surface exists it returns
  `[PLUGIN_NOT_ENABLED]` → `50303`. Pinned by `tests-v1/companion-adapters.test.js`.

## Upstream test note (AC-G5)

The 8 upstream test files are unchanged. On POSIX (Linux CI) all tests pass. On
Windows, `tests/config-security.test.js` ("environment API key replaces ...")
asserts `fs.statSync(config.json).mode & 0o777 === 0o600`, which NTFS cannot
report; that single assertion fails on Windows both before and after this fork.
Run upstream tests on Linux for AC-G5 sign-off.

## Sync procedure (manual, on demand)

1. `git fetch` upstream tag (e.g. `v1.0.x`) and diff against the pinned commit.
2. Replay upstream changes onto the four seam files (`index.js`, `routes.js`, `mcp.js`, `config.js`) — everything else in `server-plugin/` should merge cleanly because it is untouched — then set `server-plugin/obsidian/manifest.json` `version` to the fork version.
3. If upstream changed `obsidian/dist/`, compare against `obsidian/src/companion.js` by hand and port new RPC methods into the source, then run `npm run build:companion`.
4. Run `npm test` (upstream 8 files) and `npm run test:v1`; both must pass on Linux.
5. Update the pin table above and the CHANGELOG.
