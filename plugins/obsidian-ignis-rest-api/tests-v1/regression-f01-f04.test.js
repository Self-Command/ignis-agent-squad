'use strict';

// Regression tests for the four defects found in the first real-Ignis acceptance
// run (DEV-153 report §6): F-01 search vendor JSON body, F-02 last-tag removal
// YAML, F-03 REST Target-Scope, F-04 vault create/enable lifecycle.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { makePlugin, makeTmp, makeFakeAdmin, makeReq, makeRes, withServer, MiniRouter } = require('./helpers/harness');
const { mountRoutes, rawBody } = require('../server-plugin/lib/routes');
const { dumpYaml, parseYaml } = require('../server-plugin/lib/yaml');
const { makeError } = require('../server-plugin/lib/api-error');

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const JSONLOGIC = 'application/vnd.olrapi.jsonlogic+json';
const PATCH_INSTRUCTION = 'application/vnd.olrapi.patch-instruction+json';

// Simulates Ignis before the plugin route: express.json() leaves req.body = {}
// for a vendor "+json" media type it does not parse, and the stream is unread.
function streamRequest({ method = 'POST', url = '/', headers = {}, payload = '', body = {} } = {}) {
  const bytes = Buffer.from(payload, 'utf8');
  const stream = Readable.from(bytes.length ? [bytes] : []);
  const lower = {};
  for (const [k, v] of Object.entries(headers)) lower[k.toLowerCase()] = v;
  lower.authorization = makeReq().get('authorization');
  lower['content-length'] = String(bytes.length);
  Object.assign(stream, {
    method,
    url,
    originalUrl: url,
    headers: lower,
    body,
    query: {},
    params: {},
    get(name) { return lower[String(name).toLowerCase()]; },
    is(type) {
      const ct = String(lower['content-type'] || '').split(';')[0].trim();
      return type === 'application/json' ? ct === 'application/json' : ct === type;
    },
  });
  return stream;
}

async function dispatchStream(plugin, opts) {
  const router = new MiniRouter();
  mountRoutes(router, plugin);
  const req = streamRequest(opts);
  const res = makeRes();
  await router.dispatch(req, res);
  return { status: res.statusCode, headers: res.headers, body: res.body, raw: res.rawBody };
}

// ---------- F-01 ----------

test('F-01: rawBody reads an unread vendor +json stream left behind as the {} placeholder', async () => {
  const req = streamRequest({ method: 'POST', headers: { 'Content-Type': JSONLOGIC }, payload: '{"==":[1,1]}', body: {} });
  await new Promise((resolve, reject) => rawBody(req, makeRes(), (e) => (e ? reject(e) : resolve())));
  assert.ok(Buffer.isBuffer(req.body));
  assert.equal(req.body.toString('utf8'), '{"==":[1,1]}');

  // Already parsed application/json bodies stay untouched.
  const parsed = { '===': [{ var: 'frontmatter.status' }, 'draft'] };
  const keep = makeReq({ method: 'POST', url: '/search', headers: { 'Content-Type': 'application/json' }, body: parsed });
  await new Promise((resolve, reject) => rawBody(keep, makeRes(), (e) => (e ? reject(e) : resolve())));
  assert.equal(keep.body, parsed);

  // An empty parsed JSON object whose stream is already consumed stays {}.
  const empty = makeReq({ method: 'POST', url: '/search', headers: { 'Content-Type': 'application/json' }, body: {} });
  await new Promise((resolve, reject) => rawBody(empty, makeRes(), (e) => (e ? reject(e) : resolve())));
  assert.deepEqual(empty.body, {});
});

test('F-01: POST /search with jsonlogic+json evaluates the real body, not an empty placeholder', async () => {
  const dir = makeTmp();
  fs.mkdirSync(path.join(dir, 'notes'));
  fs.writeFileSync(path.join(dir, 'notes', 'draft.md'), '---\nstatus: draft\n---\n# D\n');
  fs.writeFileSync(path.join(dir, 'notes', 'final.md'), '---\nstatus: final\n---\n# F\n');
  const plugin = makePlugin({ vaults: { vault: dir } });
  const rule = JSON.stringify({ '===': [{ var: 'frontmatter.status' }, 'draft'] });
  const res = await dispatchStream(plugin, {
    method: 'POST',
    url: '/search',
    headers: { 'Content-Type': JSONLOGIC },
    payload: rule,
    body: {},
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.map((r) => r.filename), ['notes/draft.md']);
});

test('F-01: malformed or non-object search bodies return 400/40094 instead of a silent []', async () => {
  const dir = makeTmp();
  fs.writeFileSync(path.join(dir, 'x.md'), '# X\n');
  const plugin = makePlugin({ vaults: { vault: dir } });
  for (const payload of ['{"===', '[1,2]', '', 'null', '"rule"']) {
    const res = await dispatchStream(plugin, {
      method: 'POST',
      url: '/search',
      headers: { 'Content-Type': JSONLOGIC },
      payload,
      body: {},
    });
    assert.equal(res.status, 400, `payload ${JSON.stringify(payload)}`);
    assert.equal(res.body.errorCode, 40094, `payload ${JSON.stringify(payload)}`);
  }
  await withServer(plugin, async (req) => {
    const parsedArray = await req({ method: 'POST', url: '/search', headers: { 'Content-Type': 'application/json', body: [1, 2] } });
    assert.equal(parsedArray.status, 400);
    assert.equal(parsedArray.body.errorCode, 40094);
  });
});

test('F-01: PATCH with patch-instruction+json reads the stream left as the {} placeholder', async () => {
  const dir = makeTmp();
  fs.writeFileSync(path.join(dir, 'p.md'), '# H\n\nold\n');
  const plugin = makePlugin({ vaults: { vault: dir } });
  const res = await dispatchStream(plugin, {
    method: 'PATCH',
    url: '/vault/p.md',
    headers: { 'Content-Type': PATCH_INSTRUCTION, 'Markdown-Patch-Version': '2' },
    payload: JSON.stringify({ targetType: 'heading', target: ['H'], operation: 'replace', content: 'new\n' }),
    body: {},
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.match(fs.readFileSync(path.join(dir, 'p.md'), 'utf8'), /new/);
});

// ---------- F-02 ----------

test('F-02: removing the last frontmatter tag writes valid YAML and keeps the note readable', async () => {
  const dir = makeTmp();
  fs.writeFileSync(path.join(dir, 't.md'), '---\ntitle: T\ntags:\n  - only-one\n---\n# T\n\nbody\n');
  const plugin = makePlugin({ vaults: { vault: dir } });
  await withServer(plugin, async (req) => {
    const removed = await req({
      method: 'POST',
      url: '/tags/remove?path=t.md',
      headers: { ...JSON_HEADERS, body: { tags: ['only-one'], position: 'frontmatter' } },
    });
    assert.equal(removed.status, 200, JSON.stringify(removed.body));
    assert.deepEqual(removed.body.changed, ['only-one']);
    assert.deepEqual(removed.body.tags, []);

    const raw = await req({ url: '/vault/t.md' });
    assert.equal(raw.status, 200, raw.raw && raw.raw.toString());
    const text = raw.raw.toString('utf8');
    assert.match(text, /^tags: \[\]$/m);

    const meta = await req({ url: '/vault/t.md', headers: { Accept: 'application/vnd.olrapi.note+json' } });
    assert.equal(meta.status, 200);
    assert.equal(meta.body.frontmatter.title, 'T');
    assert.deepEqual(meta.body.frontmatter.tags, []);

    const tags = await req({ url: '/tags/' });
    assert.equal(tags.status, 200);

    // Empty list → add → remove again stays valid.
    const reAdd = await req({
      method: 'POST',
      url: '/tags?path=t.md',
      headers: { ...JSON_HEADERS, body: { tags: ['two'], position: 'frontmatter' } },
    });
    assert.equal(reAdd.status, 200, JSON.stringify(reAdd.body));
    const reRemove = await req({
      method: 'POST',
      url: '/tags/remove?path=t.md',
      headers: { ...JSON_HEADERS, body: { tags: ['two'], position: 'frontmatter' } },
    });
    assert.equal(reRemove.status, 200, JSON.stringify(reRemove.body));
    assert.equal((await req({ url: '/vault/t.md' })).status, 200);
  });
});

test('F-02: dumpYaml keeps empty collections inline for nested values and array items', () => {
  const doc = dumpYaml({ title: 'T', tags: [], meta: {}, nested: { list: [] }, rows: [[]] });
  assert.deepEqual(parseYaml(doc), { title: 'T', tags: [], meta: {}, nested: { list: [] }, rows: [[]] });
});

test('F-02: property.set with empty array/object values writes parseable YAML', async () => {
  const dir = makeTmp();
  fs.writeFileSync(path.join(dir, 'p.md'), '---\ntitle: P\n---\n# P\n');
  const plugin = makePlugin({ vaults: { vault: dir } });
  await withServer(plugin, async (req) => {
    const setArr = await req({ method: 'PUT', url: '/properties?path=p.md', headers: { ...JSON_HEADERS, body: { key: 'list', value: [] } } });
    assert.equal(setArr.status, 200, JSON.stringify(setArr.body));
    const setObj = await req({ method: 'PUT', url: '/properties?path=p.md', headers: { ...JSON_HEADERS, body: { key: 'meta', value: {} } } });
    assert.equal(setObj.status, 200, JSON.stringify(setObj.body));
    const list = await req({ url: '/properties?path=p.md' });
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.properties.list, []);
    assert.deepEqual(list.body.properties.meta, {});
    assert.equal((await req({ url: '/vault/p.md' })).status, 200);
  });
});

// ---------- F-03 ----------

test('F-03: REST targeted reads honor Target-Scope and match MCP vault_read scope', async () => {
  const dir = makeTmp();
  fs.writeFileSync(path.join(dir, 'b.md'), '# Heading B\n\nPara B text ^block-b\n\n## Sub\n\nsecond para\n');
  const plugin = makePlugin({ vaults: { vault: dir } });
  await withServer(plugin, async (req) => {
    const marker = await req({ url: '/vault/b.md/heading/Heading%20B', headers: { 'Target-Scope': 'marker' } });
    assert.equal(marker.status, 200);
    assert.equal(marker.raw.toString(), 'Heading B');

    const content = await req({ url: '/vault/b.md/heading/Heading%20B' });
    assert.equal(content.status, 200);
    assert.match(content.raw.toString(), /Para B text/);

    const both = await req({ url: '/vault/b.md/heading/Heading%20B', headers: { 'Target-Scope': 'markerAndContent' } });
    assert.equal(both.status, 200);
    assert.match(both.raw.toString(), /^#+ Heading B/);
    assert.match(both.raw.toString(), /Para B text/);

    const blockMarker = await req({ url: '/vault/b.md/block/block-b', headers: { 'Target-Scope': 'marker' } });
    assert.equal(blockMarker.raw.toString(), 'block-b');
  });

  await withServer(plugin, async () => {});
  const req = makeReq({ method: 'POST', url: '/mcp/', headers: { 'Content-Type': 'application/json' }, body: {} });
  req.requestId = 'req-f03-0001';
  const mcp = await plugin.mcp.rpc(
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'vault_read', arguments: { path: 'b.md', targetType: 'heading', target: ['Heading B'], scope: 'marker' } },
    },
    req,
    makeRes(),
  );
  assert.equal(mcp.result.isError, undefined, JSON.stringify(mcp.result));
  assert.equal(mcp.result.content[0].text, 'Heading B');
});

// ---------- F-04 ----------

function makeVaultAdmin({ enabled = ['vault'], known = ['vault'], failEnable = false } = {}) {
  const base = makeFakeAdmin();
  const enabledSet = new Set(enabled);
  const knownSet = new Set(known);
  return {
    ...base,
    calls: base.calls,
    enabled: enabledSet,
    known: knownSet,
    failEnable,
    async pluginsList() {
      base.calls.push(['pluginsList']);
      return [{ id: 'local-rest-api', name: 'Local REST API', description: 'rest', hasBundledPlugin: true, bundledPluginId: 'local-rest-api', enabledVaults: [...enabledSet], loaded: true }];
    },
    async pluginEnable(id, vault) {
      base.calls.push(['pluginEnable', id, vault]);
      if (this.failEnable) throw makeError('UPSTREAM_UNAVAILABLE', 'Ignis management API returned 500');
      if (!knownSet.has(vault)) throw makeError('PLUGIN_NOT_FOUND', `unknown vault ${vault}`);
      enabledSet.add(vault);
      return { ok: true };
    },
    async pluginDisable(id, vault) {
      base.calls.push(['pluginDisable', id, vault]);
      enabledSet.delete(vault);
      return { ok: true };
    },
    async vaultInfo(vault) {
      base.calls.push(['vaultInfo', vault]);
      if (!knownSet.has(vault)) throw makeError('VAULT_NOT_FOUND', `Vault '${vault}' is not enabled for this plugin.`);
      return { id: vault, name: vault };
    },
    async vaultCreate(name) {
      base.calls.push(['vaultCreate', name]);
      knownSet.add(name);
      return { ok: true, id: name, path: `C:/vaults/${name}` };
    },
  };
}

function pluginWithAdmin(admin) {
  const dir = makeTmp();
  const plugin = makePlugin({ vaults: { vault: dir }, admin });
  plugin.ctx.getEnabledVaults = () => [...admin.enabled];
  return plugin;
}

test('F-04: vault.create enables the plugin for the new vault so it appears in GET /vaults', async () => {
  const admin = makeVaultAdmin();
  const plugin = pluginWithAdmin(admin);
  await withServer(plugin, async (req) => {
    const created = await req({ method: 'POST', url: '/vaults', headers: { ...JSON_HEADERS, body: { name: 'demo-2026' } } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.id, 'demo-2026');
    assert.deepEqual(
      admin.calls.filter((c) => c[0] === 'vaultCreate' || c[0] === 'pluginEnable'),
      [['vaultCreate', 'demo-2026'], ['pluginEnable', 'local-rest-api', 'demo-2026']],
    );
    const list = await req({ url: '/vaults' });
    assert.ok(list.body.vaults.includes('demo-2026'), JSON.stringify(list.body));
  });
});

test('F-04: vault.create enable failure returns 50302; server.plugins.enable?vault= retries idempotently', async () => {
  const admin = makeVaultAdmin({ failEnable: true });
  const plugin = pluginWithAdmin(admin);
  await withServer(plugin, async (req) => {
    const created = await req({ method: 'POST', url: '/vaults', headers: { ...JSON_HEADERS, body: { name: 'demo-2026' } } });
    assert.equal(created.status, 503, JSON.stringify(created.body));
    assert.equal(created.body.errorCode, 50302);
    assert.ok(admin.known.has('demo-2026'), 'vault was created on disk');
    assert.equal(admin.enabled.has('demo-2026'), false);

    admin.failEnable = false;
    const retry = await req({ method: 'POST', url: '/server/plugins/local-rest-api/enable?vault=demo-2026' });
    assert.equal(retry.status, 200, JSON.stringify(retry.body));
    assert.deepEqual(retry.body, { ok: true, id: 'local-rest-api', vault: 'demo-2026', enabled: true });
    assert.ok((await req({ url: '/vaults' })).body.vaults.includes('demo-2026'));
  });
});

test('F-04: server.plugins.enable/disable ?vault= targets a vault not yet enabled for this plugin', async () => {
  const admin = makeVaultAdmin({ enabled: ['vault'], known: ['vault', 'demo-2026'] });
  const plugin = pluginWithAdmin(admin);
  await withServer(plugin, async (req) => {
    const enable = await req({
      method: 'POST',
      url: '/server/plugins/local-rest-api/enable?vault=demo-2026',
      headers: { 'X-Ignis-Vault': 'vault' },
    });
    assert.equal(enable.status, 200, JSON.stringify(enable.body));
    assert.deepEqual(enable.body, { ok: true, id: 'local-rest-api', vault: 'demo-2026', enabled: true });
    assert.deepEqual(admin.calls.filter((c) => c[0] === 'pluginEnable').pop(), ['pluginEnable', 'local-rest-api', 'demo-2026']);
    assert.ok(admin.calls.some((c) => c[0] === 'vaultInfo' && c[1] === 'demo-2026'));
    assert.ok((await req({ url: '/vaults' })).body.vaults.includes('demo-2026'));

    const disable = await req({ method: 'POST', url: '/server/plugins/local-rest-api/disable?vault=demo-2026' });
    assert.equal(disable.status, 200, JSON.stringify(disable.body));
    assert.deepEqual(disable.body, { ok: true, id: 'local-rest-api', vault: 'demo-2026', enabled: false });
    assert.deepEqual(admin.calls.filter((c) => c[0] === 'pluginDisable').pop(), ['pluginDisable', 'local-rest-api', 'demo-2026']);

    // Omitted ?vault → §1.3 resolution (single enabled vault).
    const resolved = await req({ method: 'POST', url: '/server/plugins/local-rest-api/enable' });
    assert.equal(resolved.status, 200, JSON.stringify(resolved.body));
    assert.deepEqual(resolved.body, { ok: true, id: 'local-rest-api', vault: 'vault', enabled: true });
  });
});

test('F-04: server.plugins.enable rejects unknown or invalid ?vault= with 404/40401 before forwarding', async () => {
  const admin = makeVaultAdmin({ enabled: ['vault'], known: ['vault'] });
  const plugin = pluginWithAdmin(admin);
  await withServer(plugin, async (req) => {
    for (const target of ['no-such-vault', '../escape', 'CON']) {
      const res = await req({ method: 'POST', url: `/server/plugins/local-rest-api/enable?vault=${encodeURIComponent(target)}` });
      assert.equal(res.status, 404, target);
      assert.equal(res.body.errorCode, 40401, target);
    }
    assert.equal(admin.calls.some((c) => c[0] === 'pluginEnable'), false);
    const missing = await req({ method: 'POST', url: '/server/plugins/nope/enable?vault=demo-2026' });
    assert.equal(missing.status, 404);
    assert.equal(missing.body.errorCode, 40403);
  });
});

test('F-04: MCP server_plugin_enable accepts a vault argument for a not-yet-enabled vault', async () => {
  const admin = makeVaultAdmin({ enabled: ['vault'], known: ['vault', 'demo-2026'] });
  const plugin = pluginWithAdmin(admin);
  await withServer(plugin, async () => {});
  const req = makeReq({ method: 'POST', url: '/mcp/', headers: { 'Content-Type': 'application/json' }, body: {} });
  req.requestId = 'req-f04-0001';
  const rpc = await plugin.mcp.rpc(
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'server_plugin_enable', arguments: { vault: 'demo-2026', id: 'local-rest-api' } },
    },
    req,
    makeRes(),
  );
  assert.equal(rpc.result.isError, undefined, JSON.stringify(rpc.result));
  assert.deepEqual(rpc.result.structuredContent, { ok: true, id: 'local-rest-api', vault: 'demo-2026', enabled: true });
  assert.deepEqual(admin.calls.filter((c) => c[0] === 'pluginEnable').pop(), ['pluginEnable', 'local-rest-api', 'demo-2026']);
});
