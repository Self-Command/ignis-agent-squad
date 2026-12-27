// Online-only pass for cells that become verifiable when an Ignis browser
// tab (Obsidian runtime + companion bridge) is open: O11-R, O12-R, O16-X, O16-R.
// Run separately after opening the Ignis page; results override the offline
// BLOCKED entries. When the bridge is offline every cell stays BLOCKED.
import assert from 'node:assert/strict';

export const cells = ['O11-R', 'O12-R', 'O16-X', 'O16-R'];

function offline(res) {
  return res.status === 503 && res.json && res.json.errorCode === 50301;
}

export async function run(ctx) {
  // ---------- O11-R ----------
  await ctx.cell('O11-R', async () => {
    const res = await ctx.rest('GET', '/plugins');
    if (offline(res)) return { result: 'BLOCKED', evidence: `GET /plugins → 503/50301 BRIDGE_OFFLINE（req=${res.requestId}）；需在线浏览器标签页` };
    ctx.assertOk(res, 'plugin.list');
    const items = res.json.items;
    assert.ok(Array.isArray(items) && items.length > 0, 'plugin list non-empty');
    for (const p of items) {
      assert.ok(typeof p.id === 'string' && typeof p.name === 'string');
      assert.equal(typeof p.enabled, 'boolean');
      assert.equal(typeof p.hasApi, 'boolean');
    }
    const ids = new Set(items.map((p) => p.id));
    for (const coreId of ['file-explorer', 'backlink', 'canvas', 'command-palette']) {
      assert.ok(ids.has(coreId), `core plugin ${coreId} listed`);
    }
    const cfg = await ctx.rest('GET', '/plugins/config?file=core-plugins.json');
    ctx.assertOk(cfg, 'core-plugins.json');
    let compared = 0;
    for (const p of items.filter((x) => x.isCore)) {
      const want = cfg.json.config && cfg.json.config[p.id];
      if (typeof want === 'boolean') {
        assert.equal(p.enabled, want, `core plugin ${p.id} enabled mismatch`);
        compared += 1;
      }
    }
    const dataview = items.find((p) => p.id === 'dataview');
    if (dataview) assert.equal(dataview.hasApi, dataview.enabled, 'dataview hasApi reflects enabled');
    return {
      evidence: `GET /plugins → 200，${items.length} 个插件（${compared} 个核心插件 enabled 与 core-plugins.json 逐项一致；Dataview ${dataview ? '存在' : '未安装 → 不在列表'}；hasApi=true: ${items.filter((p) => p.hasApi).map((p) => p.id).join(',') || '无'}，req=${res.requestId}）`,
    };
  });

  // ---------- O12-R ----------
  await ctx.cell('O12-R', async () => {
    const res = await ctx.rest('GET', '/commands/');
    if (offline(res)) return { result: 'BLOCKED', evidence: `GET /commands/ → 503/50301 BRIDGE_OFFLINE（明确错误码非 500，req=${res.requestId}）；需在线浏览器标签页` };
    ctx.assertOk(res, 'command.list');
    const list = res.json.commands;
    assert.ok(Array.isArray(list) && list.length > 0, 'commands non-empty');
    for (const c of list) assert.ok(typeof c.id === 'string' && typeof c.name === 'string');
    assert.equal(new Set(list.map((c) => c.id)).size, list.length, 'command ids unique');
    return {
      evidence: `GET /commands/ → 200，${list.length} 个命令（id+name 唯一；前 2: ${list.slice(0, 2).map((c) => c.id).join(', ')}；req=${res.requestId}）`,
    };
  });

  // ---------- O16-X ----------
  await ctx.cell('O16-X', async () => {
    const res = await ctx.rest('POST', '/open/README.md');
    if (offline(res)) return { result: 'BLOCKED', evidence: `POST /open/README.md → 503/50301 BRIDGE_OFFLINE（req=${res.requestId}）；需在线浏览器标签页` };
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
    if (offline(active)) return { result: 'BLOCKED', evidence: `GET /ui/active → 503/50301 BRIDGE_OFFLINE（req=${active.requestId}）；需在线浏览器标签页` };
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
