# Ignis Agent Squad v1 — 逐格验收记录（AC-G6）

> 供 CI 门禁 `scripts/ci/acceptance-records.mjs` 读取（列：`Cell` · `AC` · `Result` · `Evidence`；Result 取值 `PASS` / `FAIL` / `BLOCKED`；release 要求全部 `PASS`）。
> 本文件由 `node tests/acceptance/generate-acceptance-records.mjs` 从 `tests/acceptance/data/cell-results.json` 与验收矩阵生成；`tests/acceptance/report.test.mjs` 断言与本生成结果一致并执行 CI 门禁。禁止手改。
> 最近更新：2026-12-27 · 对照实现：PR #10 agent/valve/d41989cf391f @ 14f94e9 · 逐 AC 说明与静态检查见 `docs/qa/acceptance-report.md`。

计数：74 格（73 v1 + 1 负向 O14-X）—— PASS 1 · FAIL 0 · BLOCKED 73。

| Cell | AC | Result | Evidence |
|---|---|---|---|
| O1-R | AC-O1R | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O1R（入口 vault.list, vault.info）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O1-W | AC-O1W | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O1W（入口 vault.create）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O1-M | AC-O1M | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O1M（入口 vault.rename）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O1-D | AC-O1D | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O1D（入口 vault.delete）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O1-X | AC-O1X | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O1X（入口 vault.refresh）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O1-E | AC-O1E | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O1E（入口 vault.export）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O2-R | AC-O2R | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O2R（入口 folder.list, folder.tree, folder.stat）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O2-Q | AC-O2Q | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O2Q（入口 search.simple）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O2-W | AC-O2W | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O2W（入口 folder.create）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O2-M | AC-O2M | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O2M（入口 folder.move, folder.copy）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O2-D | AC-O2D | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O2D（入口 folder.delete）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O2-E | AC-O2E | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O2E（入口 folder.export）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O3-R | AC-O3R | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O3R（入口 note.read, note.document_map）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O3-Q | AC-O3Q | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O3Q（入口 search.simple, search.structured）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O3-W | AC-O3W | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O3W（入口 note.write, note.append, note.patch）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O3-M | AC-O3M | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O3M（入口 file.move, file.copy）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O3-D | AC-O3D | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O3D（入口 file.delete）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O3-E | AC-O3E | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O3E（入口 note.read, note.write, note.patch）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O4-R | AC-O4R | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O4R（入口 attachment.read）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O4-Q | AC-O4Q | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O4Q（入口 attachment.search）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O4-W | AC-O4W | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O4W（入口 attachment.write）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O4-M | AC-O4M | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O4M（入口 file.move, file.copy）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O4-D | AC-O4D | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O4D（入口 file.delete）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O4-E | AC-O4E | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O4E（入口 attachment.read, vault.export, folder.export）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O5-R | AC-O5R | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O5R（入口 property.list, note.read, note.document_map）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O5-Q | AC-O5Q | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O5Q（入口 search.structured）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O5-W | AC-O5W | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O5W（入口 property.set, property.add）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O5-D | AC-O5D | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O5D（入口 property.delete）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O5-X | AC-O5X | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O5X（入口 property.types.get, property.types.set）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O5-E | AC-O5E | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O5E（入口 note.write, note.patch, property.set）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O6-R | AC-O6R | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O6R（入口 tag.list, note.read）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O6-Q | AC-O6Q | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O6Q（入口 search.structured）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O6-W | AC-O6W | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O6W（入口 tag.add, tag.remove）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O6-D | AC-O6W | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O6W（入口 tag.remove）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O6-E | AC-O6E | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O6E（入口 tag.export）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O7-R | AC-O7R | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O7R（入口 link.list, note.read, note.document_map）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O7-Q | AC-O7Q | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O7Q（入口 graph.query, search.structured）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O7-W | AC-O7W | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O7W（入口 note.patch, file.move, folder.move）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O7-M | AC-O7M | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O7M（入口 file.move, folder.move）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O7-D | AC-O7D | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O7D（入口 note.patch, file.delete）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O7-E | AC-O7E | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O7E（入口 link.broken）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O8-R | AC-O8R | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O8R（入口 canvas.read）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O8-W | AC-O8W | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O8W（入口 canvas.write）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O8-M | AC-O8M | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O8M（入口 file.move, file.copy）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O8-D | AC-O8D | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O8D（入口 file.delete）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O8-E | AC-O8E | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O8E（入口 canvas.validate）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O9-R | AC-O9R | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O9R（入口 base.list, base.read）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O9-Q | AC-O9Q | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O9Q（入口 base.query）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O9-W | AC-O9W | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O9W（入口 base.create, note.write）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O9-M | AC-O9M | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O9M（入口 file.move, file.copy）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O9-D | AC-O9D | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O9D（入口 file.delete）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O9-E | AC-O9E | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O9E（入口 base.export, base.validate）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O10-R | AC-O10R | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O10R（入口 dataview.detect）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O10-Q | AC-O10Q | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O10Q（入口 dataview.query）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O10-E | AC-O10E | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O10E（入口 dataview.query）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O11-R | AC-O11R | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O11R（入口 plugin.list）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O11-W | AC-O11W | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O11W（入口 plugin.enable, plugin.disable, plugin.settings.get, plugin.settings.set, plugin.config.get, plugin.config.set）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O11-E | AC-O11E | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O11E（入口 plugin.backup.list, plugin.backup.restore）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O12-R | AC-O12R | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O12R（入口 command.list）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O12-X | AC-O12X | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O12X（入口 command.execute）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O13-R | AC-O13R | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O13R（入口 extension.list, plugin.list）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O13-Q | AC-O13Q | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O13Q（入口 capability.list, extension.list）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O13-X | AC-O13X | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O13X（入口 extension.route, extension.tool, dataview.detect, dataview.query）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O13-E | AC-O13E | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O13E（入口 capability.list）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O14-R | AC-O14R | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O14R（入口 server.settings.get, server.plugins.list）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O14-W | AC-O14W | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O14W（入口 server.settings.update, server.plugins.enable, server.plugins.disable）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O14-E | AC-O14E | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O14E（入口 server.settings.update）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O14-X | AC-O14X | PASS | PASS: 路由进程内实测 /api/exec、/api/proxy、/exec、/proxy、{BASE}/exec、{BASE}/proxy → 404/40400；catalog 81 ops 无 eval/exec/proxy；admin.js 固定白名单无 exec/proxy 且无通用转发（2026-12-27，tests/acceptance/impl/negative-surface.test.mjs + impl-conformance.test.mjs @ PR #10 14f94e9）。 |
| O15-R | AC-O15R | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O15R（入口 trash.list）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O15-Q | AC-O15Q | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O15Q（入口 trash.find）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O15-D | AC-O15D | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O15D（入口 trash.restore, trash.purge）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O15-E | AC-O15E | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O15E（入口 trash.export）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O16-R | AC-O16R | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O16R（入口 ui.active_file, ui.render）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
| O16-X | AC-O16X | BLOCKED | BLOCKED: 待真实 Ignis + ignis-qa-* 环境运行 R-AC-O16X（入口 ui.open）；实现 PR #10 @14f94e9 与契约一致（S-IMPL-CONFORMANCE） |
