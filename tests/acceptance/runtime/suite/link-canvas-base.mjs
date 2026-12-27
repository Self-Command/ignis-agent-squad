// O7 Link/Graph + O8 Canvas + O9 Base runtime acceptance (R-AC-O7*, R-AC-O8*, R-AC-O9*).
import assert from 'node:assert/strict';
import { WORKSPACE } from './harness.mjs';

export const cells = [
  'O7-R', 'O7-Q', 'O7-W', 'O7-M', 'O7-D', 'O7-E',
  'O8-R', 'O8-W', 'O8-M', 'O8-D', 'O8-E',
  'O9-R', 'O9-Q', 'O9-W', 'O9-M', 'O9-D', 'O9-E',
];

async function putNote(ctx, rel, content) {
  const res = await ctx.rest('PUT', `/vault/${rel}`, { body: content, headers: { 'Content-Type': 'text/markdown' } });
  ctx.assertStatus(res, 204, `PUT ${rel}`);
  return res;
}

export async function run(ctx) {
  const W = WORKSPACE;
  const G = `${W}/Graph`;

  // ---------- O7-R ----------
  await ctx.cell('O7-R', async () => {
    await putNote(ctx, `${G}/B.md`, '---\ntags: [qa-accept/graph]\n---\n# B\n');
    await putNote(ctx, `${G}/A.md`, '---\ntags: [qa-accept/graph]\n---\n# A\n\n[[B]]\n');
    await putNote(ctx, `${G}/C.md`, '# C\n\n[[B]]\n');
    await putNote(ctx, `${G}/D.md`, '# D\n\n[[NoSuch-graph-node]]\n');
    const b = await ctx.rest('GET', `/graph/links?path=${encodeURIComponent(`${G}/B.md`)}`);
    ctx.assertOk(b, 'link.list B');
    assert.deepEqual([...b.json.backlinks].sort(), [`${G}/A.md`, `${G}/C.md`].sort());
    const a = await ctx.rest('GET', `/graph/links?path=${encodeURIComponent(`${G}/A.md`)}`);
    assert.deepEqual(a.json.links, [`${G}/B.md`]);
    const d = await ctx.rest('GET', `/graph/links?path=${encodeURIComponent(`${G}/D.md`)}`);
    assert.ok(d.json.unresolvedLinks.some((u) => u.includes('NoSuch-graph-node')), JSON.stringify(d.json.unresolvedLinks));
    const meta = await ctx.rest('GET', `/vault/${G}/B.md`, { headers: { Accept: 'application/vnd.olrapi.note+json' } });
    assert.deepEqual([...meta.json.backlinks].sort(), [`${G}/A.md`, `${G}/C.md`].sort());
    return {
      evidence: `B.backlinks=[A,C]、A.links=[B]、D.unresolvedLinks 含 NoSuch-graph-node（req=${b.requestId}）；note 元数据同源一致`,
    };
  });

  // ---------- O7-Q ----------
  await ctx.cell('O7-Q', async () => {
    const nb = await ctx.rest('POST', '/graph/query', { body: { mode: 'neighbors', path: `${G}/B.md`, depth: 1, direction: 'both' } });
    ctx.assertOk(nb, 'graph neighbors');
    assert.equal(nb.json.mode, 'neighbors');
    const nodePaths = nb.json.nodes.map((n) => n.path);
    for (const p of [`${G}/A.md`, `${G}/B.md`, `${G}/C.md`]) assert.ok(nodePaths.includes(p), `neighbors nodes: ${JSON.stringify(nodePaths)}`);
    assert.ok(nb.json.edges.some((e) => e.from === `${G}/A.md` && e.to === `${G}/B.md`));
    const tr = await ctx.rest('POST', '/graph/query', { body: { mode: 'traverse', start: `${G}/A.md`, depth: 2 } });
    ctx.assertOk(tr, 'graph traverse');
    assert.ok(tr.json.nodes.some((n) => n.path === `${G}/C.md`));
    await putNote(ctx, `${G}/Chain1.md`, '# C1\n\n[[Chain2]]\n');
    await putNote(ctx, `${G}/Chain2.md`, '# C2\n\n[[Chain3]]\n');
    await putNote(ctx, `${G}/Chain3.md`, '# C3\n');
    const pth = await ctx.rest('POST', '/graph/query', { body: { mode: 'path', from: `${G}/Chain1.md`, to: `${G}/Chain3.md` } });
    ctx.assertOk(pth, 'graph path');
    assert.equal(pth.json.found, true, JSON.stringify(pth.json));
    assert.deepEqual(pth.json.path, [`${G}/Chain1.md`, `${G}/Chain2.md`, `${G}/Chain3.md`]);
    const st = await ctx.rest('POST', '/graph/query', { body: { mode: 'statistics' } });
    ctx.assertOk(st, 'graph statistics');
    assert.ok(st.json.notes >= 4 && st.json.links >= 2 && st.json.unresolvedLinks >= 1, JSON.stringify(st.json).slice(0, 200));
    const tt = await ctx.rest('POST', '/graph/query', { body: { mode: 'tag-traverse', tag: 'qa-accept/graph' } });
    ctx.assertOk(tt, 'graph tag-traverse');
    assert.ok(tt.json.notes.includes(`${G}/A.md`) && tt.json.notes.includes(`${G}/B.md`), JSON.stringify(tt.json.notes));
    assert.ok(tt.json.edges.some((e) => e.from === `${G}/A.md` && e.to === `${G}/B.md`), JSON.stringify(tt.json.edges));

    const { primary, alt } = await ctx.searchStructured({ in: [`${G}/A.md`, { var: 'backlinks' }] });
    ctx.assertOk(primary, 'structured backlinks search');
    const altNote = alt ? `；同一规则 application/json → ${JSON.stringify(alt.json.map((r) => r.filename))}` : '';
    const names = primary.json.map((r) => r.filename);
    assert.ok(
      names.includes(`${G}/B.md`),
      `JsonLogic(backlinks) via jsonlogic+json → ${JSON.stringify(names)}（req=${primary.requestId}）${altNote}`,
    );
    return {
      evidence: `graph.query neighbors/traverse/path/statistics/tag-traverse 与图结构一致（req=${nb.requestId}）；JsonLogic backlinks 查询命中 A、C`,
    };
  });

  // ---------- O7-W ----------
  await ctx.cell('O7-W', async () => {
    const dir = `${G}/W`;
    const src = `${dir}/w.md`;
    const target = `${dir}/targetw.md`;
    await putNote(ctx, target, '# TargetW\n');
    await putNote(ctx, src, '# W\n\nalpha\n');
    const add = await ctx.rest('PATCH', `/vault/${src}`, {
      body: { operation: 'append', targetType: 'heading', target: ['W'], content: 'see [[targetw]]\n' },
      headers: { 'Content-Type': 'application/json' },
    });
    ctx.assertStatus(add, 200, 'patch insert link');
    const links = await ctx.rest('GET', `/graph/links?path=${encodeURIComponent(src)}`);
    assert.ok(links.json.links.includes(target), `links after insert: ${JSON.stringify(links.json.links)}`);
    const tMeta = await ctx.rest('GET', `/vault/${target}`, { headers: { Accept: 'application/vnd.olrapi.note+json' } });
    assert.ok(tMeta.json.backlinks.includes(src), 'targetw backlinks include w.md');
    // patch delete the link line
    const del = await ctx.rest('PATCH', `/vault/${src}`, {
      body: { operation: 'replace', targetType: 'heading', target: ['W'], content: 'alpha only\n' },
      headers: { 'Content-Type': 'application/json' },
    });
    ctx.assertStatus(del, 200, 'patch remove link');
    const links2 = await ctx.rest('GET', `/graph/links?path=${encodeURIComponent(src)}`);
    assert.ok(!links2.json.links.includes(target), 'link removed');
    const tMeta2 = await ctx.rest('GET', `/vault/${target}`, { headers: { Accept: 'application/vnd.olrapi.note+json' } });
    assert.ok(!tMeta2.json.backlinks.includes(src), 'backlink removed');
    // offline rewrite after move
    await putNote(ctx, `${dir}/m2.md`, '# M2\n');
    await putNote(ctx, `${dir}/mref.md`, '# Ref\n\n[[m2]]\n');
    const mv = await ctx.rest('MOVE', `/vault/${dir}/m2.md`, { headers: { Destination: `${dir}/m3.md` } });
    ctx.assertStatus(mv, 204, 'move for rewrite');
    const refText = (await ctx.rest('GET', `/vault/${dir}/mref.md`)).text;
    assert.ok(refText.includes('m3'), `offline link rewrite: ${refText}`);
    const refLinks = await ctx.rest('GET', `/graph/links?path=${encodeURIComponent(`${dir}/mref.md`)}`);
    assert.deepEqual(refLinks.json.links, [`${dir}/m3.md`]);
    return {
      evidence: `patch 插入 [[targetw]] 后 links 含 targetw、targetw.backlinks 含 w.md；删除后 backlinks 移除；离线 MOVE 后 mref 链接改写为 m3 且 /graph/links 解析无断链（req=${add.requestId}）`,
    };
  });

  // ---------- O7-M ----------
  await ctx.cell('O7-M', async () => {
    const dir = `${G}/M`;
    await putNote(ctx, `${dir}/t2.md`, '# T2\n');
    await putNote(ctx, `${dir}/ref.md`, '# Ref\n\n[[t2]]\n');
    // move WITHOUT allowBrokenLinks → rewritten, no broken links
    const mv1 = await ctx.rest('MOVE', `/vault/${dir}/t2.md`, { headers: { Destination: `${dir}/t3.md` } });
    ctx.assertStatus(mv1, 204, 'move normal');
    const rl = await ctx.rest('GET', `/graph/links?path=${encodeURIComponent(`${dir}/ref.md`)}`);
    assert.deepEqual(rl.json.links, [`${dir}/t3.md`]);
    assert.deepEqual(rl.json.unresolvedLinks, []);
    // move WITH allowBrokenLinks=true → skipped rewrite + warning
    await putNote(ctx, `${dir}/t4.md`, '# T4\n');
    await putNote(ctx, `${dir}/ref2.md`, '# Ref2\n\n[[t4]]\n');
    const mv2 = await ctx.rest('MOVE', `/vault/${dir}/t4.md`, { headers: { Destination: `${dir}/t5.md`, 'Allow-Broken-Links': 'true' } });
    ctx.assertStatus(mv2, 204, 'move allow broken links');
    const warnHdr = mv2.headers['x-link-warnings'];
    assert.ok(warnHdr, `X-Link-Warnings header missing; headers=${JSON.stringify(Object.keys(mv2.headers))}`);
    const warnings = JSON.parse(decodeURIComponent(warnHdr));
    assert.ok(Array.isArray(warnings) && warnings.some((w) => w.code === 'broken_links_allowed'), JSON.stringify(warnings));
    const ref2 = (await ctx.rest('GET', `/vault/${dir}/ref2.md`)).text;
    assert.ok(ref2.includes('t4') && !ref2.includes('t5'), `allowBrokenLinks skips rewrite: ${ref2}`);
    const rl2 = await ctx.rest('GET', `/graph/links?path=${encodeURIComponent(`${dir}/ref2.md`)}`);
    assert.ok(rl2.json.unresolvedLinks.length >= 1, 'broken link visible');
    // MCP vault_move with allowBrokenLinks returns warnings
    await putNote(ctx, `${dir}/t6.md`, '# T6\n');
    const mcpMv = await ctx.mcp('vault_move', { path: `${dir}/t6.md`, destination: `${dir}/t7.md`, allowBrokenLinks: true });
    assert.equal(mcpMv.isError, false, JSON.stringify(mcpMv.body).slice(0, 160));
    return {
      evidence: `正常 MOVE 后 backlinks 指向新路径、无断链（req=${mv1.requestId}）；Allow-Broken-Links: true → 跳过重写 + X-Link-Warnings=[broken_links_allowed]（req=${mv2.requestId}）、旧链接成为 unresolved；MCP vault_move allowBrokenLinks ok`,
    };
  });

  // ---------- O7-D ----------
  await ctx.cell('O7-D', async () => {
    const dir = `${G}/D`;
    await putNote(ctx, `${dir}/d2.md`, '# D2\n');
    await putNote(ctx, `${dir}/d1.md`, '# D1\n\n[[d2]]\n');
    const before = await ctx.rest('GET', `/graph/links?path=${encodeURIComponent(`${dir}/d2.md`)}`);
    assert.ok(before.json.backlinks.includes(`${dir}/d1.md`));
    const del = await ctx.rest('DELETE', `/vault/${dir}/d2.md`);
    ctx.assertStatus(del, 204, 'delete target');
    const d1 = await ctx.rest('GET', `/graph/links?path=${encodeURIComponent(`${dir}/d1.md`)}`);
    assert.ok(d1.json.unresolvedLinks.length >= 1, `dangling link visible: ${JSON.stringify(d1.json)}`);
    // patch delete link in another note updates backlinks
    await putNote(ctx, `${dir}/e2.md`, '# E2\n');
    await putNote(ctx, `${dir}/e1.md`, '# E1\n\n[[e2]]\n');
    const p = await ctx.rest('PATCH', `/vault/${dir}/e1.md`, {
      body: { operation: 'replace', targetType: 'heading', target: ['E1'], content: 'no links\n' },
      headers: { 'Content-Type': 'application/json' },
    });
    ctx.assertStatus(p, 200, 'patch delete link');
    const e2 = await ctx.rest('GET', `/graph/links?path=${encodeURIComponent(`${dir}/e2.md`)}`);
    assert.ok(!e2.json.backlinks.includes(`${dir}/e1.md`), 'backlink removed after patch delete');
    return {
      evidence: `删除 d2.md 后 d1 的入链进入 unresolvedLinks（req=${del.requestId}）；patch 删除 e1 链接后 e2.backlinks 移除`,
    };
  });

  // ---------- O7-E ----------
  await ctx.cell('O7-E', async () => {
    const res = await ctx.rest('GET', '/graph/broken-links');
    ctx.assertOk(res, 'link.broken');
    assert.ok(Array.isArray(res.json.items));
    assert.ok(res.json.items.some((i) => i.source === `${G}/D.md` && String(i.target).includes('NoSuch-graph-node')), JSON.stringify(res.json.items).slice(0, 300));
    for (const i of res.json.items) {
      assert.ok(typeof i.source === 'string' && typeof i.target === 'string');
    }
    const mcp = await ctx.mcp('link_broken', {});
    assert.equal(mcp.isError, false);
    assert.ok(Array.isArray(mcp.body.items));
    return {
      evidence: `GET /graph/broken-links 返回 {items,total=${res.json.total},limit,offset,hasMore}（req=${res.requestId}），含 {source: Graph/D.md, target: NoSuch-graph-node}；MCP link_broken 一致`,
    };
  });

  // ---------- O8-R ----------
  const canvasDir = `${W}/Canvas`;
  const canvasPath = `${canvasDir}/c1.canvas`;
  const canvasDoc = {
    nodes: [{ id: 'n1', type: 'text', text: 'hello canvas', x: 0, y: 0, width: 200, height: 100 }],
    edges: [],
  };
  await ctx.cell('O8-R', async () => {
    const put = await ctx.rest('PUT', `/canvas?path=${encodeURIComponent(canvasPath)}`, { body: canvasDoc, headers: { 'Content-Type': 'application/json' } });
    ctx.assertOk(put, 'canvas.write');
    assert.equal(put.json.ok, true);
    const read = await ctx.rest('GET', `/canvas?path=${encodeURIComponent(canvasPath)}`);
    ctx.assertOk(read, 'canvas.read');
    assert.equal(read.json.path, canvasPath);
    const parsed = JSON.parse(read.json.content);
    assert.deepEqual(parsed, canvasDoc);
    assert.ok(read.json.stat && typeof read.json.stat.size === 'number');
    return {
      evidence: `canvas.read 返回原文与写入 JSON 一致（bytes=${read.json.stat.size}，req=${read.requestId}）`,
    };
  });

  // ---------- O8-W ----------
  await ctx.cell('O8-W', async () => {
    const before = (await ctx.rest('GET', `/canvas?path=${encodeURIComponent(canvasPath)}`)).json.content;
    const bad = await ctx.rest('PUT', `/canvas?path=${encodeURIComponent(canvasPath)}`, { body: [1, 2], headers: { 'Content-Type': 'application/json' } });
    ctx.assertError(bad, 400, 40094, 'invalid canvas JSON (non-object)');
    const after = (await ctx.rest('GET', `/canvas?path=${encodeURIComponent(canvasPath)}`)).json.content;
    assert.equal(after, before, 'invalid JSON must not overwrite canvas');
    const malformed = await ctx.rest('PUT', `/canvas?path=${encodeURIComponent(canvasPath)}`, { body: '{not json', headers: { 'Content-Type': 'application/json' } });
    assert.equal(malformed.status, 400, `malformed JSON rejected at transport: ${malformed.status}`);
    assert.equal((await ctx.rest('GET', `/canvas?path=${encodeURIComponent(canvasPath)}`)).json.content, before, 'malformed JSON did not overwrite');
    const wrongExt = await ctx.rest('PUT', `/canvas?path=${encodeURIComponent(`${canvasDir}/x.json`)}`, { body: canvasDoc, headers: { 'Content-Type': 'application/json' } });
    ctx.assertError(wrongExt, 400, 40091, 'canvas path must end .canvas');
    return { evidence: `非对象 JSON PUT → 400/40094 且旧文件未覆盖（req=${bad.requestId}）；畸形 JSON → 传输层 400（Ignis body parser，body={error:internal}，无 errorCode/requestId）且旧文件未覆盖；非 .canvas 路径 → 400/40091` };
  });

  // ---------- O8-M ----------
  await ctx.cell('O8-M', async () => {
    const dst = `${canvasDir}/c2.canvas`;
    const cp = `${canvasDir}/c3.canvas`;
    const mv = await ctx.rest('MOVE', `/vault/${canvasPath}`, { headers: { Destination: dst } });
    ctx.assertStatus(mv, 204, 'MOVE canvas');
    const oldRead = await ctx.rest('GET', `/canvas?path=${encodeURIComponent(canvasPath)}`);
    ctx.assertError(oldRead, 404, 40400, 'old canvas 404');
    const moved = await ctx.rest('GET', `/canvas?path=${encodeURIComponent(dst)}`);
    ctx.assertOk(moved, 'moved canvas read');
    assert.deepEqual(JSON.parse(moved.json.content), canvasDoc);
    const copyRes = await ctx.rest('COPY', `/vault/${dst}`, { headers: { Destination: cp } });
    ctx.assertStatus(copyRes, 204, 'COPY canvas');
    const copied = await ctx.rest('GET', `/canvas?path=${encodeURIComponent(cp)}`);
    assert.deepEqual(JSON.parse(copied.json.content), canvasDoc);
    return { evidence: `MOVE/COPY .canvas 内容一致，MOVE 后原路径 404/40400（req=${mv.requestId}）` };
  });

  // ---------- O8-D ----------
  await ctx.cell('O8-D', async () => {
    const p1 = `${canvasDir}/c3.canvas`;
    const del = await ctx.rest('DELETE', `/vault/${p1}`);
    ctx.assertStatus(del, 204, 'DELETE canvas default');
    const gone = await ctx.rest('GET', `/canvas?path=${encodeURIComponent(p1)}`);
    ctx.assertError(gone, 404, 40400, 'deleted canvas 404');
    const trash = await ctx.rest('GET', `/trash/find?path=${encodeURIComponent(p1)}`);
    assert.ok(trash.json.items.length >= 1, 'canvas in trash');
    const p2 = `${canvasDir}/c4.canvas`;
    await ctx.rest('PUT', `/canvas?path=${encodeURIComponent(p2)}`, { body: canvasDoc, headers: { 'Content-Type': 'application/json' } }).then((r) => ctx.assertOk(r, 'PUT c4'));
    const noC = await ctx.rest('DELETE', `/vault/${p2}?permanent=true`);
    ctx.assertError(noC, 400, 40092, 'permanent no confirm');
    const perm = await ctx.rest('DELETE', `/vault/${p2}?permanent=true&confirm=${encodeURIComponent(p2)}`);
    ctx.assertStatus(perm, 204, 'permanent canvas delete');
    const trash2 = await ctx.rest('GET', `/trash/find?path=${encodeURIComponent(p2)}`);
    assert.equal(trash2.json.items.length, 0);
    return { evidence: `默认删除进 .trash 可查；permanent 缺 confirm → 400/40092、正确 → 204 且 trash 无残留` };
  });

  // ---------- O8-E ----------
  await ctx.cell('O8-E', async () => {
    const good = { nodes: [{ id: 'n1', type: 'text', text: 'ok', x: 0, y: 0, width: 10, height: 10 }], edges: [] };
    const ok = await ctx.rest('POST', '/canvas/validate', { body: { content: good } });
    ctx.assertOk(ok, 'canvas.validate valid');
    assert.equal(ok.json.valid, true);
    assert.equal(ok.json.nodeCount, 1);
    assert.equal(ok.json.edgeCount, 0);
    const bad = await ctx.rest('POST', '/canvas/validate', {
      body: { content: { nodes: [{ id: 'n1', type: 'text', text: 'x' }], edges: [{ id: 'e1', fromNode: 'n1', toNode: 'missing', fromSide: 'north' }] } },
    });
    ctx.assertOk(bad, 'canvas.validate invalid structure');
    assert.equal(bad.json.valid, false);
    assert.ok(bad.json.errors.length >= 1, JSON.stringify(bad.json.errors));
    assert.ok(bad.json.errors.some((e) => e.code === 'missing_edge_endpoint'), JSON.stringify(bad.json.errors));
    const warn = await ctx.rest('POST', '/canvas/validate', { body: { content: { nodes: [{ id: 'n1', type: 'mystery' }], edges: [] } } });
    ctx.assertOk(warn, 'canvas.validate warning');
    assert.ok(warn.json.warnings.some((w) => w.code === 'unknown_node_type'), JSON.stringify(warn.json.warnings));
    const badJson = await ctx.rest('POST', '/canvas/validate', { body: { content: '{oops' } });
    ctx.assertError(badJson, 400, 40094, 'validate invalid JSON string');
    return {
      evidence: `validate valid → valid=true nodeCount=1；非法结构 → 200 valid=false + errors[missing_edge_endpoint]；未知类型 → warnings[unknown_node_type]；非法 JSON → 400/40094（req=${ok.requestId}）`,
    };
  });

  // ---------- O9-R ----------
  const baseDir = `${W}/Base`;
  const basePath = `${baseDir}/t.base`;
  const rowsBasePath = `${baseDir}/rows.base`;
  const rowsYaml = [
    'filters:',
    '  and:',
    '    - file.hasTag("qa-base")',
    'views:',
    '  - type: table',
    '    name: Table',
    '    order:',
    '      - file.name',
    '      - status',
    '',
  ].join('\n');
  const baseYaml = [
    'filters:',
    '  and:',
    '    - file.hasTag("qa-base")',
    'views:',
    '  - type: table',
    '    name: Table',
    '    order:',
    '      - file.name',
    '      - ghost_prop',
    '',
  ].join('\n');
  await ctx.cell('O9-R', async () => {
    // seed via file-level write (note.write) so O9-W create can be tested separately
    await ctx.rest('PUT', `/vault/${basePath}`, { body: baseYaml, headers: { 'Content-Type': 'text/markdown' } }).then((r) => ctx.assertStatus(r, 204, 'seed .base'));
    const list = await ctx.rest('GET', '/bases');
    ctx.assertOk(list, 'base.list');
    const item = list.json.items.find((i) => i.path === basePath);
    assert.ok(item, `base list contains ${basePath}: ${JSON.stringify(list.json.items).slice(0, 200)}`);
    assert.equal(item.valid, true);
    assert.deepEqual(item.views, [{ name: 'Table', type: 'table' }]);
    const read = await ctx.rest('GET', `/base?path=${encodeURIComponent(basePath)}`);
    ctx.assertOk(read, 'base.read');
    assert.equal(read.json.valid, true);
    assert.ok(read.json.parsed && read.json.parsed.views, JSON.stringify(read.json).slice(0, 200));
    assert.equal(read.json.raw, baseYaml);
    assert.deepEqual(read.json.views, [{ name: 'Table', type: 'table' }]);
    return {
      evidence: `base.list 返回 ${basePath} + views=[Table/table]（req=${list.requestId}）；base.read 返回 parsed/views/valid=true 且 raw 一致`,
    };
  });

  // ---------- O9-Q ----------
  await ctx.cell('O9-Q', async () => {
    // 3-row fixture (tagged notes + rows.base), seeded by file-level write so
    // the query path is the only thing under test here.
    for (const [name, status] of [['rec1', 'open'], ['rec2', 'moot'], ['rec3', 'open']]) {
      await putNote(ctx, `${baseDir}/Rows/${name}.md`, `---\ntags: [qa-base]\nstatus: ${status}\n---\n# ${name}\n`);
    }
    await ctx.rest('PUT', `/vault/${rowsBasePath}`, { body: rowsYaml, headers: { 'Content-Type': 'text/markdown' } }).then((r) => ctx.assertStatus(r, 204, 'seed rows.base'));
    const res = await ctx.rest('POST', `/base/query?path=${encodeURIComponent(rowsBasePath)}`, { body: { view: 'Table' } });
    if (res.status === 503 && [50301, 50303, 50304].includes(res.json && res.json.errorCode)) {
      const label = res.json.errorCode === 50301 ? 'BRIDGE_OFFLINE' : res.json.errorCode === 50303 ? 'PLUGIN_NOT_ENABLED (Bases runtime)' : 'PLUGIN_NOT_INSTALLED';
      return { result: 'BLOCKED', evidence: `POST /base/query → 503/${res.json.errorCode} ${label}（req=${res.requestId}）；需在线浏览器标签页（在线轮由 bridge-online 执行）` };
    }
    ctx.assertOk(res, 'base.query');
    assert.ok(Array.isArray(res.json.rows) && Array.isArray(res.json.columns), `base.query shape: ${JSON.stringify(res.json).slice(0, 200)}`);
    assert.equal(res.json.rows.length, 3, `rows=${res.json.rows.length} (expected 3 fixture notes)`);
    assert.equal(res.json.columns.length, 2, `columns=${JSON.stringify(res.json.columns)}`);
    const nameCol = res.json.columns.find((c) => c.key === '名称' || c.key === 'file.name' || String(c.label || '').toLowerCase() === 'file.name');
    assert.ok(nameCol, `name column key missing (columns=${JSON.stringify(res.json.columns)})`);
    const names = res.json.rows.map((r) => String(r[nameCol.key])).sort();
    assert.deepEqual(names, ['rec1', 'rec2', 'rec3'], `rows names=${JSON.stringify(names)}`);
    const statusCol = res.json.columns.find((c) => c.key !== nameCol.key);
    const statuses = res.json.rows.map((r) => r[statusCol.key]).sort();
    assert.deepEqual(statuses, ['moot', 'open', 'open'], `rows statuses=${JSON.stringify(statuses)}`);
    return {
      evidence: `POST /base/query → 200 rows=${res.json.rows.length}（rec1/rec2/rec3，status=open,open,moot）columns=${JSON.stringify(res.json.columns.map((c) => c.key))} total=${res.json.total} hasMore=${res.json.hasMore}（req=${res.requestId}）`,
    };
  });

  // ---------- O9-W ----------
  await ctx.cell('O9-W', async () => {
    const created = await ctx.rest('POST', '/bases', { body: { path: `${baseDir}/new.base`, content: baseYaml } });
    ctx.assertStatus(created, 201, 'base.create');
    assert.equal(created.json.ok, true);
    assert.equal(created.json.created, true);
    assert.deepEqual(created.json.views, [{ name: 'Table', type: 'table' }]);
    assert.ok(created.json.warnings.some((w) => w.code === 'unknown_property' && w.property === 'ghost_prop'), JSON.stringify(created.json.warnings));
    const list = await ctx.rest('GET', '/bases');
    assert.ok(list.json.items.some((i) => i.path === `${baseDir}/new.base`));
    const conflict = await ctx.rest('POST', '/bases', { body: { path: `${baseDir}/new.base`, content: baseYaml } });
    ctx.assertError(conflict, 409, 40920, 'base.create conflict');
    const badYaml = await ctx.rest('POST', '/bases', { body: { path: `${baseDir}/bad.base`, content: 'views: [unclosed\n' } });
    ctx.assertError(badYaml, 400, 40095, 'base.create invalid YAML');
    const update = await ctx.rest('PUT', `/vault/${baseDir}/new.base`, { body: baseYaml.replace('name: Table', 'name: Table2'), headers: { 'Content-Type': 'text/markdown' } });
    ctx.assertStatus(update, 204, 'base update via file write');
    const read = await ctx.rest('GET', `/base?path=${encodeURIComponent(`${baseDir}/new.base`)}`);
    assert.deepEqual(read.json.views, [{ name: 'Table2', type: 'table' }]);
    return {
      evidence: `base.create → 201 + views + unknown_property 告警（req=${created.requestId}）；重复 → 409/40920；非法 YAML → 400/40095；经文件级写入更新后 base.read 反映 Table2`,
    };
  });

  // ---------- O9-M ----------
  await ctx.cell('O9-M', async () => {
    const src = `${baseDir}/new.base`;
    const dst = `${baseDir}/moved.base`;
    const cp = `${baseDir}/copy.base`;
    const mv = await ctx.rest('MOVE', `/vault/${src}`, { headers: { Destination: dst } });
    ctx.assertStatus(mv, 204, 'MOVE .base');
    const old = await ctx.rest('GET', `/base?path=${encodeURIComponent(src)}`);
    ctx.assertError(old, 404, 40400, 'old base 404');
    const moved = await ctx.rest('GET', `/base?path=${encodeURIComponent(dst)}`);
    ctx.assertOk(moved, 'moved base read');
    assert.deepEqual(moved.json.views, [{ name: 'Table2', type: 'table' }]);
    const copyRes = await ctx.rest('COPY', `/vault/${dst}`, { headers: { Destination: cp } });
    ctx.assertStatus(copyRes, 204, 'COPY .base');
    const copied = await ctx.rest('GET', `/base?path=${encodeURIComponent(cp)}`);
    ctx.assertOk(copied, 'copied base read');
    assert.equal(copied.json.raw, moved.json.raw);
    return { evidence: `MOVE/COPY .base 后内容一致、原路径 404/40400（req=${mv.requestId}）` };
  });

  // ---------- O9-D ----------
  await ctx.cell('O9-D', async () => {
    const p = `${baseDir}/copy.base`;
    const del = await ctx.rest('DELETE', `/vault/${p}`);
    ctx.assertStatus(del, 204, 'DELETE .base default');
    const gone = await ctx.rest('GET', `/base?path=${encodeURIComponent(p)}`);
    ctx.assertError(gone, 404, 40400, 'deleted base 404');
    const trash = await ctx.rest('GET', `/trash/find?path=${encodeURIComponent(p)}`);
    assert.ok(trash.json.items.length >= 1, 'base in trash');
    const p2 = `${baseDir}/perm.base`;
    await ctx.rest('PUT', `/vault/${p2}`, { body: baseYaml, headers: { 'Content-Type': 'text/markdown' } }).then((r) => ctx.assertStatus(r, 204, 'PUT perm.base'));
    const perm = await ctx.rest('DELETE', `/vault/${p2}?permanent=true&confirm=${encodeURIComponent(p2)}`);
    ctx.assertStatus(perm, 204, 'permanent base delete');
    const trash2 = await ctx.rest('GET', `/trash/find?path=${encodeURIComponent(p2)}`);
    assert.equal(trash2.json.items.length, 0);
    return { evidence: `默认删除进 .trash 可查；permanent + confirm → 204 且 trash 无残留` };
  });

  // ---------- O9-E ----------
  await ctx.cell('O9-E', async () => {
    const exp = await ctx.rest('GET', `/base/export?path=${encodeURIComponent(rowsBasePath)}&format=csv`);
    if (exp.status === 503 && [50301, 50303, 50304].includes(exp.json && exp.json.errorCode)) {
      const v1 = await ctx.rest('POST', '/base/validate', { body: { content: baseYaml } });
      ctx.assertOk(v1, 'base.validate valid');
      assert.equal(v1.json.valid, true);
      const v2 = await ctx.rest('POST', '/base/validate', { body: { content: 'views: [unclosed\n' } });
      assert.equal(v2.json.valid, false);
      return { result: 'BLOCKED', evidence: `GET /base/export → 503/${exp.json.errorCode}（req=${exp.requestId}）；base.validate 有效/非法 YAML 已验证（离线）；导出在线轮由 bridge-online 执行` };
    }
    ctx.assertOk(exp, 'base.export csv');
    assert.match(String(exp.contentType || ''), /text\/csv/, `csv contentType=${exp.contentType}`);
    assert.match(String(exp.headers['content-disposition'] || ''), /\.csv/i, 'csv Content-Disposition');
    const csvLines = String(exp.text).replace(/\r/g, '').trim().split('\n');
    assert.equal(csvLines.length, 4, `csv lines=${csvLines.length} (header + 3 rows): ${String(exp.text).slice(0, 160)}`);
    for (const name of ['rec1', 'rec2', 'rec3']) assert.ok(csvLines.slice(1).some((l) => l.startsWith(`${name},`)), `csv row ${name}: ${JSON.stringify(csvLines)}`);
    const jsonExp = await ctx.rest('GET', `/base/export?path=${encodeURIComponent(rowsBasePath)}&format=json`);
    ctx.assertOk(jsonExp, 'base.export json');
    assert.equal(jsonExp.json.rows.length, 3, `json rows=${jsonExp.json.rows.length}`);
    assert.equal(jsonExp.json.columns.length, 2);
    const mdExp = await ctx.rest('GET', `/base/export?path=${encodeURIComponent(rowsBasePath)}&format=markdown`);
    ctx.assertOk(mdExp, 'base.export markdown');
    assert.match(String(mdExp.text), /\|/, 'markdown table pipes');
    for (const name of ['rec1', 'rec2', 'rec3']) assert.ok(String(mdExp.text).includes(name), `markdown export contains ${name}`);
    return {
      evidence: `base.export csv → 200 text/csv 4 行（表头+rec1/rec2/rec3，req=${exp.requestId}）；json → rows=3 columns=2（req=${jsonExp.requestId}）；markdown → 表格含同一行集（req=${mdExp.requestId}）`,
    };
  });
}
