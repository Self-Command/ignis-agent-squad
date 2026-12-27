'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makePlugin, makeTmp, makeFakeAdmin, makeRpc, makeExtensions, withServer } = require('./helpers/harness');

const JSON_HEADERS = { 'Content-Type': 'application/json' };

function pluginManifest(dir, id) {
  const p = path.join(dir, '.obsidian', 'plugins', id);
  fs.mkdirSync(p, { recursive: true });
  fs.writeFileSync(path.join(p, 'manifest.json'), JSON.stringify({ id, name: id, version: '1.0.0' }));
  return p;
}

test('plugin settings/config ops: merge, backup list, byte-identical restore, whitelist enforcement', async () => {
  const dir = makeTmp();
  const plugin = makePlugin({ vaults: { vault: dir } });
  const pdir = pluginManifest(dir, 'dataview');
  await withServer(plugin, async (req) => {
    const missing = await req({ url: '/plugins/dataview/settings' });
    assert.deepEqual(missing.body, { id: 'dataview', exists: false, valid: true, settings: null });
    const set1 = await req({ method: 'PUT', url: '/plugins/dataview/settings', headers: { ...JSON_HEADERS, body: { settings: { a: 1, b: 2 } } } });
    assert.equal(set1.status, 200);
    assert.equal(set1.body.needsReload, true);
    assert.equal(set1.body.backup, null);
    assert.equal(set1.body.path, '.obsidian/plugins/dataview/data.json');
    const bytesAfterFirst = fs.readFileSync(path.join(pdir, 'data.json'));
    const set2 = await req({ method: 'PUT', url: '/plugins/dataview/settings', headers: { ...JSON_HEADERS, body: { settings: { b: null, c: 3 } } } });
    assert.deepEqual(set2.body.settings, { a: 1, c: 3 });
    assert.ok(set2.body.backup);
    const get = await req({ url: '/plugins/dataview/settings' });
    assert.deepEqual(get.body, { id: 'dataview', exists: true, valid: true, settings: { a: 1, c: 3 } });

    const backups = await req({ url: '/plugins/backups?target=dataview' });
    assert.equal(backups.body.total, 1);
    assert.equal(backups.body.items[0].backupId, set2.body.backup);
    assert.ok(backups.body.items[0].createdAt);
    const restore = await req({ method: 'POST', url: '/plugins/backups/restore', headers: { ...JSON_HEADERS, body: { target: 'dataview', backupId: set2.body.backup } } });
    assert.equal(restore.status, 200);
    assert.equal(restore.body.restoredFrom, set2.body.backup);
    assert.ok(restore.body.snapshot);
    assert.equal(restore.body.needsReload, true);
    assert.deepEqual(fs.readFileSync(path.join(pdir, 'data.json')), bytesAfterFirst);
    const backups2 = await req({ url: '/plugins/backups?target=dataview' });
    assert.equal(backups2.body.total, 2);

    const unknownPlugin = await req({ url: '/plugins/nope/settings' });
    assert.equal(unknownPlugin.status, 404);
    assert.equal(unknownPlugin.body.errorCode, 40403);
    const badId = await req({ url: '/plugins/BAD_ID/settings' });
    assert.equal(badId.body.errorCode, 40096);
    assert.equal(badId.body.details.kind, 'plugin_id');

    // config files whitelist
    const cfgSet = await req({ method: 'PUT', url: '/plugins/config?file=appearance.json', headers: { ...JSON_HEADERS, body: { config: { theme: 'moonstone' } } } });
    assert.equal(cfgSet.status, 200);
    assert.equal(cfgSet.body.needsReload, true);
    assert.equal(cfgSet.body.backup, null);
    const cfgGet = await req({ url: '/plugins/config?file=appearance.json' });
    assert.deepEqual(cfgGet.body, { file: 'appearance.json', exists: true, valid: true, config: { theme: 'moonstone' } });
    const cfgMerge = await req({ method: 'PUT', url: '/plugins/config?file=appearance.json', headers: { ...JSON_HEADERS, body: { config: { theme: null, accent: 'blue' }, merge: true } } });
    assert.deepEqual(cfgMerge.body.config, { accent: 'blue' });
    const cfgBackups = await req({ url: '/plugins/backups?target=appearance.json' });
    assert.equal(cfgBackups.body.total, 1);
    const cfgRestore = await req({ method: 'POST', url: '/plugins/backups/restore', headers: { ...JSON_HEADERS, body: { target: 'appearance.json', backupId: cfgMerge.body.backup } } });
    assert.equal(cfgRestore.status, 200);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, '.obsidian', 'appearance.json'), 'utf8')), { theme: 'moonstone' });
    const notWhitelisted = await req({ url: '/plugins/config?file=workspace.json' });
    assert.equal(notWhitelisted.status, 403);
    assert.equal(notWhitelisted.body.errorCode, 40302);
    assert.equal(notWhitelisted.body.details.reason, 'obsidian_not_whitelisted');
    const badBackup = await req({ method: 'POST', url: '/plugins/backups/restore', headers: { ...JSON_HEADERS, body: { target: 'appearance.json', backupId: '20200101T000000000Z-aaaa' } } });
    assert.equal(badBackup.status, 404);
    assert.equal(badBackup.body.errorCode, 40400);
  });
});

test('plugin enable/disable offline writes community-plugins.json with backup; core plugin rejected', async () => {
  const dir = makeTmp();
  pluginManifest(dir, 'calendar');
  fs.mkdirSync(path.join(dir, '.obsidian'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.obsidian', 'core-plugins.json'), JSON.stringify(['file-explorer']));
  const plugin = makePlugin({ vaults: { vault: dir } });
  await withServer(plugin, async (req) => {
    const enable = await req({ method: 'POST', url: '/plugins/calendar/enable' });
    assert.equal(enable.status, 200);
    assert.deepEqual({ ok: enable.body.ok, id: enable.body.id, enabled: enable.body.enabled, needsReload: enable.body.needsReload, already: enable.body.already }, { ok: true, id: 'calendar', enabled: true, needsReload: true, already: false });
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, '.obsidian', 'community-plugins.json'), 'utf8')), ['calendar']);
    const again = await req({ method: 'POST', url: '/plugins/calendar/enable' });
    assert.equal(again.body.already, true);
    const disable = await req({ method: 'POST', url: '/plugins/calendar/disable' });
    assert.equal(disable.body.enabled, false);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, '.obsidian', 'community-plugins.json'), 'utf8')), []);
    const unknown = await req({ method: 'POST', url: '/plugins/ghost/enable' });
    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.errorCode, 40403);
    const core = await req({ method: 'POST', url: '/plugins/file-explorer/enable' });
    assert.equal(core.status, 400);
    assert.equal(core.body.errorCode, 40091);
    assert.equal(core.body.details.reason, 'core_plugin_use_config');
    const badId = await req({ method: 'POST', url: '/plugins/-bad/enable' });
    assert.equal(badId.body.errorCode, 40096);
  });
});

test('plugin.list uses bridge; offline -> 50301', async () => {
  const dir = makeTmp();
  const rpc = makeRpc({ online: true, handlers: { 'plugins.list': async () => [{ id: 'dataview', name: 'Dataview', version: '0.5.50', enabled: true, hasApi: true, isCore: false }, { id: 'file-explorer', name: 'Files', version: '1.0', enabled: true, hasApi: false, isCore: true }] } });
  const plugin = makePlugin({ vaults: { vault: dir }, rpc });
  await withServer(plugin, async (req) => {
    const res = await req({ url: '/plugins' });
    assert.equal(res.status, 200);
    assert.equal(res.body.total, 2);
    assert.deepEqual(res.body.items.map((p) => p.id), ['dataview', 'file-explorer']);
    assert.equal(res.body.items[0].hasApi, true);
    assert.equal(res.body.items[1].isCore, true);
  });
  const offline = makePlugin({ vaults: { vault: dir }, rpc: makeRpc({ online: false }) });
  await withServer(offline, async (req) => {
    const res = await req({ url: '/plugins' });
    assert.equal(res.status, 503);
    assert.equal(res.body.errorCode, 50301);
  });
});

test('server ops: whitelist read, validated update, plugin enable/disable, admin errors', async () => {
  const dir = makeTmp();
  const admin = makeFakeAdmin();
  const plugin = makePlugin({ vaults: { vault: dir }, admin });
  await withServer(plugin, async (req) => {
    const get = await req({ url: '/server/settings' });
    assert.equal(get.status, 200);
    assert.deepEqual(Object.keys(get.body.settings).sort(), ['ignoreRules', 'maxBodyBytes', 'proxyMode', 'tabTitle', 'trustedVaults', 'writeCoalesceMs']);
    assert.equal('allowedHosts' in get.body.settings, false);
    assert.equal('wsOrigins' in get.body.settings, false);
    assert.equal('proxyAllowPrivate' in get.body.settings, false);

    const upd = await req({ method: 'PATCH', url: '/server/settings', headers: { ...JSON_HEADERS, body: { settings: { tabTitle: 'note', writeCoalesceMs: 250 } } } });
    assert.equal(upd.status, 200);
    assert.equal(upd.body.ok, true);
    assert.equal(upd.body.settings.tabTitle, 'note');
    assert.equal(upd.body.settings.writeCoalesceMs, 250);
    const lastCall = admin.calls.filter((c) => c[0] === 'settingsPost').pop();
    assert.deepEqual(lastCall[1], { tabTitle: 'note', writeCoalesceMs: 250 });

    const before = admin.calls.length;
    const invalidCases = [
      [{ proxyMode: 'everything' }, 'proxyMode'],
      [{ tabTitle: 'nope' }, 'tabTitle'],
      [{ writeCoalesceMs: 60001 }, 'writeCoalesceMs'],
      [{ maxBodyBytes: 0 }, 'maxBodyBytes'],
      [{ unknownKey: 1 }, 'settings'],
      [{ trustedVaults: ['missing-vault'] }, 'trustedVaults'],
      [{ proxyAllowlist: ['  '] }, 'proxyAllowlist'],
      [{ ignoreRules: [{ patterns: ['a**b**c**d**'] }] }, 'ignoreRules[0].patterns'],
      [{ ignoreRules: [{ patterns: [] }] }, 'ignoreRules[0].patterns'],
    ];
    for (const [settings, field] of invalidCases) {
      const res = await req({ method: 'PATCH', url: '/server/settings', headers: { ...JSON_HEADERS, body: { settings } } });
      assert.equal(res.status, 400, JSON.stringify(settings));
      assert.equal(res.body.errorCode, 40091, JSON.stringify(settings));
      assert.equal(res.body.details.field, field, JSON.stringify(settings));
    }
    const unknownKeyRes = await req({ method: 'PATCH', url: '/server/settings', headers: { ...JSON_HEADERS, body: { settings: { unknownKey: 1 } } } });
    assert.deepEqual(unknownKeyRes.body.details.unknownKeys, ['unknownKey']);
    assert.equal(admin.calls.length, before, 'invalid updates never reach Ignis');

    const list = await req({ url: '/server/plugins' });
    assert.equal(list.body.total, 1);
    assert.equal(list.body.items[0].id, 'local-rest-api');
    assert.equal(list.body.items[0].loaded, true);
    const enable = await req({ method: 'POST', url: '/server/plugins/local-rest-api/enable' });
    assert.equal(enable.status, 200);
    assert.deepEqual(enable.body, { ok: true, id: 'local-rest-api', vault: 'vault', enabled: true });
    assert.deepEqual(admin.calls.filter((c) => c[0] === 'pluginEnable').pop(), ['pluginEnable', 'local-rest-api', 'vault']);
    const missing = await req({ method: 'POST', url: '/server/plugins/nope/enable' });
    assert.equal(missing.status, 404);
    assert.equal(missing.body.errorCode, 40403);
  });
});

test('command ops: list via bridge, allowlist gate, awaitingUserInteraction header', async () => {
  const dir = makeTmp();
  const rpc = makeRpc({
    online: true,
    handlers: {
      'commands.list': async () => [{ id: 'z', name: 'Zeta' }, { id: 'a', name: 'Alpha' }],
      'commands.execute': async ({ commandId }) => {
        if (commandId === 'missing') return { __error: { message: 'Command not found: missing', statusCode: 404 } };
        return { commandId, awaitingUserInteraction: true };
      },
    },
  });
  const plugin = makePlugin({ vaults: { vault: dir }, rpc, config: { commandAllowlist: ['app:open', 'missing'] } });
  await withServer(plugin, async (req) => {
    const list = await req({ url: '/commands/' });
    assert.equal(list.status, 200);
    assert.deepEqual(list.body, { commands: [{ id: 'a', name: 'Alpha' }, { id: 'z', name: 'Zeta' }] });
    assert.equal(list.headers['x-total-count'], '2');
    const denied = await req({ method: 'POST', url: '/commands/app:other/' });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.errorCode, 40304);
    assert.equal(denied.body.details.commandId, 'app:other');
    const ok = await req({ method: 'POST', url: '/commands/app:open/' });
    assert.equal(ok.status, 204);
    assert.equal(ok.headers['x-awaiting-user-interaction'], 'true');
    const missing = await req({ method: 'POST', url: '/commands/missing/' });
    assert.equal(missing.status, 404);
    assert.equal(missing.body.errorCode, 40400);
  });
  const offline = makePlugin({ vaults: { vault: dir }, rpc: makeRpc({ online: false }) });
  await withServer(offline, async (req) => {
    const list = await req({ url: '/commands/' });
    assert.equal(list.status, 503);
    assert.equal(list.body.errorCode, 50301);
  });
});

test('ui ops: active path, observe-rendered HTML, open; offline returns 50301 (no fallback HTML)', async () => {
  const dir = makeTmp();
  fs.writeFileSync(path.join(dir, 'doc.md'), '# Hello\n');
  let online = true;
  const rpc = makeRpc({
    online: true,
    handlers: {
      'active.getPath': async () => ({ path: 'doc.md' }),
      'render.markdown': async ({ markdown }) => ({ html: `<h1>RENDERED</h1><pre>${markdown.length}</pre>` }),
      open: async () => ({ path: 'doc.md', opened: true }),
    },
  });
  rpc.isOnline = function () { return online; };
  const plugin = makePlugin({ vaults: { vault: dir }, rpc });
  await withServer(plugin, async (req) => {
    const active = await req({ url: '/ui/active' });
    assert.deepEqual(active.body, { path: 'doc.md' });
    const html = await req({ url: '/vault/doc.md', headers: { Accept: 'text/html' } });
    assert.equal(html.status, 200);
    assert.equal(html.headers['content-type'], 'text/html');
    assert.match(html.raw.toString(), /<h1>RENDERED<\/h1>/);
    const opened = await req({ method: 'POST', url: '/open/doc.md?newLeaf=true' });
    assert.equal(opened.status, 204);
    online = false;
    const offlineHtml = await req({ url: '/vault/doc.md', headers: { Accept: 'text/html' } });
    assert.equal(offlineHtml.status, 503);
    assert.equal(offlineHtml.body.errorCode, 50301);
    const offlineOpen = await req({ method: 'POST', url: '/open/doc.md' });
    assert.equal(offlineOpen.status, 503);
    assert.equal(offlineOpen.body.errorCode, 50301);
    const offlineActive = await req({ url: '/ui/active' });
    assert.equal(offlineActive.status, 503);
    assert.equal(offlineActive.body.errorCode, 50301);
  });
});

test('extension routes: authenticated dispatch + audit, public routes denied by default, unknown prefix 404', async () => {
  const dir = makeTmp();
  const summary = [{ vaultId: 'vault', id: 'example-ext', name: 'Example Ext', routes: [{ path: '/ext/hello', authenticated: true, method: 'get' }], mcpTools: ['ext_hello'] }];
  const extensions = makeExtensions({
    summary,
    routes: [
      { vaultId: 'vault', extensionId: 'example-ext', routeId: 'r1', path: '/ext/hello', method: 'get', authenticated: true },
      { vaultId: 'vault', extensionId: 'example-ext', routeId: 'r2', path: '/pub/hello', method: 'get', authenticated: false },
    ],
    tools: [{ name: 'ext_hello', description: 'ext', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true }, _toolId: 't1', extensionId: 'example-ext' }],
  });
  extensions.rpc = { call: async (vaultId, method, params) => ({ statusCode: 200, headers: { 'X-Ext': 'yes' }, bodyType: 'json', body: { method, routeId: params.routeId, ...(params.args !== undefined ? { args: params.args } : {}) } }) };
  const plugin = makePlugin({ vaults: { vault: dir }, extensions });
  await withServer(plugin, async (req) => {
    const listed = await req({ url: '/extensions' });
    assert.equal(listed.status, 200);
    assert.equal(listed.body.extensions.length, 1);
    assert.equal(listed.body.extensions[0].id, 'example-ext');

    const ext = await req({ url: '/ext/hello' });
    assert.equal(ext.status, 200);
    assert.equal(ext.headers['x-ext'], 'yes');
    assert.deepEqual(ext.body, { method: 'extension.route', routeId: 'r1' });

    const pub = await req({ url: '/pub/hello' });
    assert.equal(pub.status, 403);
    assert.equal(pub.body.errorCode, 40305);

    const missing = await req({ url: '/api/exec' });
    assert.equal(missing.status, 404);
    assert.equal(missing.body.errorCode, 40400);
    const exec2 = await req({ method: 'POST', url: '/api/ext/local-rest-api/exec', headers: { ...JSON_HEADERS, body: {} } });
    assert.equal(exec2.status, 404);
    assert.equal(exec2.body.errorCode, 40400);
    const proxy = await req({ method: 'POST', url: '/proxy', headers: { ...JSON_HEADERS, body: {} } });
    assert.equal(proxy.status, 404);
    assert.equal(proxy.body.errorCode, 40400);

    // audit records extensionId without args
    const audit = await req({ url: '/audit?op=extension.route' });
    assert.ok(audit.body.items.some((i) => i.extensionId === 'example-ext' && i.target === '/ext/hello'));
  });
});
