'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { Readable } = require('events');
const { loadForkConfig } = require('../../server-plugin/lib/config');
const { AuditLog } = require('../../server-plugin/lib/audit');
const { VaultService } = require('../../server-plugin/lib/service');
const { mountRoutes } = require('../../server-plugin/lib/routes');

function makeTmp(prefix = 'ignis-v1-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

// Fake BrowserRpc: records calls, optionally online with handlers.
function makeRpc({ online = false, handlers = {} } = {}) {
  const calls = [];
  const rpc = {
    online,
    calls,
    isOnline(vaultId) { return this.online && (typeof this._onlineVaults === 'function' ? this._onlineVaults(vaultId) : true); },
    async call(vaultId, method, params = {}, timeoutMs) {
      calls.push({ vaultId, method, params, timeoutMs });
      const handler = handlers[method] || handlers['*'];
      if (!this.online) {
        const e = new Error(`No active Ignis browser tab answered '${method}' for vault '${vaultId}'`);
        e.statusCode = 503;
        throw e;
      }
      if (!handler) {
        const e = new Error(`No handler for browser RPC ${method}`);
        e.statusCode = 500;
        throw e;
      }
      const result = await handler(params, { vaultId, method, timeoutMs });
      if (result && result.__error) {
        const e = new Error(result.__error.message || 'bridge error');
        e.statusCode = result.__error.statusCode || 500;
        throw e;
      }
      return result;
    },
    async tryCall(vaultId, method, params = {}, timeoutMs) {
      if (!this.isOnline(vaultId)) return null;
      try {
        return await this.call(vaultId, method, params, timeoutMs);
      } catch (e) {
        if (e && e.statusCode === 503) return null;
        throw e;
      }
    },
    close() {},
  };
  return rpc;
}

function makeExtensions({ tools = [], routes = [], summary = [] } = {}) {
  return {
    summary: () => summary,
    listTools: () => tools,
    findRoute: (vaultId, method, p, authenticated) => {
      const hit = routes.find((r) => r.vaultId === vaultId && (r.method === 'all' || r.method.toLowerCase() === String(method).toLowerCase()) && r.path === p && !!r.authenticated === !!authenticated);
      return hit ? { entry: hit, params: {} } : null;
    },
    rpc: null,
    close() {},
  };
}

function makePlugin({ vaults = { vault: null }, config = {}, rpc, admin, extensions, dataDir, version = '1.1.0' } = {}) {
  const dirs = {};
  for (const [id, dir] of Object.entries(vaults)) {
    if (dir) dirs[id] = dir;
  }
  const ctx = {
    dataDir: dataDir || makeTmp('ignis-data-'),
    log: () => {},
    config: {
      port: 0,
      getVaultPath: (id) => dirs[id] || null,
    },
    getEnabledVaults: () => Object.keys(dirs),
  };
  const baseConfig = {
    apiKey: 'test-key-0123456789',
    authorizationHeaderName: 'Authorization',
    defaultVault: null,
    corsOrigin: '*',
    verbose: false,
    bridgeTimeoutMs: 5000,
    readOnly: false,
    pathPolicy: { allow: [], deny: [] },
    allowVaultDelete: false,
    confirmDestructive: true,
    allowPublicRoutes: false,
    admin: { enabled: true },
    commandAllowlist: [],
    audit: { enabled: true, reads: false, maxBytes: 10 * 1024 * 1024, maxFiles: 10, failClosed: true },
  };
  const merged = { ...baseConfig, ...config, admin: { ...baseConfig.admin, ...(config.admin || {}) }, audit: { ...baseConfig.audit, ...(config.audit || {}) }, pathPolicy: { ...baseConfig.pathPolicy, ...(config.pathPolicy || {}) } };
  const fakeAdmin = admin || makeFakeAdmin();
  const plugin = {
    id: 'local-rest-api',
    version,
    ctx,
    config: merged,
    rpc: rpc || makeRpc({ online: false }),
    extensions: extensions || makeExtensions(),
    service: null,
    audit: new AuditLog(ctx.dataDir, merged.audit),
    admin: fakeAdmin,
    mcp: null,
    _refreshAt: new Map(),
  };
  plugin.service = new VaultService(ctx, plugin.rpc, merged);
  return plugin;
}

function makeFakeAdmin(overrides = {}) {
  const calls = [];
  const data = {
    settings: { proxyMode: 'any', tabTitle: 'vault', writeCoalesceMs: 100, maxBodyBytes: 1000, trustedVaults: [], ignoreRules: [], allowedHosts: ['secret-host'], wsOrigins: ['*'], proxyAllowPrivate: true },
    plugins: [{ id: 'local-rest-api', name: 'Local REST API', description: 'rest', hasBundledPlugin: true, bundledPluginId: 'local-rest-api', enabledVaults: [], loaded: true }],
    ...overrides,
  };
  const admin = {
    calls,
    data,
    async settingsGet() { calls.push(['settingsGet']); return data.settings; },
    async settingsPost(body) { calls.push(['settingsPost', body]); data.settings = { ...data.settings, ...body }; return data.settings; },
    async pluginsList() { calls.push(['pluginsList']); return data.plugins; },
    async pluginEnable(id, vault) { calls.push(['pluginEnable', id, vault]); return { ok: true }; },
    async pluginDisable(id, vault) { calls.push(['pluginDisable', id, vault]); return { ok: true }; },
    async vaultInfo(vault) { calls.push(['vaultInfo', vault]); return { id: vault, name: vault, obsidianVersion: '1.9.0', trustPlugins: false, path: 'C:/secret/vault' }; },
    async vaultRefresh(vault) { calls.push(['vaultRefresh', vault]); return { ok: true, reconciled: true, drifted: false }; },
    async vaultCreate(name) { calls.push(['vaultCreate', name]); return { ok: true, id: name, path: `C:/vaults/${name}` }; },
    async vaultRename(vault, name) { calls.push(['vaultRename', vault, name]); return { ok: true, id: name, path: `C:/vaults/${name}` }; },
    async vaultRemove(vault) { calls.push(['vaultRemove', vault]); return { ok: true }; },
    async downloadZip({ vault, path: p }) { calls.push(['downloadZip', vault, p]); return Buffer.from(`PK-zip:${vault}:${p}`); },
  };
  return admin;
}

// Minimal Express-like router so REST routes can be exercised without adding dependencies.
class MiniRouter {
  constructor() {
    this.layers = [];
  }
  _add(method, matcher, handlers) {
    this.layers.push({ type: 'route', method, matcher, handlers });
  }
  use(arg1, ...rest) {
    if (typeof arg1 === 'string') {
      this.layers.push({ type: 'use', prefix: arg1, handlers: rest });
    } else {
      this.layers.push({ type: 'use', prefix: null, handlers: [arg1, ...rest] });
    }
  }
  get(m, ...h) { this._add('GET', m, h); }
  post(m, ...h) { this._add('POST', m, h); }
  put(m, ...h) { this._add('PUT', m, h); }
  patch(m, ...h) { this._add('PATCH', m, h); }
  delete(m, ...h) { this._add('DELETE', m, h); }
  all(m, ...h) { this._add('ALL', m, h); }
  _match(layer, method, p) {
    if (layer.type === 'use') {
      if (layer.prefix === null) return { params: {} };
      if (p === layer.prefix || p.startsWith(`${layer.prefix}/`)) return { params: {} };
      return null;
    }
    if (layer.method !== 'ALL' && layer.method !== method) return null;
    const m = layer.matcher;
    if (m instanceof RegExp) {
      const r = m.exec(p);
      return r ? { params: {} } : null;
    }
    const a = String(m).split('/');
    const b = String(p).split('/');
    if (a.length !== b.length) return null;
    const params = {};
    for (let i = 0; i < a.length; i++) {
      if (a[i].startsWith(':')) params[a[i].slice(1)] = decodeURIComponent(b[i]);
      else if (a[i] !== b[i]) return null;
    }
    return { params };
  }
  async dispatch(req, res) {
    const url = new URL(req.url, 'http://local');
    req.path = url.pathname;
    req.originalUrl = req.url;
    req.query = Object.fromEntries(url.searchParams.entries());
    req.params = {};
    let idx = 0;
    while (idx < this.layers.length) {
      const layer = this.layers[idx];
      const match = this._match(layer, req.method, req.path);
      idx++;
      if (!match) continue;
      req.params = { ...req.params, ...match.params };
      let proceeded = true;
      for (const fn of layer.handlers) {
        if (!proceeded) break;
        let nextCalled = false;
        let nextArg = null;
        let resolveNext = null;
        const nextWait = new Promise((resolve) => { resolveNext = resolve; });
        const next = (e) => { nextCalled = true; if (e) nextArg = e; resolveNext(); };
        const ret = fn(req, res, next);
        if (ret && typeof ret.then === 'function') await ret;
        else if (!nextCalled && !res.sent) await nextWait;
        if (nextArg) throw nextArg;
        proceeded = nextCalled;
      }
      if (!proceeded) return;
    }
  }
}

function makeReq({ method = 'GET', url = '/', headers = {}, body, authenticated = true, apiKey = 'test-key-0123456789' } = {}) {
  const lowerHeaders = {};
  for (const [k, v] of Object.entries(headers)) {
    if (k === 'body' || k === 'Body') { if (body === undefined) body = v; continue; }
    lowerHeaders[k.toLowerCase()] = v;
  }
  const req = {
    method,
    url,
    originalUrl: url,
    headers: lowerHeaders,
    body,
    query: {},
    params: {},
    readableEnded: true,
    get(name) { return lowerHeaders[String(name).toLowerCase()]; },
    is(type) {
      const ct = String(req.get('Content-Type') || '').split(';')[0].trim();
      if (type === 'application/json') return ct === 'application/json';
      return ct === type;
    },
    on() { return req; },
    off() { return req; },
    destroy() {},
  };
  if (authenticated && !lowerHeaders.authorization) lowerHeaders.authorization = `Bearer ${apiKey}`;
  return req;
}

function makeRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    rawBody: null,
    sent: false,
    jsonBody: false,
    setHeader(k, v) { this.headers[String(k).toLowerCase()] = String(v); return this; },
    getHeader(k) { return this.headers[String(k).toLowerCase()]; },
    status(code) { this.statusCode = code; return this; },
    type(t) { this.headers['content-type'] = t; return this; },
    json(v) { this.body = v; this.jsonBody = true; this.sent = true; return this; },
    send(v) {
      if (Buffer.isBuffer(v)) this.rawBody = v;
      else if (typeof v === 'object' && v !== null) { this.body = v; this.jsonBody = true; }
      else { this.rawBody = Buffer.from(String(v === undefined ? '' : v), 'utf8'); }
      this.sent = true;
      return this;
    },
    end(v) { if (v !== undefined) this.send(v); this.sent = true; return this; },
  };
  return res;
}

async function withServer(plugin, fn) {
  const router = new MiniRouter();
  mountRoutes(router, plugin);
  const request = async (opts) => {
    const req = makeReq(opts);
    const res = makeRes();
    await router.dispatch(req, res);
    return { status: res.statusCode, headers: res.headers, body: res.body, raw: res.rawBody, res, req };
  };
  return fn(request);
}

module.exports = { makeTmp, makeRpc, makeExtensions, makePlugin, makeFakeAdmin, MiniRouter, makeReq, makeRes, withServer, loadForkConfig };
