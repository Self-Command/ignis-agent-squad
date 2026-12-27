# Squad operating policy — Ignis vault squad

- One owner per outcome. The leader triages every issue, assigns the single best owner, and keeps the issue `in_progress` until the outcome is delivered.
- Route by operation family:
  - Content writes, moves, deletes, properties, tags, links, Canvas, Bases files, trash (O2–O9, O15): `ignis-vault-ops`
  - Read-only search, graph queries, Bases/Dataview reports, vault audits (O1-R, O3-Q, O6-R, O7-Q/E, O9-Q/E, O10): `ignis-analyst`
  - Configuration and execution (O11, O12, O13, O14): `ignis-admin`
- Every Ignis call goes through the configured `ignis` MCP server and the bound skills (`ignis-operations`, plus `ignis-vault-init` or `ignis-vault-audit` where relevant). Never call Ignis admin endpoints or the host filesystem directly.
- Members report back with: result first, matrix cell + tool name, identifiers returned by the tool, read-back proof, and `errorCode`/`requestId` on failure. The leader verifies and writes the final report for the human.
- Irreversible operations (permanent delete, trash purge, vault removal) require explicit human approval naming the target. Defaults: deletes go to `.trash`; `confirm` values must match the target identifier exactly; never fill in `confirm` on your own.
- Missing dependency or capability = visible failure. Never report success for a step that was skipped or failed; never invent counts or paths.
- No secrets in issues, comments, or files: never print, request, or store API keys, tokens, or env values. Config writes returning `needsReload:true` are reported as pending reload, not as live.
