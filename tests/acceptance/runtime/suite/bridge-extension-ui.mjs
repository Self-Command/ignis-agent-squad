// O15 Trash + O13 Plugin API/Extension + O10 Dataview + O12 Command + O16 UI runtime acceptance.
// Offline and online states are handled explicitly: browser-tab-dependent
// checks verify the online behaviour when the companion bridge answers, and
// otherwise verify the explicit 50301 BRIDGE_OFFLINE contract and stay BLOCKED.
import assert from 'node:assert/strict';
import { loadRuntimeConfig } from '../config.mjs';
import { WORKSPACE, createCtx } from './harness.mjs';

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

  // ---------- O13-R ----------
  await ctx.cell('O13-R', async () => {
    const ext = await ctx.rest('GET', '/extensions');
    ctx.assertOk(ext, 'extension.list');
    assert.ok(Array.isArray(ext.json.extensions), `extensions=${JSON.stringify(ext.json).slice(0, 200)}`);
    const root = await ctx.rest('GET', '/');
    ctx.assertOk(root, 'authenticated root status');
    assert.ok(Array.isArray(root.json.apiExtensions), `apiExtensions=${JSON.stringify(root.json.apiExtensions)}`);
    const plugins = await ctx.rest('GET', '/plugins');
    if (isOffline(plugins)) {
      assert.equal(ext.json.extensions.length, 0, 'extensions must be empty while the companion is offline');
      assert.equal(root.json.apiExtensions.length, 0, 'apiExtensions must be empty while the companion is offline');
      return {
        result: 'BLOCKED',
        evidence: `GET /extensions → {extensions:[]}（req=${ext.requestId}）、已鉴权 GET / → apiExtensions=[]；qa-test-ext 由 companion 在线注册，GET /plugins → 503/50301（req=${plugins.requestId}）；需在线浏览器标签页`,
      };
    }
    ctx.assertOk(plugins, 'plugin.list');
    const entry = ext.json.extensions.find((e) => e.id === 'qa-test-ext');
    assert.ok(entry, `GET /extensions 未含 qa-test-ext：${JSON.stringify(ext.json.extensions).slice(0, 240)}`);
    assert.equal(entry.name, 'QA Test Extension');
    assert.equal(entry.vaultId, ctx.config.qaVault);
    assert.ok(
      Array.isArray(entry.routes) && entry.routes.some((r) => r.path === '/qa-test-ext/echo' && String(r.method).toLowerCase() === 'get'),
      `routes=${JSON.stringify(entry.routes)}`,
    );
    assert.deepEqual([...entry.mcpTools].sort(), ['ext_qa_echo', 'ext_qa_mutate']);
    assert.ok(root.json.apiExtensions.some((e) => e.id === 'qa-test-ext'), `apiExtensions=${JSON.stringify(root.json.apiExtensions).slice(0, 240)}`);
    const plugin = plugins.json.items.find((p) => p.id === 'qa-test-ext');
    assert.ok(plugin && plugin.enabled === true && plugin.hasApi === true, `GET /plugins qa-test-ext=${JSON.stringify(plugin)}`);
    return {
      evidence: `GET /extensions → qa-test-ext（routes=/qa-test-ext/echo，mcpTools=ext_qa_echo,ext_qa_mutate，req=${ext.requestId}）；已鉴权 GET / apiExtensions 含 qa-test-ext；GET /plugins → qa-test-ext enabled=true hasApi=true（req=${plugins.requestId}）`,
    };
  });

  // ---------- O13-Q ----------
  await ctx.cell('O13-Q', async () => {
    const listed = await ctx.client.listTools();
    const names = listed.map((t) => t.name);
    const cap = await ctx.rest('GET', '/capabilities');
    ctx.assertOk(cap, 'capability.list');
    const ext = await ctx.rest('GET', '/extensions');
    ctx.assertOk(ext, 'extension.list');
    const plugins = await ctx.rest('GET', '/plugins');
    if (isOffline(plugins)) {
      assert.equal(listed.length, 79, `tools/list count=${listed.length}`);
      assert.ok(names.includes('vault_list') && names.includes('capabilities_list'));
      assert.equal(names.some((n) => /^ext_/.test(n)), false, 'no extension tools while the companion is offline');
      assert.equal(ext.json.extensions.length, 0);
      return {
        result: 'BLOCKED',
        evidence: `MCP tools/list → 79 个内置工具（含 vault_list/capabilities_list，无 ext_* — 离线扩展未注册，req=${plugins.requestId}）；扩展工具合并需在线浏览器标签页`,
      };
    }
    ctx.assertOk(plugins, 'plugin.list');
    for (const tool of ['ext_qa_echo', 'ext_qa_mutate']) {
      assert.ok(names.includes(tool), `tools/list 缺扩展工具 ${tool}（共 ${listed.length}）`);
    }
    assert.equal(listed.length, 81, `tools/list count=${listed.length}（应为 79 内置 + 2 扩展）`);
    const reg = ext.json.extensions.find((e) => e.id === 'qa-test-ext');
    assert.ok(reg, `extension.list 未含 qa-test-ext：${JSON.stringify(ext.json.extensions).slice(0, 200)}`);
    const mcpCap = await ctx.mcp('capabilities_list', {});
    assert.equal(mcpCap.isError, false);
    assert.ok(Array.isArray(mcpCap.body.extensions) && mcpCap.body.extensions.some((e) => e.id === 'qa-test-ext'), 'MCP capabilities_list.extensions 含 qa-test-ext');
    return {
      evidence: `MCP tools/list → ${listed.length} 个（79 内置 + 2 扩展 ext_qa_echo/ext_qa_mutate）；extension.list 含 qa-test-ext（req=${ext.requestId}）；MCP capabilities_list.extensions 含 qa-test-ext（req=${cap.requestId}）`,
    };
  });

  // ---------- O13-X ----------
  await ctx.cell('O13-X', async () => {
    const unreg = await ctx.rest('GET', '/ext/qa-not-registered');
    ctx.assertError(unreg, 404, 40400, 'unregistered extension route');
    const unreg2 = await ctx.rest('POST', '/extensions/does-not-exist', { body: {} });
    ctx.assertError(unreg2, 404, 40400, 'unregistered route under extensions prefix');
    const cap = await ctx.rest('GET', '/capabilities');
    ctx.assertOk(cap, 'capability.list');
    const surface = cap.json.coreOps.map((o) => `${o.op} ${o.mcp || ''} ${o.rest ? o.rest.path : ''}`).join(' ');
    assert.equal(/eval|\bexec\b|\bproxy\b/i.test(surface), false, 'no eval/exec/proxy on API surface');
    const plugins = await ctx.rest('GET', '/plugins');
    if (isOffline(plugins)) {
      const dv = await ctx.rest('POST', '/dataview/query', { body: { query: 'LIST FROM ""' } });
      assert.equal(dv.status, 503, `dataview.query status=${dv.status}`);
      const code = dv.json && dv.json.errorCode;
      assert.ok([50301, 50303, 50304].includes(code), `dataview.errorCode=${code}`);
      return {
        result: 'BLOCKED',
        evidence: `未注册扩展路径 → 404/40400（req=${unreg.requestId}）；API 表面无 eval/exec/proxy；离线 dataview.query → 503/${code}（req=${dv.requestId}）；扩展路由/MCP 工具与 Dataview 成功调用需在线浏览器标签页（GET /plugins → 503/50301，req=${plugins.requestId}）`,
      };
    }
    ctx.assertOk(plugins, 'plugin.list');
    const echo = await ctx.rest('GET', '/qa-test-ext/echo?msg=hello-env');
    ctx.assertOk(echo, 'extension.route GET echo');
    assert.equal(echo.json.ok, true);
    assert.equal(echo.json.extension, 'qa-test-ext');
    assert.equal(echo.json.method, 'GET');
    assert.equal(echo.json.echo, 'hello-env');
    assert.equal(echo.json.vault, ctx.config.qaVault);
    const mcpEcho = await ctx.mcp('ext_qa_echo', { text: 'hello-mcp' });
    assert.equal(mcpEcho.isError, false);
    assert.equal(mcpEcho.body.ok, true);
    assert.equal(mcpEcho.body.extension, 'qa-test-ext');
    assert.equal(mcpEcho.body.echo, 'hello-mcp');
    const mcpMutate = await ctx.mcp('ext_qa_mutate', { value: 'hello-mutate' });
    assert.equal(mcpMutate.isError, false);
    assert.equal(mcpMutate.body.accepted, 'hello-mutate');
    const dv = await ctx.rest('POST', '/dataview/query', { body: { query: 'LIST FROM ""', format: 'json' } });
    ctx.assertOk(dv, 'dataview.query via O13-X');
    assert.ok(
      typeof dv.json.rowCount === 'number' || Array.isArray(dv.json.values) || Array.isArray(dv.json.rows),
      `dataview response: ${JSON.stringify(dv.json).slice(0, 160)}`,
    );
    return {
      evidence: `扩展路由 GET /qa-test-ext/echo?msg=hello-env → 200 echo=hello-env（req=${echo.requestId}）；MCP ext_qa_echo → echo=hello-mcp、ext_qa_mutate → accepted（非只读实例）；Dataview query → 200 rowCount=${dv.json.rowCount}（req=${dv.requestId}）；未注册路径 404/40400、API 表面无 eval/exec/proxy`,
    };
  });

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

  // ---------- O10-R ----------
  await ctx.cell('O10-R', async () => {
    const res = await ctx.rest('GET', '/dataview');
    if (res.status === 200) {
      assert.equal(res.json.installed, true, `installed=${res.json.installed}`);
      assert.equal(res.json.enabled, true, `enabled=${res.json.enabled}`);
      assert.equal(res.json.hasApi, true, `hasApi=${res.json.hasApi}`);
      const cap = await ctx.rest('GET', '/capabilities');
      ctx.assertOk(cap, 'capability.list');
      const adapter = cap.json.adapters.find((a) => a.id === 'dataview');
      assert.ok(adapter && adapter.available === true, `capabilities adapters[dataview]=${JSON.stringify(adapter)}`);
      return {
        evidence: `GET /dataview → 200 installed=true enabled=true hasApi=true version=${res.json.version || 'n/a'}（req=${res.requestId}）；capabilities adapters[dataview].available=true（req=${cap.requestId}）`,
      };
    }
    const code = res.status === 503 ? res.json && res.json.errorCode : null;
    if ([50301, 50303, 50304].includes(code)) {
      const why = code === 50304 ? 'PLUGIN_NOT_INSTALLED' : code === 50303 ? 'PLUGIN_NOT_ENABLED' : 'BRIDGE_OFFLINE';
      return { result: 'BLOCKED', evidence: `GET /dataview → 503/${code} ${why}（req=${res.requestId}）；启用时 hasApi=true 分支需在线浏览器标签页` };
    }
    ctx.assertOk(res, 'dataview.detect');
    throw new Error(`unexpected /dataview response: ${res.status} ${JSON.stringify(res.json)}`);
  });

  // ---------- O10-Q ----------
  await ctx.cell('O10-Q', async () => {
    const res = await ctx.rest('POST', '/dataview/query', { body: { query: 'LIST FROM ""' } });
    const code = res.status === 503 ? res.json && res.json.errorCode : null;
    if ([50301, 50303, 50304].includes(code)) {
      const why = code === 50304 ? 'PLUGIN_NOT_INSTALLED' : code === 50303 ? 'PLUGIN_NOT_ENABLED' : 'BRIDGE_OFFLINE';
      return { result: 'BLOCKED', evidence: `POST /dataview/query → 503/${code} ${why}（req=${res.requestId}）；LIST/TABLE 结果验证需在线浏览器标签页` };
    }
    ctx.assertOk(res, 'dataview.query LIST');
    assert.ok(
      typeof res.json.rowCount === 'number' || Array.isArray(res.json.values) || Array.isArray(res.json.rows),
      `LIST response: ${JSON.stringify(res.json).slice(0, 160)}`,
    );
    const listCount = res.json.rowCount;
    const table = await ctx.rest('POST', '/dataview/query', { body: { query: 'TABLE file.name FROM ""', format: 'json' } });
    ctx.assertOk(table, 'dataview.query TABLE');
    assert.ok(Array.isArray(table.json.rows) || Array.isArray(table.json.values), `TABLE response: ${JSON.stringify(table.json).slice(0, 160)}`);
    assert.equal(table.json.rowCount, listCount, `TABLE rowCount=${table.json.rowCount} vs LIST rowCount=${listCount}`);
    const empty = await ctx.rest('POST', '/dataview/query', { body: { query: 'LIST FROM "NoSuchFolder-ignis-qa"', format: 'json' } });
    ctx.assertOk(empty, 'dataview.query empty set');
    assert.equal(empty.json.rowCount, 0, `empty query rowCount=${empty.json.rowCount}: ${JSON.stringify(empty.json).slice(0, 160)}`);
    return {
      evidence: `LIST FROM "" → 200 rowCount=${listCount}（req=${res.requestId}）；TABLE file.name FROM "" → 200 rowCount=${table.json.rowCount}（req=${table.requestId}）；无匹配 LIST → 200 rowCount=0 空集非错误（req=${empty.requestId}）`,
    };
  });

  // ---------- O10-E ----------
  await ctx.cell('O10-E', async () => {
    const res = await ctx.rest('POST', '/dataview/query', { body: { query: 'TABLE file.name FROM ""', format: 'json' } });
    const code = res.status === 503 ? res.json && res.json.errorCode : null;
    if ([50301, 50303, 50304].includes(code)) {
      const why = code === 50304 ? 'PLUGIN_NOT_INSTALLED' : code === 50303 ? 'PLUGIN_NOT_ENABLED' : 'BRIDGE_OFFLINE';
      return { result: 'BLOCKED', evidence: `POST /dataview/query（format=json）→ 503/${code} ${why}（req=${res.requestId}）；JSON/table 输出与 Obsidian 抽样一致需在线浏览器标签页` };
    }
    ctx.assertOk(res, 'dataview.query format=json');
    assert.equal(res.json.format, 'json');
    assert.ok(Array.isArray(res.json.headers) && res.json.headers.length >= 1, `headers=${JSON.stringify(res.json.headers)}`);
    assert.ok(Array.isArray(res.json.rows), `rows missing: ${JSON.stringify(res.json).slice(0, 160)}`);
    assert.equal(res.json.rows.length, res.json.rowCount, `rows=${res.json.rows.length} rowCount=${res.json.rowCount}`);
    const mk = await ctx.rest('POST', '/dataview/query', { body: { query: 'TABLE file.name FROM ""', format: 'table' } });
    ctx.assertOk(mk, 'dataview.query format=table');
    assert.equal(mk.json.format, 'table');
    assert.equal(mk.json.rowCount, res.json.rowCount, 'table rowCount matches json rowCount');
    assert.match(String(mk.json.content), /\|/, 'markdown table contains pipe');
    return {
      evidence: `TABLE file.name FROM "" format=json → 200 headers=${JSON.stringify(res.json.headers)} rows=${res.json.rows.length} rowCount=${res.json.rowCount}（req=${res.requestId}）；format=table → 200 rowCount=${mk.json.rowCount}（req=${mk.requestId}）`,
    };
  });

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
  await ctx.cell('O12-X', async () => {
    // 1) Main QA instance keeps the default empty commandAllowlist (fail-closed):
    //    the allowlist gate rejects before bridge lookup, so 403/40304 works offline.
    const denied = await ctx.rest('POST', '/commands/editor:toggle-bold/', { body: {} });
    ctx.assertError(denied, 403, 40304, 'command not in allowlist');
    assert.equal(denied.json.details && denied.json.details.commandId, 'editor:toggle-bold');
    const denied2 = await ctx.rest('POST', '/commands/command-palette:open/', { body: {} });
    ctx.assertError(denied2, 403, 40304, 'command not in allowlist (command-palette:open)');
    const env = state.env || process.env;

    // 2) ro variant (8081): readOnly gate → 403/40301 (checked before bridge; no tab needed).
    let roNote = '未配置 IGNIS_QA_VARIANT_RO_ENV_FILE';
    let roOk = false;
    const roFile = (env.IGNIS_QA_VARIANT_RO_ENV_FILE || '').trim();
    if (roFile) {
      const loaded = loadRuntimeConfig({ IGNIS_QA_ENV_FILE: roFile });
      if (loaded.ok) {
        const rctx = createCtx({ config: loaded.config });
        try {
          const roRes = await rctx.rest('POST', '/commands/editor:toggle-bold/', { body: {} });
          rctx.assertError(roRes, 403, 40301, 'ro variant command.execute');
          roOk = true;
          roNote = `ro 变体（8081）POST /commands/editor:toggle-bold/ → 403/40301（req=${roRes.requestId}）`;
        } finally {
          await rctx.close();
        }
      } else {
        roNote = `ro 变体 env 无效：${[...loaded.missing, ...loaded.errors].join('; ')}`;
      }
    }

    // 3) policy variant (8082): allowlisted execution + awaitingUserInteraction need its browser tab.
    let policyNote = '未配置 IGNIS_QA_VARIANT_POLICY_ENV_FILE';
    let policyOk = false;
    const pFile = (env.IGNIS_QA_VARIANT_POLICY_ENV_FILE || '').trim();
    if (pFile) {
      const loaded = loadRuntimeConfig({ IGNIS_QA_ENV_FILE: pFile });
      if (loaded.ok) {
        const pctx = createCtx({ config: loaded.config });
        try {
          const cmdList = await pctx.rest('GET', '/commands/');
          if (cmdList.status === 503 && cmdList.json && cmdList.json.errorCode === 50301) {
            policyNote = `policy 变体 bridge 离线（GET /commands/ → 503/50301，req=${cmdList.requestId}）`;
          } else {
            pctx.assertOk(cmdList, 'policy GET /commands/');
            const exec = await pctx.rest('POST', '/commands/editor:toggle-bold/', { body: {} });
            pctx.assertStatus(exec, 204, 'policy allowlisted editor:toggle-bold');
            const hdrFalse = String(exec.headers['x-awaiting-user-interaction'] ?? '');
            assert.equal(hdrFalse, 'false', `policy editor:toggle-bold X-Awaiting-User-Interaction=${JSON.stringify(hdrFalse)}`);
            const popup = await pctx.rest('POST', '/commands/command-palette:open/', { body: {} });
            pctx.assertStatus(popup, 204, 'policy allowlisted command-palette:open');
            const hdrTrue = String(popup.headers['x-awaiting-user-interaction'] ?? '');
            assert.equal(hdrTrue, 'true', `policy command-palette:open X-Awaiting-User-Interaction=${JSON.stringify(hdrTrue)}`);
            const outside = await pctx.rest('POST', '/commands/app:open-settings/', { body: {} });
            pctx.assertError(outside, 403, 40304, 'policy command not in allowlist');
            const mcp = await pctx.mcp('command_execute', { commandId: 'command-palette:open' });
            assert.equal(mcp.isError, false, `MCP command_execute isError: ${JSON.stringify(mcp.body).slice(0, 160)}`);
            assert.equal(mcp.body.awaitingUserInteraction, true, `MCP command_execute awaitingUserInteraction=${JSON.stringify(mcp.body).slice(0, 160)}`);
            policyOk = true;
            policyNote = `policy 变体（8082）白名单内：editor:toggle-bold → 204 X-Awaiting-User-Interaction=${hdrFalse}（req=${exec.requestId}）、command-palette:open → 204 头=${hdrTrue}（req=${popup.requestId}）+ MCP command_execute awaitingUserInteraction=true（req=${mcp.requestId}）、app:open-settings → 403/40304`;
          }
        } finally {
          await pctx.close();
        }
      } else {
        policyNote = `policy 变体 env 无效：${[...loaded.missing, ...loaded.errors].join('; ')}`;
      }
    }

    const mainNote = `主实例默认空 commandAllowlist：editor:toggle-bold 与 command-palette:open → 403/40304（req=${denied.requestId}/${denied2.requestId}）`;
    if (policyOk && roOk) {
      return { evidence: `${mainNote}；${policyNote}；${roNote}` };
    }
    return { result: 'BLOCKED', evidence: `${mainNote}；${policyNote}；${roNote}` };
  });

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
