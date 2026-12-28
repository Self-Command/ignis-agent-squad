'use strict';

// Readable companion source (fork addition). Build with: node scripts/build-companion.js
// The generated dist/obsidian-local-rest-api.js is byte-identical to this file.
const obsidian = require('obsidian');
const { Plugin, Component, MarkdownRenderer, prepareSimpleSearch, getAllTags } = obsidian;
const CHANNEL = 'ignis-local-rest-api';

class ResponseShim {
  constructor() { this.statusCode = 200; this.headers = {}; this.body = null; this.bodyType = 'text'; this.ended = false; }
  status(code) { this.statusCode = Number(code); return this; }
  set(name, value) {
    if (typeof name === 'object') { for (const [k, v] of Object.entries(name)) this.set(k, v); return this; }
    this.headers[String(name)] = String(value);
    return this;
  }
  header(name, value) { return value === undefined ? this.headers[String(name)] : this.set(name, value); }
  setHeader(name, value) { this.set(name, value); }
  getHeader(name) { return this.headers[String(name)]; }
  type(value) { this.set('Content-Type', value.includes('/') ? value : `${value}`); return this; }
  json(value) { this.body = value; this.bodyType = 'json'; this.set('Content-Type', 'application/json; charset=utf-8'); this.ended = true; return this; }
  send(value) {
    if (value instanceof Uint8Array || value instanceof ArrayBuffer) {
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
      this.body = arrayBufferToBase64(bytes);
      this.bodyEncoding = 'base64';
      this.bodyType = 'binary';
    } else if (typeof value === 'object' && value !== null) {
      this.body = value;
      this.bodyType = 'json';
    } else {
      this.body = value == null ? '' : String(value);
      this.bodyType = 'text';
    }
    this.ended = true;
    return this;
  }
  end(value) { if (value !== undefined) this.send(value); else this.ended = true; return this; }
  redirect(codeOrUrl, url) {
    const code = typeof codeOrUrl === 'number' ? codeOrUrl : 302;
    const dest = typeof codeOrUrl === 'number' ? url : codeOrUrl;
    this.status(code).set('Location', dest).end();
    return this;
  }
  serialize() { return { statusCode: this.statusCode, headers: this.headers, body: this.body, bodyType: this.bodyType, bodyEncoding: this.bodyEncoding }; }
}

function arrayBufferToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
function base64ToBytes(s) {
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
function requestShim(raw) {
  let body = raw.body?.data;
  if (raw.body?.encoding === 'base64') body = base64ToBytes(raw.body.data || '');
  return {
    method: raw.method, path: raw.path, url: raw.url, originalUrl: raw.url,
    headers: raw.headers || {}, query: raw.query || {}, params: raw.params || {}, body,
    get(name) { const key = Object.keys(this.headers).find((k) => k.toLowerCase() === String(name).toLowerCase()); return key ? this.headers[key] : undefined; },
    header(name) { return this.get(name); },
  };
}
async function runHandlers(handlers, req, res) {
  let index = -1;
  const next = async (err) => {
    if (err) throw err;
    index++;
    const fn = handlers[index];
    if (!fn) return;
    let called = false;
    const p = fn(req, res, (e) => { called = true; return next(e); });
    if (p && typeof p.then === 'function') await p;
    if (!called && fn.length >= 3 && !res.ended) return;
  };
  await next();
}
function zodToJson(z) {
  if (!z) return {};
  const d = z._def || z.def || {};
  let type = d.typeName || d.type || z.constructor?.name || '';
  type = String(type).replace(/^Zod/, '').toLowerCase();
  if (type.includes('optional') || type.includes('default') || type.includes('nullable') || type.includes('catch')) return zodToJson(d.innerType || d.type || d.schema);
  if (type.includes('string')) return { type: 'string', description: z.description };
  if (type.includes('number')) return { type: 'number', description: z.description };
  if (type.includes('boolean')) return { type: 'boolean', description: z.description };
  if (type.includes('bigint')) return { type: 'integer', description: z.description };
  if (type.includes('literal')) return { const: d.value ?? d.values?.[0] };
  if (type.includes('enum')) { const values = d.values || Object.values(d.entries || {}); return { type: 'string', enum: [...new Set(values.filter((v) => typeof v === 'string'))] }; }
  if (type.includes('array')) return { type: 'array', items: zodToJson(d.type || d.element) };
  if (type.includes('union')) return { anyOf: (d.options || []).map(zodToJson) };
  if (type.includes('record')) return { type: 'object', additionalProperties: zodToJson(d.valueType || d.valueSchema) };
  if (type.includes('object')) {
    const shape = typeof d.shape === 'function' ? d.shape() : d.shape || z.shape || {};
    const properties = {}; const required = [];
    for (const [k, v] of Object.entries(shape)) {
      properties[k] = zodToJson(v);
      let optional = false;
      try { optional = typeof v.isOptional === 'function' && v.isOptional(); } catch { /* ignore */ }
      if (!optional) required.push(k);
    }
    return { type: 'object', properties, required, additionalProperties: false };
  }
  return {};
}
function schemaRecordToJson(record) {
  const properties = {}; const required = [];
  for (const [k, v] of Object.entries(record || {})) {
    properties[k] = zodToJson(v);
    let optional = false;
    try { optional = typeof v.isOptional === 'function' && v.isOptional(); } catch { /* ignore */ }
    if (!optional) required.push(k);
  }
  return { type: 'object', properties, required, additionalProperties: false };
}

// JSON-safe normalisation for Dataview values (DateTime/Link/Duration/circular objects).
function normalizeDataviewValue(value, seen = new WeakSet()) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object') return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value.toISOString === 'function' && value.constructor && /DateTime/.test(value.constructor.name || '')) return value.toISOString();
  if (seen.has(value)) return '[Circular]';
  seen.add(value);
  if (value.path !== undefined && (value.display !== undefined || value.subpath !== undefined || value.embed !== undefined)) {
    return { path: String(value.path), ...(value.display !== undefined ? { display: String(value.display) } : {}), ...(value.subpath !== undefined ? { subpath: String(value.subpath) } : {}) };
  }
  if (Array.isArray(value)) return value.map((v) => normalizeDataviewValue(v, seen));
  if (typeof value.asDays === 'function' || typeof value.asHours === 'function' || typeof value.asMilliseconds === 'function') return String(value);
  const out = {};
  for (const [k, v] of Object.entries(value)) out[k] = normalizeDataviewValue(v, seen);
  return out;
}

function codedError(codeKey, message, statusCode) {
  const e = new Error(`[${codeKey}] ${message}`);
  e.statusCode = statusCode || 503;
  return e;
}

class IgnisLocalRestApiBridge extends Plugin {
  async onload() {
    const ignis = window.__ignis;
    if (!ignis?.ws?.channel) { console.warn('[obsidian-local-rest-api] Ignis websocket API unavailable'); return; }
    this.channel = ignis.ws.channel(CHANNEL);
    this.routes = new Map();
    this.tools = new Map();
    this.extensionHandles = new Map();
    this.adapters = new Map();
    this.registerAdapter('dataview', this.dataviewAdapter());
    this.unsubRpc = this.channel.subscribe('rpc-request', (msg) => this.handleRpc(msg));
    this.previousRegistryValue = this.app.plugins?.plugins?.['obsidian-local-rest-api'];
    if (this.app.plugins?.plugins) this.app.plugins.plugins['obsidian-local-rest-api'] = this;
    this.unsubState = ignis.ws.onStateChange?.((state) => { if (state === 'open') this.announceAll(); });
    this.heartbeat = setInterval(() => this.announceHeartbeat(), 10000);
    this.registerInterval(this.heartbeat);
    setTimeout(() => this.announceAll(), 0);
    console.log('[obsidian-local-rest-api] Ignis browser companion loaded (fork v1.1.0)');
  }
  registerAdapter(id, impl) {
    this.adapters.set(id, impl);
    try { this.channel?.send('adapter-register', { vaultId: window.__ignis?.vault?.id, adapterId: id, ops: Object.keys(impl) }); } catch { /* ignore */ }
  }
  dataviewAdapter() {
    return {
      detect: async () => {
        const plugin = this.app.plugins?.plugins?.dataview;
        const manifest = this.app.plugins?.manifests?.dataview;
        const installed = !!(plugin || manifest || this.app.plugins?.enabledPlugins?.has?.('dataview'));
        if (!installed) throw codedError('PLUGIN_NOT_INSTALLED', 'Dataview is not installed in this vault', 503);
        const api = plugin?.api;
        if (!api || typeof api.query !== 'function') throw codedError('PLUGIN_NOT_ENABLED', 'Dataview is installed but not enabled', 503);
        return { installed: true, enabled: true, hasApi: true, ...(manifest?.version ? { version: manifest.version } : {}) };
      },
      query: async ({ query }) => {
        const plugin = this.app.plugins?.plugins?.dataview;
        if (!plugin) throw codedError('PLUGIN_NOT_INSTALLED', 'Dataview is not installed in this vault', 503);
        const api = plugin.api;
        if (!api || typeof api.query !== 'function') throw codedError('PLUGIN_NOT_ENABLED', 'Dataview is installed but not enabled', 503);
        let raw;
        try {
          raw = await api.query(String(query));
        } catch (e) {
          throw codedError('INVALID_DQL', e && e.message ? e.message : 'Invalid DQL query', 400);
        }
        // Dataview 0.5.x api.query() resolves to a Result wrapper { successful, value }.
        if (raw && typeof raw === 'object' && Object.prototype.hasOwnProperty.call(raw, 'successful')) {
          if (raw.successful === false) {
            const msg = raw.value instanceof Error ? raw.value.message : (typeof raw.value === 'string' ? raw.value : 'Invalid DQL query');
            throw codedError('INVALID_DQL', msg, 400);
          }
          raw = raw.value;
        }
        if (!raw || typeof raw !== 'object') return { type: 'unknown', values: [] };
        if (raw.type === 'table' || Array.isArray(raw.headers) || Array.isArray(raw.values)) {
          if (Array.isArray(raw.values) && !Array.isArray(raw.headers)) {
            return { type: 'list', values: raw.values.map((v) => normalizeDataviewValue(v)) };
          }
          const headers = Array.isArray(raw.headers) ? raw.headers : [];
          let rows = [];
          if (Array.isArray(raw.values)) rows = raw.values.map((row) => (Array.isArray(row) ? row.map((c) => normalizeDataviewValue(c)) : [normalizeDataviewValue(row)]));
          else if (raw.values && typeof raw.values === 'object') {
            const entries = Object.entries(raw.values);
            if (Array.isArray(entries[0]?.[1])) rows = entries[0][1].map((_, i) => [entries[0][1][i] && entries[0][1][i].key !== undefined ? entries[0][1][i].key : entries[0][1][i], ...entries.slice(1).map(([, arr]) => normalizeDataviewValue(arr[i]))]);
          }
          return { type: 'table', headers, rows };
        }
        return { type: 'unknown', values: [] };
      },
    };
  }
  announceHeartbeat() { this.channel?.send('bridge-heartbeat', { vaultId: window.__ignis?.vault?.id }); }
  announceAll() {
    this.channel?.send('bridge-online', { vaultId: window.__ignis?.vault?.id });
    for (const entry of this.routes.values()) this.sendRouteRegistration(entry);
    for (const entry of this.tools.values()) this.sendToolRegistration(entry);
  }
  sendRouteRegistration(r) { this.channel.send('extension-route-register', { vaultId: window.__ignis?.vault?.id, routeId: r.routeId, extensionId: r.extensionId, extensionName: r.extensionName, path: r.path, method: r.method, authenticated: r.authenticated }); }
  sendToolRegistration(t) { this.channel.send('extension-mcp-register', { vaultId: window.__ignis?.vault?.id, toolId: t.toolId, extensionId: t.extensionId, extensionName: t.extensionName, name: t.name, description: t.description, inputSchema: t.inputSchema, annotations: t.annotations }); }
  async handleRpc(msg) {
    const reply = (ok, value) => this.channel.send('rpc-response', { id: msg.id, vaultId: window.__ignis?.vault?.id, ok, ...(ok ? { result: value } : { error: value instanceof Error ? value.message : String(value), statusCode: value?.statusCode }) });
    try { reply(true, await this.dispatch(msg.method, msg.params || {})); } catch (e) { console.error('[obsidian-local-rest-api] RPC failed', msg.method, e); reply(false, e); }
  }
  file(filePath) {
    const f = this.app.vault.getAbstractFileByPath(String(filePath || ''));
    if (!f) throw Object.assign(new Error(`File not found: ${filePath}`), { statusCode: 404 });
    return f;
  }
  activeFile() {
    const f = this.app.workspace.getActiveFile();
    if (!f) throw Object.assign(new Error('No active file'), { statusCode: 404 });
    return f;
  }
  async dispatch(method, p) {
    if (method === 'active.getPath') return { path: this.activeFile().path };
    if (method === 'metadata.file') {
      const file = this.file(p.path);
      const cache = this.app.metadataCache.getFileCache(file) || {};
      const fm = { ...(cache.frontmatter || {}) }; delete fm.position;
      const direct = (cache.tags || []).filter(Boolean).map((t) => t.tag);
      const fmTags = Array.isArray(fm.tags) ? fm.tags.filter((t) => typeof t === 'string') : [];
      const tags = [...fmTags, ...direct].filter(Boolean).map((t) => String(t).replace(/^#/, ''));
      const unique = [...new Set(tags)];
      const backlinks = [];
      for (const [source, targets] of Object.entries(this.app.metadataCache.resolvedLinks || {})) if (targets && Object.prototype.hasOwnProperty.call(targets, file.path)) backlinks.push(source);
      return { tags: unique, frontmatter: fm, stat: file.stat, path: file.path, content: p.includeContent === false ? '' : await this.app.vault.cachedRead(file), links: Object.keys(this.app.metadataCache.resolvedLinks?.[file.path] || {}), backlinks, unresolvedLinks: Object.keys(this.app.metadataCache.unresolvedLinks?.[file.path] || {}) };
    }
    if (method === 'metadata.tags') {
      const counts = {};
      for (const file of this.app.vault.getMarkdownFiles()) {
        const cache = this.app.metadataCache.getFileCache(file); const tags = cache ? getAllTags(cache) : null; if (!tags) continue;
        for (const raw of tags) { const tag = raw.replace(/^#/, ''); counts[tag] = (counts[tag] || 0) + 1; const parts = tag.split('/'); for (let i = 1; i < parts.length; i++) { const parent = parts.slice(0, i).join('/'); counts[parent] = (counts[parent] || 0) + 1; } }
      }
      return { tags: Object.entries(counts).filter(([name]) => name).map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name)) };
    }
    if (method === 'search.simple') {
      const query = String(p.query || ''); const contextLength = Number(p.contextLength ?? 100); const search = prepareSimpleSearch(query); const results = [];
      for (const file of this.app.vault.getMarkdownFiles()) {
        const content = await this.app.vault.cachedRead(file); const prefix = file.basename + '\n\n'; const r = search(prefix + content); if (!r) continue;
        const offset = prefix.length; const matches = [];
        for (const mt of r.matches) {
          if (mt[0] < offset && mt[1] <= offset) matches.push({ match: { start: mt[0], end: Math.min(mt[1], file.basename.length), source: 'filename' }, context: file.basename });
          else if (mt[0] >= offset) { const s = mt[0] - offset, e = mt[1] - offset; matches.push({ match: { start: s, end: e, source: 'content' }, context: content.slice(Math.max(0, s - contextLength), Math.min(content.length, e + contextLength)) }); }
        }
        results.push({ filename: file.path, score: r.score, matches });
      }
      results.sort((a, b) => (b.score || 0) - (a.score || 0));
      return { results };
    }
    if (method === 'render.markdown') {
      const doc = (typeof activeDocument !== 'undefined' && activeDocument) || document;
      const el = doc.createElement('div'); const component = new Component(); component.load();
      try { await MarkdownRenderer.render(this.app, String(p.markdown || ''), el, String(p.path || ''), component); return { html: el.innerHTML }; } finally { component.unload(); }
    }
    if (method === 'file.delete') {
      const file = this.file(p.path);
      if (p.permanent) await this.app.vault.delete(file, true);
      else if (this.app.fileManager?.trashFile) await this.app.fileManager.trashFile(file);
      else await this.app.vault.delete(file);
      return { path: p.path, deleted: true, permanent: !!p.permanent };
    }
    if (method === 'file.move') {
      const file = this.file(p.path); const destination = this.destinationPath(file.path, p.destination);
      const exists = this.app.vault.getAbstractFileByPath(destination);
      if (exists && !p.allowOverwrite) throw Object.assign(new Error('Destination file already exists.'), { statusCode: 409 });
      if (exists && p.allowOverwrite) await this.app.vault.delete(exists, true);
      await this.ensureFolders(destination);
      if (this.app.fileManager?.renameFile) await this.app.fileManager.renameFile(file, destination); else await this.app.vault.rename(file, destination);
      return { oldPath: p.path, newPath: destination };
    }
    if (method === 'file.copy') {
      const file = this.file(p.path); const destination = this.destinationPath(file.path, p.destination);
      const exists = this.app.vault.getAbstractFileByPath(destination);
      if (exists && !p.allowOverwrite) throw Object.assign(new Error('Destination file already exists.'), { statusCode: 409 });
      if (exists && p.allowOverwrite) await this.app.vault.delete(exists, true);
      await this.ensureFolders(destination);
      if (this.app.vault.copy) await this.app.vault.copy(file, destination); else await this.app.vault.adapter.writeBinary(destination, await this.app.vault.readBinary(file));
      return { sourcePath: p.path, newPath: destination };
    }
    if (method === 'folder.move') {
      const folder = this.file(p.path); if (!folder.children) throw Object.assign(new Error('Not a folder'), { statusCode: 400 });
      const destination = String(p.destination || '').replace(/^\/+/, '').replace(/\/+$/, '');
      const exists = this.app.vault.getAbstractFileByPath(destination);
      if (exists && !p.allowOverwrite) throw Object.assign(new Error('Destination folder already exists.'), { statusCode: 409 });
      if (exists && p.allowOverwrite) await this.app.vault.delete(exists, true);
      await this.ensureFolders(`${destination}/x`);
      if (this.app.fileManager?.renameFile) await this.app.fileManager.renameFile(folder, destination); else await this.app.vault.rename(folder, destination);
      return { oldPath: p.path, newPath: destination };
    }
    if (method === 'folder.copy') {
      const folder = this.file(p.path); if (!folder.children) throw Object.assign(new Error('Not a folder'), { statusCode: 400 });
      const destination = String(p.destination || '').replace(/^\/+/, '').replace(/\/+$/, '');
      const exists = this.app.vault.getAbstractFileByPath(destination);
      if (exists && !p.allowOverwrite) throw Object.assign(new Error('Destination folder already exists.'), { statusCode: 409 });
      if (exists && p.allowOverwrite) await this.app.vault.delete(exists, true);
      await this.copyFolderRecursive(folder, destination);
      return { sourcePath: p.path, newPath: destination };
    }
    if (method === 'plugins.list') {
      const manifests = this.app.plugins?.manifests || {};
      const enabledSet = this.app.plugins?.enabledPlugins || new Set();
      const loaded = this.app.plugins?.plugins || {};
      const items = [];
      for (const [id, m] of Object.entries(manifests)) {
        items.push({ id, name: m.name || id, version: m.version || '', ...(m.author !== undefined ? { author: m.author } : {}), enabled: enabledSet.has?.(id) === true || !!loaded[id], hasApi: !!loaded[id], isCore: false, ...(m.isDesktopOnly !== undefined ? { isDesktopOnly: m.isDesktopOnly === true } : {}) });
      }
      const core = this.app.internalPlugins?.plugins || {};
      for (const [id, inst] of Object.entries(core)) {
        if (manifests[id]) continue;
        items.push({ id, name: inst?.instance?.name || inst?.name || id, version: '', enabled: inst?.enabled !== false, hasApi: !!loaded[id], isCore: true });
      }
      return items;
    }
    if (method === 'plugins.enable' || method === 'plugins.disable') {
      const id = String(p.id || '');
      const loaded = this.app.plugins?.plugins || {};
      const enabledSet = this.app.plugins?.enabledPlugins;
      const manifest = this.app.plugins?.manifests?.[id];
      if (method === 'plugins.enable') {
        if (!manifest) throw Object.assign(new Error(`Plugin not found: ${id}`), { statusCode: 404 });
        const already = (enabledSet?.has?.(id) === true) || !!loaded[id];
        if (!already) { if (typeof this.app.plugins?.enablePlugin !== 'function') throw new Error('app.plugins.enablePlugin unavailable'); await this.app.plugins.enablePlugin(id); }
        return { ok: true, id, enabled: true, already };
      }
      const already = !((enabledSet?.has?.(id) === true) || !!loaded[id]);
      if (!manifest && !loaded[id]) throw Object.assign(new Error(`Plugin not found: ${id}`), { statusCode: 404 });
      if (!already) { if (typeof this.app.plugins?.disablePlugin !== 'function') throw new Error('app.plugins.disablePlugin unavailable'); await this.app.plugins.disablePlugin(id); }
      return { ok: true, id, enabled: false, already };
    }
    if (method === 'commands.list') return Object.values(this.app.commands?.commands || {}).map((c) => ({ id: c.id, name: c.name })).sort((a, b) => a.name.localeCompare(b.name));
    if (method === 'commands.execute') {
      const id = String(p.commandId || '');
      if (!this.app.commands?.commands?.[id]) throw Object.assign(new Error(`Command not found: ${id}`), { statusCode: 404 });
      const doc = (typeof activeDocument !== 'undefined' && activeDocument) || document;
      const hadModal = !!doc.querySelector('.modal-container');
      this.app.commands.executeCommandById(id);
      await new Promise((resolve) => setTimeout(resolve, 0));
      const awaitingUserInteraction = !hadModal && !!doc.querySelector('.modal-container');
      return { commandId: id, awaitingUserInteraction };
    }
    if (method === 'open') { await this.app.workspace.openLinkText(String(p.path || ''), '', !!p.newLeaf); return { path: p.path, opened: true }; }
    if (method === 'adapter.invoke') {
      const adapter = this.adapters.get(p.adapterId);
      if (!adapter || typeof adapter[p.op] !== 'function') throw codedError('UNSUPPORTED', `Unknown adapter op: ${p.adapterId}.${p.op}`, 501);
      try { return await adapter[p.op](p.args || {}); }
      catch (e) { if (e && /\[(PLUGIN_NOT_INSTALLED|PLUGIN_NOT_ENABLED|INVALID_DQL)\]/.test(String(e.message))) throw e; throw e; }
    }
    if (method === 'bases.query') {
      const file = this.file(p.path);
      const bases = this.app.internalPlugins?.getPluginById?.('bases')?.instance || this.app.internalPlugins?.plugins?.bases?.instance || this.app.plugins?.plugins?.bases;
      const api = bases?.api || bases;
      if (api && typeof api.query === 'function') {
        const raw = await api.query(file, p.view, { limit: p.limit, offset: p.offset });
        const rows = Array.isArray(raw?.rows) ? raw.rows : (Array.isArray(raw?.values) ? raw.values : []);
        const columns = Array.isArray(raw?.columns) ? raw.columns : (rows[0] ? Object.keys(rows[0]).map((key) => ({ key })) : []);
        return { columns, rows, total: Number.isInteger(raw?.total) ? raw.total : null };
      }
      // Obsidian 1.15.x core Bases exposes no public api.query(); it registers the
      // `base:query` CLI handler on app.cli, callable through window.handleCli(argv).
      const cliHandlers = this.app.cli?.handlers;
      const cliCall = typeof window !== 'undefined' && typeof window.handleCli === 'function' ? window.handleCli : null;
      if (!cliCall || !(cliHandlers && typeof cliHandlers.has === 'function' && cliHandlers.has('base:query'))) {
        throw codedError('PLUGIN_NOT_ENABLED', 'Bases runtime is not available', 503);
      }
      let text;
      try {
        text = await cliCall(['base:query', `path=${p.path}`, `view=${p.view || ''}`, 'format=json']);
      } catch (e) {
        const msg = String(e instanceof Error ? e.message : e);
        if (/not found|no views/i.test(msg)) throw Object.assign(new Error(msg), { statusCode: 404 });
        throw Object.assign(new Error(`Bases query failed: ${msg}`), { statusCode: 500 });
      }
      let allRows;
      try {
        allRows = JSON.parse(String(text ?? '[]'));
      } catch {
        throw Object.assign(new Error('Bases query returned invalid JSON'), { statusCode: 500 });
      }
      if (!Array.isArray(allRows)) allRows = [];
      const keys = [];
      for (const row of allRows) {
        for (const k of Object.keys(row || {})) {
          if (k !== 'path' && !keys.includes(k)) keys.push(k);
        }
      }
      const offset = Math.max(0, Number.isInteger(p.offset) ? p.offset : 0);
      const limit = Number.isInteger(p.limit) && p.limit > 0 ? p.limit : allRows.length;
      const rows = allRows.slice(offset, offset + limit).map((row) => {
        const out = {};
        for (const k of keys) out[k] = row && row[k] !== undefined ? row[k] : null;
        return out;
      });
      return { columns: keys.map((key) => ({ key, label: key })), rows, total: allRows.length };
    }
    if (method === 'extension.route') {
      const route = this.routes.get(p.routeId); if (!route) throw new Error(`Extension route not registered: ${p.routeId}`);
      const req = requestShim(p.request || {}); const res = new ResponseShim();
      await runHandlers(route.handlers, req, res); return res.serialize();
    }
    if (method === 'extension.mcp') {
      const t = this.tools.get(p.toolId); if (!t) throw new Error(`Extension MCP tool not registered: ${p.toolId}`);
      return await t.callback(p.args || {});
    }
    throw new Error(`Unknown browser RPC method: ${method}`);
  }
  destinationPath(source, destination) {
    let dest = String(destination || '').replace(/\\/g, '/');
    if (dest.endsWith('/')) dest += source.split('/').pop();
    return dest.replace(/^\/+/, '');
  }
  async ensureFolders(filePath) {
    const parts = String(filePath).split('/').slice(0, -1); let cur = '';
    for (const p of parts) { cur = cur ? `${cur}/${p}` : p; if (!this.app.vault.getAbstractFileByPath(cur)) { try { await this.app.vault.createFolder(cur); } catch { /* ignore */ } } }
  }
  async copyFolderRecursive(folder, destDir) {
    if (!this.app.vault.getAbstractFileByPath(destDir)) { try { await this.app.vault.createFolder(destDir); } catch { /* ignore */ } }
    for (const child of folder.children || []) {
      const dest = `${destDir}/${child.name}`;
      if (child.children) await this.copyFolderRecursive(child, dest);
      else if (this.app.vault.copy) await this.app.vault.copy(child, dest);
      else await this.app.vault.adapter.writeBinary(dest, await this.app.vault.readBinary(child));
    }
  }
  getPublicApi(pluginManifest) {
    if (!pluginManifest?.id || !pluginManifest?.name || !pluginManifest?.version) throw new Error('PluginManifest must include id, name, and version.');
    const extensionId = pluginManifest.id; const handleId = `${extensionId}:${Math.random().toString(36).slice(2)}`;
    const ownedRoutes = new Set(); const ownedTools = new Set(); let unregistered = false;
    const assert = () => { if (unregistered) throw new Error('Routes cannot be added after API extension has been unregistered.'); };
    const addRoute = (path, authenticated) => { assert(); return this.makeRoute(pluginManifest, path, authenticated, ownedRoutes); };
    const api = {
      apiVersion: 2,
      addRoute: (p) => addRoute(p, true),
      addPublicRoute: (p) => { if (['/', '/openapi.yaml', '/obsidian-local-rest-api.crt'].includes(p)) throw new Error(`Cannot register a public route at "${p}" — reserved.`); return addRoute(p, false); },
      addMcpTool: (name, description, schema, callback, annotations) => {
        assert();
        if ([...this.tools.values()].some((t) => t.name === name)) throw new Error(`MCP tool already registered: ${name}`);
        const toolId = `${extensionId}:tool:${Math.random().toString(36).slice(2)}`;
        const entry = { toolId, extensionId, extensionName: pluginManifest.name, name, description, inputSchema: schemaRecordToJson(schema), callback, annotations: annotations || {} };
        this.tools.set(toolId, entry); ownedTools.add(toolId); this.sendToolRegistration(entry);
      },
      unregister: () => {
        if (unregistered) return; unregistered = true;
        for (const id of ownedRoutes) { this.routes.delete(id); this.channel.send('extension-route-unregister', { vaultId: window.__ignis?.vault?.id, routeId: id }); }
        for (const id of ownedTools) { this.tools.delete(id); this.channel.send('extension-mcp-unregister', { vaultId: window.__ignis?.vault?.id, toolId: id }); }
        this.channel.send('extension-unregister', { vaultId: window.__ignis?.vault?.id, extensionId });
        this.extensionHandles.delete(handleId);
      },
    };
    this.extensionHandles.set(handleId, api);
    return api;
  }
  makeRoute(manifest, path, authenticated, owned) {
    const route = {};
    for (const method of ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'all']) {
      route[method] = (...handlers) => {
        if (!handlers.length || handlers.some((h) => typeof h !== 'function')) throw new Error('Route handlers must be functions');
        const routeId = `${manifest.id}:route:${Math.random().toString(36).slice(2)}`;
        const entry = { routeId, extensionId: manifest.id, extensionName: manifest.name, path, method, authenticated, handlers };
        this.routes.set(routeId, entry); owned.add(routeId); this.sendRouteRegistration(entry); return route;
      };
    }
    return route;
  }
  onunload() {
    try { this.channel?.send('bridge-offline', { vaultId: window.__ignis?.vault?.id }); } catch { /* ignore */ }
    this.unsubRpc?.(); this.unsubState?.();
    if (this.app.plugins?.plugins?.['obsidian-local-rest-api'] === this) {
      if (this.previousRegistryValue) this.app.plugins.plugins['obsidian-local-rest-api'] = this.previousRegistryValue;
      else delete this.app.plugins.plugins['obsidian-local-rest-api'];
    }
    this.routes?.clear(); this.tools?.clear(); this.adapters?.clear();
    console.log('[obsidian-local-rest-api] Ignis browser companion unloaded');
  }
}

module.exports = IgnisLocalRestApiBridge;
