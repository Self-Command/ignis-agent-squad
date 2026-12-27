'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { AdminClient, ROUTES } = require('../server-plugin/lib/admin');
const { makePlugin } = require('./helpers/harness');

function startServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

test('admin adapter: fixed loopback table only, Host passthrough, error mapping', async () => {
  assert.equal(Object.keys(ROUTES).some((k) => /exec|proxy/i.test(k)), false);
  for (const route of Object.values(ROUTES)) assert.equal(/\/api\/(exec|proxy)/.test(route.path({ id: 'x' })), false);

  const seen = [];
  const { server, port } = await startServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, host: req.headers.host, body });
      if (req.url === '/api/settings' && req.method === 'GET') return res.end(JSON.stringify({ tabTitle: 'vault', proxyMode: 'any' }));
      if (req.url === '/api/settings' && req.method === 'POST') return res.end(JSON.stringify({ ...JSON.parse(body || '{}'), tabTitle: 'note' }));
      if (req.url === '/api/vault/create') return res.writeHead(409, { 'Content-Type': 'application/json' }), res.end(JSON.stringify({ error: 'Vault already exists' }));
      if (req.url.startsWith('/api/vault/info')) return res.end(JSON.stringify({ id: 'vault', name: 'vault' }));
      if (req.url.startsWith('/api/fs/download-zip')) return res.end(Buffer.from('PKRAW'));
      if (req.url === '/slow') return;
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
    });
  });
  try {
    const plugin = makePlugin({ vaults: { vault: 'unused' }, config: { bridgeTimeoutMs: 300 } });
    plugin.ctx.config.port = port;
    const admin = new AdminClient(plugin);
    const fakeReq = { get: (name) => (name === 'Host' ? 'ignis.example.test' : undefined) };
    const settings = await admin.settingsGet(fakeReq);
    assert.equal(settings.tabTitle, 'vault');
    assert.equal(seen[0].host, 'ignis.example.test');
    assert.equal(seen[0].url, '/api/settings');

    const created = await admin.settingsPost({ tabTitle: 'note' }, fakeReq);
    assert.equal(created.tabTitle, 'note');
    assert.equal(seen[1].method, 'POST');

    await assert.rejects(() => admin.vaultCreate('demo', fakeReq), (e) => e.errorCode === 40922 && e.statusCode === 409);
    const info = await admin.vaultInfo('vault', fakeReq);
    assert.equal(info.name, 'vault');
    assert.equal(seen.some((s) => s.url === '/api/vault/info?vault=vault'), true);

    const zip = await admin.downloadZip({ vault: 'vault', path: 'Projects' }, fakeReq);
    assert.equal(zip.toString(), 'PKRAW');
    assert.equal(seen.some((s) => s.url === '/api/fs/download-zip?vault=vault&path=Projects'), true);

    // no generic request/proxy surface on the client
    assert.equal(typeof admin.request, 'undefined');
    assert.equal(typeof admin.proxy, 'undefined');

    // unreachable loopback -> 50302
    const deadPlugin = makePlugin({ vaults: { vault: 'unused' }, config: { bridgeTimeoutMs: 300 } });
    deadPlugin.ctx.config.port = 1;
    const dead = new AdminClient(deadPlugin);
    await assert.rejects(() => dead.settingsGet({}), (e) => e.errorCode === 50302 && e.statusCode === 503);

    // timeout -> 50402 (simulate with a server that never answers)
    const slow = await startServer(() => {});
    try {
      const slowPlugin = makePlugin({ vaults: { vault: 'unused' }, config: { bridgeTimeoutMs: 120 } });
      slowPlugin.ctx.config.port = slow.port;
      const slowAdmin = new AdminClient(slowPlugin);
      await assert.rejects(() => slowAdmin.settingsGet({}), (e) => e.errorCode === 50402 && e.statusCode === 504);
    } finally {
      slow.server.close();
    }
  } finally {
    server.close();
  }
});
