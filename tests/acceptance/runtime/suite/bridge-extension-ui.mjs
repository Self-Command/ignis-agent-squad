// O15 Trash + O13 Plugin API/Extension + O10 Dataview + O12 Command + O16 UI runtime acceptance.
// Offline and online states are handled explicitly: browser-tab-dependent
// checks verify the online behaviour when the companion bridge answers, and
// otherwise verify the explicit 50301 BRIDGE_OFFLINE contract and stay BLOCKED.
import assert from 'node:assert/strict';
import { WORKSPACE } from './harness.mjs';
import { o10E, o10Q, o10R, o12X, o13Q, o13R, o13X } from './bridge-online-cells.mjs';

export const cells = [
  'O15-R', 'O15-Q', 'O15-D', 'O15-E',
  'O13-R', 'O13-Q', 'O13-X', 'O13-E',
  'O10-R', 'O10-Q', 'O10-E',
  'O12-R', 'O12-X',
  'O16-R', 'O16-X',
];

async function putNote(ctx, rel, content) {
  const res = await ctx.rest('PUT', `/vault/${rel}`, { body: content, headers: { 'Content-Type': 'text/markdown' } });
  ctx.assertStatus(res, 204, `PUT ${rel}`);
  return res;
}

function isOffline(res) {
  return res.status === 503 && res.json && res.json.errorCode === 50301;
}

export async function run(ctx, state = {}) {
  const W = WORKSPACE;
  const T = `${W}/Trash`;

  // ---------- O15-R ----------
  const t1 = `${T}/t1.md`;
  await ctx.cell('O15-R', async () => {
    await putNote(ctx, t1, '# trash me\n\ncontent-1\n');
    const del = await ctx.rest('DELETE', `/vault/${t1}`);
    ctx.assertStatus(del, 204, 'DELETE t1');
    const list = await ctx.rest('GET', '/trash');
    ctx.assertOk(list, 'trash.list');
    const item = list.json.items.find((i) => i.originalPath === t1);
    assert.ok(item, `trash list item for ${t1}: ${JSON.stringify(list.json.items).slice(0, 300)}`);
    assert.ok(item.trashPath.startsWith('.trash/'), `trashPath=${item.trashPath}`);
    assert.equal(item.type, 'file');
    assert.ok(item.size > 0 && typeof item.mtime === 'number');
    const sorted = list.json.items.map((i) => i.trashPath);
    assert.deepEqual(sorted, [...sorted].sort(), 'items sorted by trashPath');
    const mcp = await ctx.mcp('trash_list', {});
    assert.equal(mcp.isError, false);
    assert.ok(mcp.body.items.some((i) => i.originalPath === t1));
    return {
      evidence: `删除 ${t1} 后 GET /trash 返回 {trashPath:${item.trashPath}, originalPath:${t1}, type:file, size:${item.size}, mtime}（req=${list.requestId}），按 trashPath 升序；MCP trash_list 一致`,
    };
  });

  // ---------- O15-Q ----------
  await ctx.cell('O15-Q', async () => {
    const found = await ctx.rest('GET', `/trash/find?path=${encodeURIComponent(t1)}`);
    ctx.assertOk(found, 'trash.find');
    assert.ok(found.json.items.some((i) => i.originalPath === t1), JSON.stringify(found.json));
    const none = await ctx.rest('GET', `/trash/find?path=${encodeURIComponent(`${T}/never-deleted.md`)}`);
    ctx.assertOk(none, 'trash.find empty');
    assert.equal(none.json.items.length, 0);
    return {
      evidence: `GET /trash/find?path=${t1} 命中 1 条（req=${found.requestId}）；不存在原路径 → 空集`,
    };
  });

  // ---------- O15-E ----------
  await ctx.cell('O15-E', async () => {
    const exp = await ctx.rest('GET', '/trash/export');
    ctx.assertOk(exp, 'trash.export');
    assert.equal(exp.json.format, 'json');
    assert.equal(exp.json.vault, ctx.config.qaVault);
    assert.ok(Array.isArray(exp.json.items));
    assert.ok(exp.json.items.some((i) => i.originalPath === t1));
    assert.match(exp.headers['content-disposition'] || '', /trash-.*\.json/);
    const mcp = await ctx.mcp('trash_export', {});
    assert.equal(mcp.isError, false);
    assert.equal(mcp.body.format, 'json');
    assert.ok(mcp.body.items.some((i) => i.originalPath === t1));
    return {
      evidence: `GET /trash/export → JSON（format=json, vault=${ctx.config.qaVault}, total=${exp.json.total}, 含 t1，Content-Disposition trash-*.json，req=${exp.requestId}）；MCP trash_export 一致`,
    };
  });

  // ---------- O15-D ----------
  await ctx.cell('O15-D', async () => {
    const found = await ctx.rest('GET', `/trash/find?path=${encodeURIComponent(t1)}`);
    const trashPath = found.json.items[0].trashPath;
    const restore = await ctx.rest('POST', '/trash/restore', { body: { trashPath } });
    ctx.assertOk(restore, 'trash.restore');
    assert.equal(restore.json.ok, true);
    assert.equal(restore.json.restoredTo, t1);
    const restoredText = (await ctx.rest('GET', `/vault/${t1}`)).text;
    assert.equal(restoredText, '# trash me\n\ncontent-1\n');
    // conflict: delete again, recreate original, restore → 40920; overwrite=true → displacedTo
    await ctx.rest('DELETE', `/vault/${t1}`).then((r) => ctx.assertStatus(r, 204, 'DELETE again'));
    const t2 = `${T}/t2.md`;
    await putNote(ctx, t2, '# t2\n');
    await ctx.rest('DELETE', `/vault/${t2}`).then((r) => ctx.assertStatus(r, 204, 'DELETE t2'));
    const trash2 = (await ctx.rest('GET', `/trash/find?path=${encodeURIComponent(t2)}`)).json.items[0].trashPath;
    await putNote(ctx, t2, '# t2-current\n');
    const conflict = await ctx.rest('POST', '/trash/restore', { body: { trashPath: trash2 } });
    ctx.assertError(conflict, 409, 40920, 'restore conflict');
    const overwrite = await ctx.rest('POST', '/trash/restore', { body: { trashPath: trash2, overwrite: true } });
    ctx.assertOk(overwrite, 'restore overwrite');
    assert.ok(overwrite.json.displacedTo, 'displacedTo returned');
    assert.equal((await ctx.rest('GET', `/vault/${t2}`)).text, '# t2\n');
    // purge single: no confirm / wrong confirm / correct
    const t3 = `${T}/t3.md`;
    await putNote(ctx, t3, '# t3\n');
    await ctx.rest('DELETE', `/vault/${t3}`).then((r) => ctx.assertStatus(r, 204, 'DELETE t3'));
    const trash3 = (await ctx.rest('GET', `/trash/find?path=${encodeURIComponent(t3)}`)).json.items[0].trashPath;
    const noConfirm = await ctx.rest('POST', '/trash/purge', { body: { trashPath: trash3 } });
    ctx.assertError(noConfirm, 400, 40092, 'purge no confirm');
    const wrongConfirm = await ctx.rest('POST', '/trash/purge', { body: { trashPath: trash3, confirm: 'wrong' } });
    ctx.assertError(wrongConfirm, 400, 40093, 'purge wrong confirm');
    const purgeOne = await ctx.rest('POST', '/trash/purge', { body: { trashPath: trash3, confirm: trash3 } });
    ctx.assertOk(purgeOne, 'purge single');
    assert.deepEqual(purgeOne.json.purged, [trash3]);
    assert.equal(purgeOne.json.count, 1);
    assert.equal((await ctx.rest('GET', `/trash/find?path=${encodeURIComponent(t3)}`)).json.items.length, 0);
    // purge all: confirm must equal vault id
    const allNo = await ctx.rest('POST', '/trash/purge', { body: { all: true } });
    ctx.assertError(allNo, 400, 40092, 'purge all no confirm');
    const allWrong = await ctx.rest('POST', '/trash/purge', { body: { all: true, confirm: 'nope' } });
    ctx.assertError(allWrong, 400, 40093, 'purge all wrong confirm');
    const all = await ctx.rest('POST', '/trash/purge', { body: { all: true, confirm: ctx.config.qaVault } });
    ctx.assertOk(all, 'purge all');
    assert.ok(all.json.count >= 0);
    const allAgain = await ctx.rest('POST', '/trash/purge', { body: { all: true, confirm: ctx.config.qaVault } });
    ctx.assertOk(allAgain, 'purge all idempotent');
    assert.deepEqual(allAgain.json.purged, []);
    assert.equal(allAgain.json.count, 0);
    return {
      evidence: `trash.restore 恢复到原路径且内容一致（req=${restore.requestId}）；目标存在未 overwrite → 409/40920、overwrite=true → 200 且 displacedTo；trash.purge 缺 confirm → 400/40092、错 → 400/40093、正确（trashPath）→ purged 1 条（req=${purgeOne.requestId}）；all=true 需 confirm=vault id，重复清空幂等`,
    };
  });

  // ---------- O13-R / O13-Q / O13-X ----------
  await ctx.cell('O13-R', () => o13R(ctx));
  await ctx.cell('O13-Q', () => o13Q(ctx));
  await ctx.cell('O13-X', () => o13X(ctx));

  // ---------- O13-E ----------
  await ctx.cell('O13-E', async () => {
    const cap = await ctx.rest('GET', '/capabilities');
    ctx.assertOk(cap, 'capability.list');
    assert.equal(cap.json.apiVersion, '1');
    assert.equal(cap.json.plugin.id, 'local-rest-api');
    assert.equal(cap.json.vault, ctx.config.qaVault);
    assert.deepEqual(cap.json.policy, {
      readOnly: false,
      allowVaultDelete: false,
      confirmDestructive: true,
      adminEnabled: true,
      allowPublicRoutes: false,
    });
    assert.equal(cap.json.coreOps.length, 79);
    for (const op of cap.json.coreOps) {
      assert.ok(typeof op.op === 'string' && Array.isArray(op.cells) && typeof op.mutating === 'boolean');
      assert.ok(op.rest && typeof op.rest.method === 'string' && typeof op.rest.path === 'string');
    }
    assert.ok(Array.isArray(cap.json.adapters) && cap.json.adapters.length === 1);
    const dv = cap.json.adapters[0];
    assert.equal(dv.id, 'dataview');
    assert.equal(dv.sourcePlugin, 'dataview');
    assert.deepEqual(dv.operations.map((o) => o.op), ['dataview.detect', 'dataview.query']);
    assert.ok(Array.isArray(cap.json.extensions));
    for (const e of cap.json.extensions) {
      assert.ok(typeof e.id === 'string' && typeof e.name === 'string' && Array.isArray(e.routes) && Array.isArray(e.mcpTools), `extension entry: ${JSON.stringify(e).slice(0, 200)}`);
    }
    const mcp = await ctx.mcp('capabilities_list', {});
    assert.equal(mcp.isError, false);
    assert.equal(mcp.body.coreOps.length, 79);
    return {
      evidence: `GET /capabilities 返回 apiVersion=1、plugin=local-rest-api、79 coreOps（op/cells/mutating/rest 字段齐全）、adapters[dataview] 含名称/来源插件/2 操作（available=${dv.available} reason=${dv.unavailableReason}）、extensions=${cap.json.extensions.length}（${cap.json.extensions.map((e) => e.id).join(',') || '无'}）（req=${cap.requestId}）；MCP capabilities_list 一致`,
    };
  });

  // ---------- O10-R / O10-Q / O10-E ----------
  await ctx.cell('O10-R', () => o10R(ctx));
  await ctx.cell('O10-Q', () => o10Q(ctx));
  await ctx.cell('O10-E', () => o10E(ctx));

  // ---------- O12-R ----------
  await ctx.cell('O12-R', async () => {
    const res = await ctx.rest('GET', '/commands/');
    if (isOffline(res)) {
      return { result: 'BLOCKED', evidence: `GET /commands/ → 503/50301 BRIDGE_OFFLINE（明确错误码非 500，req=${res.requestId}）；需在线浏览器标签页` };
    }
    ctx.assertOk(res, 'command.list');
    const list = res.json.commands;
    assert.ok(Array.isArray(list) && list.length > 0, 'commands non-empty');
    for (const c of list) assert.ok(typeof c.id === 'string' && typeof c.name === 'string');
    assert.equal(new Set(list.map((c) => c.id)).size, list.length, 'command ids unique');
    return {
      evidence: `GET /commands/ → 200，${list.length} 个命令（id+name 唯一；前 2: ${list.slice(0, 2).map((c) => c.id).join(', ')}；req=${res.requestId}）`,
    };
  });

  // ---------- O12-X ----------
  await ctx.cell('O12-X', () => o12X(ctx, state));

  // ---------- O16-X ----------
  await ctx.cell('O16-X', async () => {
    const res = await ctx.rest('POST', '/open/README.md');
    if (isOffline(res)) {
      return { result: 'BLOCKED', evidence: `POST /open/README.md → 503/50301 BRIDGE_OFFLINE（req=${res.requestId}）；需在线浏览器标签页` };
    }
    ctx.assertStatus(res, 204, 'ui.open');
    const active = await ctx.rest('GET', '/ui/active');
    ctx.assertOk(active, 'ui.active after open');
    assert.equal(active.json.path, 'README.md', `active path after open: ${JSON.stringify(active.json)}`);
    return {
      evidence: `POST /open/README.md → 204（req=${res.requestId}）；随后 GET /ui/active → {path:"${active.json.path}"} 活动文件变为目标路径`,
    };
  });

  // ---------- O16-R ----------
  await ctx.cell('O16-R', async () => {
    const active = await ctx.rest('GET', '/ui/active');
    if (isOffline(active)) {
      return { result: 'BLOCKED', evidence: `GET /ui/active → 503/50301 BRIDGE_OFFLINE（req=${active.requestId}）；需在线浏览器标签页` };
    }
    ctx.assertOk(active, 'ui.active_file');
    assert.equal(typeof active.json.path, 'string', `active path: ${JSON.stringify(active.json)}`);
    const html = await ctx.rest('GET', `/vault/${encodeURIComponent(active.json.path)}`, { headers: { Accept: 'text/html' } });
    ctx.assertOk(html, 'ui.render');
    assert.match(html.contentType, /text\/html/);
    assert.ok(/<(?:h[1-6]|p|div|ul|ol|pre|code|table)\b/i.test(html.text), `rendered HTML shape: ${String(html.text).slice(0, 120)}`);
    const snippet = String(html.text).slice(0, 60).replace(/\s+/g, ' ');
    return {
      evidence: `GET /ui/active → {path:"${active.json.path}"}（req=${active.requestId}）；GET /vault/${active.json.path} Accept: text/html → 200 text/html 且含渲染标签（${snippet}…，req=${html.requestId}）`,
    };
  });
}
