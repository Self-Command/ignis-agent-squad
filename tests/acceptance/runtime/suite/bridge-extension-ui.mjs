// O15 Trash + O13 Plugin API/Extension + O10 Dataview + O12 Command + O16 UI runtime acceptance.
// Offline and online states are handled explicitly: browser-tab-dependent
// checks verify the online behaviour when the companion bridge answers, and
// otherwise verify the explicit 50301 BRIDGE_OFFLINE contract and stay BLOCKED.
import assert from 'node:assert/strict';
import { WORKSPACE } from './harness.mjs';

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

export async function run(ctx) {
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
  await ctx.blockedCell(
    'O13-R',
    'BLOCKED: 测试扩展未注册（扩展须由来源插件经 companion getPublicApi 注册；QA vault 未安装测试扩展插件）',
    async () => {
      const ext = await ctx.rest('GET', '/extensions');
      ctx.assertOk(ext, 'extension.list');
      assert.ok(Array.isArray(ext.json.extensions));
      assert.equal(ext.json.extensions.length, 0, 'no extensions registered');
      const root = await ctx.rest('GET', '/');
      ctx.assertOk(root, 'authenticated root status');
      assert.ok(Array.isArray(root.json.apiExtensions), `apiExtensions=${JSON.stringify(root.json.apiExtensions)}`);
      return {
        evidence: `GET /extensions → {extensions:[]}（req=${ext.requestId}）；已鉴权 GET / → apiExtensions=[]；测试扩展注册后列出与 plugins hasApi=true 未验证`,
      };
    },
  );

  // ---------- O13-Q ----------
  await ctx.blockedCell(
    'O13-Q',
    'BLOCKED: tools/list 合并扩展工具需测试扩展注册（当前无注册扩展）',
    async () => {
      const listed = await ctx.client.listTools();
      assert.equal(listed.length, 79, `tools/list count=${listed.length}`);
      assert.ok(listed.some((t) => t.name === 'vault_list') && listed.some((t) => t.name === 'capabilities_list'));
      assert.equal(listed.some((t) => /^ext_/.test(t.name)), false, 'no extension tools without registration');
      return {
        evidence: `MCP tools/list → 79 个内置工具（18 上游 + 61 catalog，含 vault_list/capabilities_list，无 ext_* 工具）；扩展工具合并未验证`,
      };
    },
  );

  // ---------- O13-X ----------
  await ctx.blockedCell(
    'O13-X',
    'BLOCKED: 扩展路由/工具调用成功与 Dataview 适配器调用成功未验证（无测试扩展；QA vault 未安装 Dataview 插件）；未注册路径 404 与无 eval 表面已验证',
    async () => {
      const unreg = await ctx.rest('GET', '/ext/qa-not-registered');
      ctx.assertError(unreg, 404, 40400, 'unregistered extension route');
      const unreg2 = await ctx.rest('POST', '/extensions/does-not-exist', { body: {} });
      ctx.assertError(unreg2, 404, 40400, 'unregistered route under extensions prefix');
      const dv = await ctx.rest('POST', '/dataview/query', { body: { query: 'LIST' } });
      assert.equal(dv.status, 503, `dataview.query status=${dv.status}`);
      assert.ok([50301, 50303, 50304].includes(dv.json?.errorCode), `dataview.errorCode=${dv.json?.errorCode}`);
      const cap = await ctx.rest('GET', '/capabilities');
      const adapter = cap.json.adapters.find((a) => a.id === 'dataview');
      assert.ok(adapter && adapter.available === false && ['bridge_offline', 'plugin_not_installed', 'plugin_not_enabled'].includes(adapter.unavailableReason));
      const surface = cap.json.coreOps.map((o) => `${o.op} ${o.mcp || ''} ${o.rest ? o.rest.path : ''}`).join(' ');
      assert.equal(/eval|\bexec\b|\bproxy\b/i.test(surface), false, 'no eval/exec/proxy on API surface');
      return {
        evidence: `未注册扩展路径 → 404/40400（req=${unreg.requestId}）；dataview.query → 503/${dv.json?.errorCode}（req=${dv.requestId}）；capabilities adapters[dataview].available=false reason=${adapter.unavailableReason}；API 表面无 eval/exec/proxy`,
      };
    },
  );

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
    assert.equal(cap.json.extensions.length, 0);
    const mcp = await ctx.mcp('capabilities_list', {});
    assert.equal(mcp.isError, false);
    assert.equal(mcp.body.coreOps.length, 79);
    return {
      evidence: `GET /capabilities 返回 apiVersion=1、plugin=local-rest-api、79 coreOps（op/cells/mutating/rest 字段齐全）、adapters[dataview] 含名称/来源插件/2 操作（available=${dv.available} reason=${dv.unavailableReason}）、extensions=[]（req=${cap.requestId}）；MCP capabilities_list 一致`,
    };
  });

  // ---------- O10-R ----------
  await ctx.cell('O10-R', async () => {
    const res = await ctx.rest('GET', '/dataview');
    if (res.status === 200) {
      assert.equal(res.json.installed, true);
      assert.equal(res.json.hasApi, true);
      return { evidence: `GET /dataview → 200 installed=${res.json.installed} enabled=${res.json.enabled} hasApi=${res.json.hasApi}（req=${res.requestId}）` };
    }
    const code = res.status === 503 ? res.json && res.json.errorCode : null;
    if ([50301, 50303, 50304].includes(code)) {
      const why = code === 50304 ? 'PLUGIN_NOT_INSTALLED（浏览器 tab 在线，QA vault 未安装 Dataview 插件）' : code === 50303 ? 'PLUGIN_NOT_ENABLED' : 'BRIDGE_OFFLINE';
      return { result: 'BLOCKED', evidence: `GET /dataview → 503/${code} ${why}（req=${res.requestId}）；启用时 hasApi=true 分支未验证` };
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
      return { result: 'BLOCKED', evidence: `POST /dataview/query → 503/${code} ${why}（req=${res.requestId}）；LIST/TABLE 结果验证未执行` };
    }
    ctx.assertOk(res, 'dataview.query');
    assert.ok(res.json.rowCount !== undefined || Array.isArray(res.json.rows) || Array.isArray(res.json.values), JSON.stringify(res.json).slice(0, 160));
    return { evidence: `POST /dataview/query → 200 rowCount=${res.json.rowCount}（req=${res.requestId}）` };
  });

  // ---------- O10-E ----------
  await ctx.cell('O10-E', async () => {
    const res = await ctx.rest('POST', '/dataview/query', { body: { query: 'TABLE file.name', format: 'json' } });
    const code = res.status === 503 ? res.json && res.json.errorCode : null;
    if ([50301, 50303, 50304].includes(code)) {
      const why = code === 50304 ? 'PLUGIN_NOT_INSTALLED' : code === 50303 ? 'PLUGIN_NOT_ENABLED' : 'BRIDGE_OFFLINE';
      return { result: 'BLOCKED', evidence: `POST /dataview/query（format=json）→ 503/${code} ${why}（req=${res.requestId}）；JSON/table/list 输出与 Obsidian 抽样一致未执行` };
    }
    ctx.assertOk(res, 'dataview.query format');
    assert.equal(res.json.format, 'json');
    return { evidence: `POST /dataview/query format=json → 200 rowCount=${res.json.rowCount}（req=${res.requestId}）` };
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
  await ctx.blockedCell(
    'O12-X',
    'BLOCKED: 白名单内命令成功执行与 awaitingUserInteraction 需 commandAllowlist 配置（默认空，需重启插件）；白名单拒绝门已验证',
    async () => {
      const denied = await ctx.rest('POST', '/commands/editor:toggle-bold/', { body: {} });
      ctx.assertError(denied, 403, 40304, 'command not in allowlist');
      assert.equal(denied.json.details && denied.json.details.commandId, 'editor:toggle-bold');
      return {
        evidence: `默认空 commandAllowlist：POST /commands/editor:toggle-bold/ → 403/40304（details.commandId，req=${denied.requestId}）`,
      };
    },
  );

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
