'use strict';

// O14 / O1 loopback adapter: the only outbound HTTP call site in the plugin.
// Fixed allowlist table, no generic forwarding function; dangerous Ignis
// endpoints are absent by construction (negative acceptance AC-O14X / AC-E8).
const http = require('http');
const { makeError } = require('./api-error');

const LOOPBACK_HOST = '127.0.0.1';

const ROUTES = Object.freeze({
  settingsGet: { method: 'GET', path: () => '/api/settings' },
  settingsPost: { method: 'POST', path: () => '/api/settings' },
  pluginsList: { method: 'GET', path: () => '/api/plugins' },
  pluginEnable: { method: 'POST', path: (p) => `/api/plugins/${encodeURIComponent(p.id)}/enable` },
  pluginDisable: { method: 'POST', path: (p) => `/api/plugins/${encodeURIComponent(p.id)}/disable` },
  vaultInfo: { method: 'GET', path: () => '/api/vault/info' },
  vaultRefresh: { method: 'POST', path: () => '/api/vault/refresh' },
  vaultCreate: { method: 'POST', path: () => '/api/vault/create' },
  vaultRename: { method: 'POST', path: () => '/api/vault/rename' },
  vaultRemove: { method: 'DELETE', path: () => '/api/vault/remove' },
  downloadZip: { method: 'GET', path: () => '/api/fs/download-zip' },
});

class AdminClient {
  constructor(plugin) {
    this.plugin = plugin;
  }

  _port() {
    const ctx = this.plugin.ctx;
    const port = ctx && ctx.config && Number(ctx.config.port);
    return Number.isInteger(port) && port > 0 ? port : 8080;
  }

  _call(routeKey, { params = {}, query, body, req, timeoutMs, binary = false } = {}) {
    const route = ROUTES[routeKey];
    if (!route) return Promise.reject(makeError('INTERNAL_ERROR', 'Unknown admin route'));
    if (this.plugin.config.admin && this.plugin.config.admin.enabled === false) {
      return Promise.reject(makeError('ADMIN_DISABLED'));
    }
    const port = this._port();
    const pathname = route.path(params);
    const search = new URLSearchParams();
    for (const [k, v] of Object.entries(query || {})) {
      if (v !== undefined && v !== null) search.set(k, String(v));
    }
    const qs = search.toString();
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8');
    const inboundHost = req && typeof req.get === 'function' ? req.get('Host') : undefined;
    const headers = {
      Host: inboundHost || `${LOOPBACK_HOST}:${port}`,
      Accept: binary ? 'application/zip, application/json' : 'application/json',
      ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': String(payload.length) } : {}),
    };
    const options = {
      host: LOOPBACK_HOST,
      port,
      method: route.method,
      path: qs ? `${pathname}?${qs}` : pathname,
      headers,
      timeout: timeoutMs || this.plugin.config.bridgeTimeoutMs || 5000,
    };
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (fn, arg) => {
        if (settled) return;
        settled = true;
        fn(arg);
      };
      const request = http.request(options, (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => {
          const buffer = Buffer.concat(chunks);
          let json = null;
          try {
            json = JSON.parse(buffer.toString('utf8'));
          } catch {
            json = null;
          }
          finish(resolve, { status: response.statusCode, headers: response.headers, buffer, json });
        });
        response.on('error', (e) => finish(reject, makeError('UPSTREAM_UNAVAILABLE', String(e.message || e))));
      });
      request.on('timeout', () => {
        request.destroy();
        finish(reject, makeError('UPSTREAM_TIMEOUT'));
      });
      request.on('error', (e) => {
        finish(reject, makeError('UPSTREAM_UNAVAILABLE', `Ignis loopback request failed: ${e.code || e.message}`));
      });
      if (payload) request.write(payload);
      request.end();
    });
  }

  _expectOk(result, { notFoundCode, conflictCode, badRequestCode } = {}) {
    if (result.status >= 200 && result.status < 300) return result;
    if (result.status === 404 && notFoundCode) throw makeError(notFoundCode, undefined, { details: { upstreamStatus: 404 } });
    if (result.status === 409 && conflictCode) throw makeError(conflictCode, undefined, { details: { upstreamStatus: 409 } });
    if (result.status === 429) throw makeError('REFRESH_COOLDOWN');
    if (result.status === 400 && badRequestCode) throw makeError(badRequestCode, undefined, { details: { upstreamStatus: 400 } });
    const upstreamMessage = (result.json && (result.json.error || result.json.message)) || `upstream status ${result.status}`;
    throw makeError('UPSTREAM_UNAVAILABLE', `Ignis management API returned ${result.status}: ${String(upstreamMessage).slice(0, 200)}`, { details: { upstreamStatus: result.status } });
  }

  async settingsGet(req) {
    const result = await this._call('settingsGet', { req });
    return this._expectOk(result).json || {};
  }

  async settingsPost(body, req) {
    const result = await this._call('settingsPost', { body, req });
    return this._expectOk(result, { badRequestCode: 'VALIDATION_FAILED' }).json || {};
  }

  async pluginsList(req) {
    const result = await this._call('pluginsList', { req });
    const json = this._expectOk(result).json;
    return Array.isArray(json) ? json : (json && Array.isArray(json.plugins) ? json.plugins : []);
  }

  async pluginEnable(id, vault, req) {
    const result = await this._call('pluginEnable', { params: { id }, body: { vault }, req });
    return this._expectOk(result, { notFoundCode: 'PLUGIN_NOT_FOUND' }).json || {};
  }

  async pluginDisable(id, vault, req) {
    const result = await this._call('pluginDisable', { params: { id }, body: { vault }, req });
    return this._expectOk(result, { notFoundCode: 'PLUGIN_NOT_FOUND' }).json || {};
  }

  async vaultInfo(vault, req) {
    const result = await this._call('vaultInfo', { query: { vault }, req });
    return this._expectOk(result, { notFoundCode: 'VAULT_NOT_FOUND' }).json || {};
  }

  async vaultRefresh(vault, req) {
    const result = await this._call('vaultRefresh', { body: { vault }, req });
    return this._expectOk(result, { notFoundCode: 'VAULT_NOT_FOUND' }).json || {};
  }

  async vaultCreate(name, req) {
    const result = await this._call('vaultCreate', { body: { name }, req });
    return this._expectOk(result, { conflictCode: 'VAULT_ALREADY_EXISTS', badRequestCode: 'INVALID_NAME' }).json || {};
  }

  async vaultRename(vault, name, req) {
    const result = await this._call('vaultRename', { body: { vault, name }, req });
    return this._expectOk(result, { notFoundCode: 'VAULT_NOT_FOUND', conflictCode: 'VAULT_ALREADY_EXISTS', badRequestCode: 'INVALID_NAME' }).json || {};
  }

  async vaultRemove(vault, req) {
    const result = await this._call('vaultRemove', { query: { vault }, req });
    return this._expectOk(result, { notFoundCode: 'VAULT_NOT_FOUND' }).json || {};
  }

  async downloadZip({ vault, path = '' }, req) {
    const result = await this._call('downloadZip', { query: { vault, path }, req, binary: true, timeoutMs: 60000 });
    return this._expectOk(result, { notFoundCode: 'NOT_FOUND', badRequestCode: 'VALIDATION_FAILED' }).buffer;
  }
}

module.exports = { AdminClient, ROUTES, LOOPBACK_HOST };
