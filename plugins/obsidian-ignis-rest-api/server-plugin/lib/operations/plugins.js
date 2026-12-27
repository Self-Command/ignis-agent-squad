'use strict';

const fs = require('fs');
const path = require('path');
const { define } = require('../ops/catalog');
const {
  isPlainObject, validationError, toInt, toBool, toStr, atomicWrite, bridgeCall,
} = require('../ops/util');
const { makeError, isApiError } = require('../api-error');
const { resolveVaultPath } = require('../vault');
const configGuard = require('../config-guard');
const H = require('./helpers');
const { CONFIG_WHITELIST, PLUGIN_DATA_RE } = require('../policy/paths');
const { buildCapabilities } = require('../capabilities');

const PLUGIN_ID_RX = /^[a-z0-9][a-z0-9-_]*$/;

function validatePluginId(id) {
  if (typeof id !== 'string' || !PLUGIN_ID_RX.test(id)) {
    throw makeError('INVALID_NAME', `Invalid plugin id: ${id}`, { details: { kind: 'plugin_id' } });
  }
  return id;
}

function pluginDirAbs(c, id) {
  return resolveVaultPath(H.vaultRootOf(c), `.obsidian/plugins/${id}`);
}

function pluginExistsOnDisk(c, id) {
  try {
    return fs.statSync(path.join(pluginDirAbs(c, id), 'manifest.json')).isFile();
  } catch {
    return false;
  }
}

function isCorePlugin(c, id) {
  const abs = resolveVaultPath(H.vaultRootOf(c), '.obsidian/core-plugins.json');
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch {
    return false;
  }
  if (Array.isArray(parsed)) return parsed.includes(id);
  if (isPlainObject(parsed)) return Object.prototype.hasOwnProperty.call(parsed, id);
  return false;
}

function shallowMerge(base, patch) {
  const out = { ...(isPlainObject(base) ? base : {}) };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete out[k];
    else out[k] = v;
  }
  return out;
}

function readJsonFileOrNull(abs) {
  let text;
  try {
    text = fs.readFileSync(abs, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return { exists: false, valid: true, value: null, bytes: null };
    throw e;
  }
  try {
    return { exists: true, valid: true, value: JSON.parse(text), bytes: Buffer.from(text, 'utf8') };
  } catch {
    return { exists: true, valid: false, value: null, bytes: Buffer.from(text, 'utf8') };
  }
}

function registerPluginOps() {
  define({
    op: 'plugin.list', cells: ['O11-R', 'O13-R'], rest: { method: 'GET', path: '/plugins' }, mcp: 'plugin_list',
    mcpDescription: 'List installed Obsidian core and community plugins with enabled/hasApi state (bridge required).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, limit: { type: 'integer' }, offset: { type: 'integer' } }, required: [], additionalProperties: false },
    mutating: false, idempotent: true,
    handler: async (c) => {
      const limit = toInt(c.params.limit, 'limit', { min: 1, max: 500, def: 200 });
      const offset = toInt(c.params.offset, 'offset', { min: 0, def: 0 });
      const list = await H.bridge(c, 'plugins.list', {}, c.config.bridgeTimeoutMs);
      const items = (Array.isArray(list) ? list : []).map((p) => ({
        id: p.id,
        name: p.name || p.id,
        version: p.version || '',
        ...(p.author !== undefined ? { author: p.author } : {}),
        enabled: p.enabled === true,
        hasApi: p.hasApi === true,
        isCore: p.isCore === true,
        ...(p.isDesktopOnly !== undefined ? { isDesktopOnly: p.isDesktopOnly === true } : {}),
      })).sort((a, b) => String(a.id).localeCompare(String(b.id)));
      const page = items.slice(offset, offset + limit);
      return { items: page, total: items.length, limit, offset, hasMore: offset + limit < items.length };
    },
  });

  async function setPluginEnabled(c, enabled) {
    const id = validatePluginId(c.params.id);
    if (isCorePlugin(c, id)) {
      throw makeError('VALIDATION_FAILED', 'Core plugins are configured via core-plugins.json.', { details: { reason: 'core_plugin_use_config' } });
    }
    const rpc = c.plugin.rpc;
    if (rpc && rpc.isOnline(c.vaultId)) {
      try {
        const res = await H.bridge(c, enabled ? 'plugins.enable' : 'plugins.disable', { id }, c.config.bridgeTimeoutMs);
        return { ok: true, id, enabled: !!enabled, needsReload: false, already: !!(res && res.already) };
      } catch (e) {
        if (isApiError(e) && e.errorCode === 40400) throw makeError('PLUGIN_NOT_FOUND', `Plugin not found: ${id}`);
        if (isApiError(e) && e.errorCode === 40403) throw e;
        if (isApiError(e) && /not found/i.test(e.message || '')) throw makeError('PLUGIN_NOT_FOUND', `Plugin not found: ${id}`);
        throw e;
      }
    }
    if (!pluginExistsOnDisk(c, id)) throw makeError('PLUGIN_NOT_FOUND', `Plugin not installed: ${id}`);
    const root = H.vaultRootOf(c);
    const rel = '.obsidian/community-plugins.json';
    const abs = resolveVaultPath(root, rel);
    const current = readJsonFileOrNull(abs);
    if (current.exists && !current.valid) throw makeError('INVALID_JSON', 'community-plugins.json is not valid JSON.');
    let list = Array.isArray(current.value) ? current.value.slice() : [];
    const already = enabled ? list.includes(id) : !list.includes(id);
    let backup = null;
    if (!already) {
      if (enabled) list.push(id);
      else list = list.filter((x) => x !== id);
      const bytes = Buffer.from(`${JSON.stringify(list, null, 2)}\n`, 'utf8');
      const res = configGuard.writeGuarded(c.plugin, abs, rel, bytes);
      backup = res.backup;
    }
    return { ok: true, id, enabled: !!enabled, needsReload: true, already, ...(backup ? { backup } : {}) };
  }

  define({
    op: 'plugin.enable', cells: ['O11-W'], rest: { method: 'POST', path: '/plugins/{id}/enable' }, mcp: 'plugin_enable',
    mcpDescription: 'Enable an Obsidian community plugin (live via bridge, or community-plugins.json offline with needsReload).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, id: { type: 'string' } }, required: ['id'], additionalProperties: false },
    mutating: true, idempotent: true, pathScopes: [],
    handler: (c) => setPluginEnabled(c, true),
  });

  define({
    op: 'plugin.disable', cells: ['O11-W'], rest: { method: 'POST', path: '/plugins/{id}/disable' }, mcp: 'plugin_disable',
    mcpDescription: 'Disable an Obsidian community plugin (live via bridge, or community-plugins.json offline with needsReload).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, id: { type: 'string' } }, required: ['id'], additionalProperties: false },
    mutating: true, idempotent: true, pathScopes: [],
    handler: (c) => setPluginEnabled(c, false),
  });

  define({
    op: 'plugin.settings.get', cells: ['O11-W'], rest: { method: 'GET', path: '/plugins/{id}/settings' }, mcp: 'plugin_settings_get',
    mcpDescription: 'Read .obsidian/plugins/<id>/data.json.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, id: { type: 'string' } }, required: ['id'], additionalProperties: false },
    mutating: false, idempotent: true, pathScopes: [],
    handler: async (c) => {
      const id = validatePluginId(c.params.id);
      if (!pluginExistsOnDisk(c, id)) throw makeError('PLUGIN_NOT_FOUND', `Plugin not installed: ${id}`);
      const abs = path.join(pluginDirAbs(c, id), 'data.json');
      let st;
      try { st = fs.statSync(abs); } catch { st = null; }
      if (!st) return { id, exists: false, valid: true, settings: null };
      if (st.size > 1024 * 1024) throw makeError('PAYLOAD_TOO_LARGE', 'Plugin settings exceed 1 MiB.', { details: { limitBytes: 1024 * 1024 } });
      const info = readJsonFileOrNull(abs);
      if (!info.valid || !isPlainObject(info.value)) return { id, exists: true, valid: false, settings: null };
      return { id, exists: true, valid: true, settings: info.value };
    },
  });

  define({
    op: 'plugin.settings.set', cells: ['O11-W'], rest: { method: 'PUT', path: '/plugins/{id}/settings' }, mcp: 'plugin_settings_set',
    mcpDescription: 'Write plugin data.json (shallow merge by default; backs up prior bytes; needsReload).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, id: { type: 'string' }, settings: { type: 'object' }, merge: { type: 'boolean' } }, required: ['id', 'settings'], additionalProperties: false },
    mutating: true, idempotent: true, pathScopes: [],
    handler: async (c) => {
      const id = validatePluginId(c.params.id);
      if (!pluginExistsOnDisk(c, id)) throw makeError('PLUGIN_NOT_FOUND', `Plugin not installed: ${id}`);
      if (!isPlainObject(c.params.settings)) throw validationError('settings', 'must_be_object');
      const merge = toBool(c.params.merge, 'merge', true);
      const bodyBytes = Buffer.byteLength(JSON.stringify(c.params.settings), 'utf8');
      if (bodyBytes > 1024 * 1024) throw makeError('PAYLOAD_TOO_LARGE', 'Body exceeds 1 MiB.', { details: { limitBytes: 1024 * 1024 } });
      const abs = path.join(pluginDirAbs(c, id), 'data.json');
      const rel = `.obsidian/plugins/${id}/data.json`;
      const existing = readJsonFileOrNull(abs);
      if (existing.exists && !existing.valid) throw makeError('INVALID_JSON', 'Existing data.json is not valid JSON.');
      if (existing.exists && !isPlainObject(existing.value)) throw makeError('INVALID_JSON', 'Existing data.json is not a JSON object.');
      const finalSettings = merge ? shallowMerge(existing.value || {}, c.params.settings) : { ...c.params.settings };
      const bytes = Buffer.from(`${JSON.stringify(finalSettings, null, 2)}\n`, 'utf8');
      if (bytes.length > 1024 * 1024) throw makeError('PAYLOAD_TOO_LARGE', 'Resulting data.json exceeds 1 MiB.', { details: { limitBytes: 1024 * 1024 } });
      const { backup } = configGuard.writeGuarded(c.plugin, abs, rel, bytes);
      return { ok: true, id, path: rel, backup: backup || null, settings: finalSettings, needsReload: true };
    },
  });

  function configRel(file) {
    if (typeof file !== 'string' || !CONFIG_WHITELIST.includes(file)) {
      throw makeError('PATH_FORBIDDEN', 'Config file is not in the .obsidian whitelist.', { details: { reason: 'obsidian_not_whitelisted' } });
    }
    return `.obsidian/${file}`;
  }

  define({
    op: 'plugin.config.get', cells: ['O11-W'], rest: { method: 'GET', path: '/plugins/config' }, mcp: 'plugin_config_get',
    mcpDescription: 'Read a whitelisted .obsidian config file (community-plugins, core-plugins, appearance, types).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, file: { type: 'string' } }, required: ['file'], additionalProperties: false },
    mutating: false, idempotent: true, pathScopes: [],
    handler: async (c) => {
      const file = c.params.file;
      const rel = configRel(file);
      const abs = resolveVaultPath(H.vaultRootOf(c), rel);
      let st;
      try { st = fs.statSync(abs); } catch { st = null; }
      if (!st) return { file, exists: false, valid: true, config: null };
      if (st.size > 1024 * 1024) throw makeError('PAYLOAD_TOO_LARGE', 'Config file exceeds 1 MiB.', { details: { limitBytes: 1024 * 1024 } });
      const info = readJsonFileOrNull(abs);
      return { file, exists: true, valid: info.valid, config: info.valid ? info.value : null };
    },
  });

  define({
    op: 'plugin.config.set', cells: ['O11-W'], rest: { method: 'PUT', path: '/plugins/config' }, mcp: 'plugin_config_set',
    mcpDescription: 'Write a whitelisted .obsidian config file (backup + atomic write + needsReload).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, file: { type: 'string' }, config: {}, merge: { type: 'boolean' } }, required: ['file', 'config'], additionalProperties: false },
    mutating: true, idempotent: true, pathScopes: [],
    handler: async (c) => {
      const file = c.params.file;
      const rel = configRel(file);
      if (c.params.config === undefined) throw validationError('config', 'required');
      const merge = toBool(c.params.merge, 'merge', false);
      if (Buffer.byteLength(JSON.stringify(c.params.config), 'utf8') > 1024 * 1024) throw makeError('PAYLOAD_TOO_LARGE', 'Body exceeds 1 MiB.', { details: { limitBytes: 1024 * 1024 } });
      const root = H.vaultRootOf(c);
      const abs = resolveVaultPath(root, rel);
      const existing = readJsonFileOrNull(abs);
      if (existing.exists && !existing.valid) throw makeError('INVALID_JSON', 'Existing config is not valid JSON.');
      let finalConfig = c.params.config;
      if (merge && isPlainObject(existing.value) && isPlainObject(c.params.config)) finalConfig = shallowMerge(existing.value, c.params.config);
      const bytes = Buffer.from(`${JSON.stringify(finalConfig, null, 2)}\n`, 'utf8');
      const { backup } = configGuard.writeGuarded(c.plugin, abs, rel, bytes);
      return { ok: true, file, backup: backup || null, config: finalConfig, needsReload: true };
    },
  });

  function backupTarget(target) {
    if (typeof target !== 'string' || !target) throw validationError('target', 'required');
    if (CONFIG_WHITELIST.includes(target)) return { kind: 'config', segments: ['config', target], manifestExists: true };
    if (/\.json$/i.test(target)) {
      throw makeError('PATH_FORBIDDEN', 'Config file is not in the .obsidian whitelist.', { details: { reason: 'obsidian_not_whitelisted' } });
    }
    if (!PLUGIN_ID_RX.test(target)) throw validationError('target', 'must_be_plugin_id_or_config_file');
    return { kind: 'plugin', segments: ['plugins', target], manifestExists: null };
  }

  define({
    op: 'plugin.backup.list', cells: ['O11-E'], rest: { method: 'GET', path: '/plugins/backups' }, mcp: 'plugin_backup_list',
    mcpDescription: 'List config/plugin-settings backups for a target (plugin id or config file).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, target: { type: 'string' }, limit: { type: 'integer' }, offset: { type: 'integer' } }, required: ['target'], additionalProperties: false },
    mutating: false, idempotent: true, pathScopes: [],
    handler: async (c) => {
      const bucket = backupTarget(c.params.target);
      if (bucket.kind === 'plugin' && !pluginExistsOnDisk(c, c.params.target)) {
        throw makeError('PLUGIN_NOT_FOUND', `Unknown backup target: ${c.params.target}`, { details: { reason: 'unknown_target' } });
      }
      const limit = toInt(c.params.limit, 'limit', { min: 1, max: 200, def: 50 });
      const offset = toInt(c.params.offset, 'offset', { min: 0, def: 0 });
      const items = configGuard.listBackups(c.plugin, bucket.segments);
      if (items === null) throw makeError('PLUGIN_NOT_FOUND', `No backups for target: ${c.params.target}`, { details: { reason: 'unknown_target' } });
      const page = items.slice(offset, offset + limit);
      return { target: c.params.target, items: page, total: items.length, limit, offset, hasMore: offset + limit < items.length };
    },
  });

  define({
    op: 'plugin.backup.restore', cells: ['O11-E'], rest: { method: 'POST', path: '/plugins/backups/restore' }, mcp: 'plugin_backup_restore',
    mcpDescription: 'Restore a config/plugin-settings backup byte-for-byte (snapshots current file first).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, target: { type: 'string' }, backupId: { type: 'string' } }, required: ['target', 'backupId'], additionalProperties: false },
    mutating: true, idempotent: false, pathScopes: [],
    handler: async (c) => {
      const target = c.params.target;
      const bucket = backupTarget(target);
      let currentRel;
      if (bucket.kind === 'plugin') {
        if (!pluginExistsOnDisk(c, target)) throw makeError('PLUGIN_NOT_FOUND', `Unknown backup target: ${target}`, { details: { reason: 'unknown_target' } });
        currentRel = `.obsidian/plugins/${target}/data.json`;
      } else {
        currentRel = `.obsidian/${target}`;
      }
      const root = H.vaultRootOf(c);
      const currentAbs = resolveVaultPath(root, currentRel);
      const backupBytes = configGuard.readBackup(c.plugin, bucket.segments, c.params.backupId);
      try { JSON.parse(backupBytes.toString('utf8')); } catch { throw makeError('INVALID_JSON', 'Backup content is not valid JSON; current file left untouched.'); }
      let snapshot = null;
      let currentBytes = null;
      try { currentBytes = fs.readFileSync(currentAbs); } catch (e) { if (e.code !== 'ENOENT') throw makeError('BACKUP_FAILED', e.message); }
      if (currentBytes) snapshot = configGuard.createBackup(c.plugin, bucket.segments, currentBytes);
      await atomicWrite(currentAbs, backupBytes);
      return { ok: true, target, restoredFrom: c.params.backupId, snapshot, needsReload: true };
    },
  });
}

function registerExtensionOps() {
  define({
    op: 'extension.list', cells: ['O13-R', 'O13-Q'], rest: { method: 'GET', path: '/extensions' }, mcp: 'extension_list',
    mcpDescription: 'List extension routes and MCP tools registered by Obsidian plugins for this vault.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' } }, required: [], additionalProperties: false },
    mutating: false, idempotent: true,
    handler: async (c) => {
      const summary = c.plugin.extensions ? c.plugin.extensions.summary().filter((e) => e.vaultId === c.vaultId) : [];
      return { extensions: summary };
    },
  });

  define({
    op: 'capability.list', cells: ['O13-E', 'O13-Q'], rest: { method: 'GET', path: '/capabilities' }, mcp: 'capabilities_list',
    mcpDescription: 'Self-describe the plugin API: policy, core ops, adapters, and extensions.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' } }, required: [], additionalProperties: false },
    mutating: false, idempotent: true,
    handler: async (c) => buildCapabilities(c.plugin, c.vaultId),
  });

  // Dynamic ops are registered for catalog completeness but excluded from coreOps and fixed tool lists.
  define({
    op: 'extension.route', cells: ['O13-X'], rest: { method: 'DYNAMIC', path: '{BASE}{registeredPath}' }, mcp: null,
    mutating: true, mcpDestructiveHint: true, idempotent: false, dynamic: true, requiresVault: false,
    handler: async () => { throw makeError('NOT_FOUND', 'Extension route dispatch is transport-handled.'); },
  });
  define({
    op: 'extension.tool', cells: ['O13-X'], rest: null, mcp: null,
    mutating: true, mcpDestructiveHint: true, idempotent: false, dynamic: true, requiresVault: false,
    handler: async () => { throw makeError('NOT_FOUND', 'Extension tool dispatch is transport-handled.'); },
  });
}

function registerPluginAndExtensionOps() {
  registerPluginOps();
  registerExtensionOps();
}

module.exports = { registerPluginAndExtensionOps, validatePluginId, shallowMerge, PLUGIN_ID_RX, PLUGIN_DATA_RE };
