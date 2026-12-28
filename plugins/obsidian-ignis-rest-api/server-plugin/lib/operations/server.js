'use strict';

const { define } = require('../ops/catalog');
const { isPlainObject, validationError, toInt } = require('../ops/util');
const { makeError } = require('../api-error');

const SETTINGS_WHITELIST = Object.freeze([
  'proxyMode', 'tabTitle', 'contentCacheBytes', 'inputCacheBytes', 'inputCacheTtlMs',
  'writeCoalesceMs', 'maxBodyBytes', 'proxyAllowlist', 'directFetchHosts', 'trustedVaults', 'ignoreRules',
]);
const NUMBER_KEYS = Object.freeze(['contentCacheBytes', 'inputCacheBytes', 'inputCacheTtlMs', 'writeCoalesceMs', 'maxBodyBytes']);
const LIST_KEYS = Object.freeze(['proxyAllowlist', 'directFetchHosts', 'trustedVaults']);
const PROXY_MODES = Object.freeze(['any', 'allowlist', 'disabled']);
const TAB_TITLES = Object.freeze(['note-vault', 'vault', 'note']);
const MAX_BODY_BACKSTOP = 524288000;
const MAX_WRITE_COALESCE_MS = 60000;
const MAX_RULE_SETS = 64;
const MAX_PATTERNS_PER_SET = 200;
const MAX_PATTERN_LENGTH = 256;
const MAX_DOUBLE_STARS = 3;

function pickWhitelist(source) {
  const out = {};
  if (!source || typeof source !== 'object') return out;
  for (const key of SETTINGS_WHITELIST) if (source[key] !== undefined) out[key] = source[key];
  return out;
}

function patternCompiles(pattern) {
  // Conservative gitignore sanity check (Ignis validates authoritatively on apply).
  if (!pattern || pattern.length > MAX_PATTERN_LENGTH) return false;
  if (pattern.includes('\0')) return false;
  const openBrackets = (pattern.match(/\[/g) || []).length;
  const closeBrackets = (pattern.match(/\]/g) || []).length;
  if (openBrackets !== closeBrackets) return false;
  return true;
}

// Mirrors R2 settings.js validate() so invalid updates never reach Ignis (AC-O14E).
function validateSettingsUpdate(raw, { knownVaults }) {
  if (!isPlainObject(raw)) throw validationError('settings', 'must_be_object');
  const unknownKeys = Object.keys(raw).filter((k) => !SETTINGS_WHITELIST.includes(k));
  if (unknownKeys.length) throw makeError('VALIDATION_FAILED', `Unknown settings keys: ${unknownKeys.join(', ')}`, { details: { field: 'settings', reason: 'unknown_keys', unknownKeys } });
  const clean = {};
  if (raw.proxyMode !== undefined) {
    if (!PROXY_MODES.includes(raw.proxyMode)) throw makeError('VALIDATION_FAILED', `proxyMode must be one of: ${PROXY_MODES.join(', ')}`, { details: { field: 'proxyMode', reason: 'invalid_enum' } });
    clean.proxyMode = raw.proxyMode;
  }
  if (raw.tabTitle !== undefined) {
    if (!TAB_TITLES.includes(raw.tabTitle)) throw makeError('VALIDATION_FAILED', `tabTitle must be one of: ${TAB_TITLES.join(', ')}`, { details: { field: 'tabTitle', reason: 'invalid_enum' } });
    clean.tabTitle = raw.tabTitle;
  }
  for (const key of NUMBER_KEYS) {
    if (raw[key] === undefined) continue;
    const n = raw[key];
    if (!Number.isInteger(n) || n < 0) throw makeError('VALIDATION_FAILED', `${key} must be a non-negative integer.`, { details: { field: key, reason: 'must_be_non_negative_integer' } });
    if (key === 'maxBodyBytes' && (n < 1 || n > MAX_BODY_BACKSTOP)) throw makeError('VALIDATION_FAILED', `maxBodyBytes must be between 1 and ${MAX_BODY_BACKSTOP}.`, { details: { field: key, reason: 'out_of_range' } });
    if (key === 'writeCoalesceMs' && n > MAX_WRITE_COALESCE_MS) throw makeError('VALIDATION_FAILED', `writeCoalesceMs must be between 0 and ${MAX_WRITE_COALESCE_MS}.`, { details: { field: key, reason: 'out_of_range' } });
    clean[key] = n;
  }
  for (const key of LIST_KEYS) {
    if (raw[key] === undefined) continue;
    const list = raw[key];
    if (!Array.isArray(list) || list.some((v) => typeof v !== 'string' || !v.trim())) {
      throw makeError('VALIDATION_FAILED', `${key} must be an array of non-empty strings.`, { details: { field: key, reason: 'must_be_string_array' } });
    }
    clean[key] = list.map((v) => v.trim());
  }
  if (clean.trustedVaults !== undefined) {
    for (const id of clean.trustedVaults) {
      if (!knownVaults.includes(id)) throw makeError('VALIDATION_FAILED', `trustedVaults contains an unknown vault: ${id}`, { details: { field: 'trustedVaults', reason: 'unknown_vault' } });
    }
    clean.trustedVaults = [...new Set(clean.trustedVaults)];
  }
  if (raw.ignoreRules !== undefined) {
    if (!Array.isArray(raw.ignoreRules)) throw makeError('VALIDATION_FAILED', 'ignoreRules must be an array of rule sets.', { details: { field: 'ignoreRules', reason: 'must_be_array' } });
    if (raw.ignoreRules.length > MAX_RULE_SETS) throw makeError('VALIDATION_FAILED', `ignoreRules holds more than ${MAX_RULE_SETS} rule sets.`, { details: { field: 'ignoreRules', reason: 'too_many_rule_sets' } });
    clean.ignoreRules = raw.ignoreRules.map((rule, i) => {
      if (!isPlainObject(rule)) throw makeError('VALIDATION_FAILED', 'Each ignoreRules entry must be an object.', { details: { field: `ignoreRules[${i}]`, reason: 'must_be_object' } });
      const patterns = rule.patterns;
      if (!Array.isArray(patterns) || patterns.length < 1 || patterns.some((p) => typeof p !== 'string' || !p.trim())) {
        throw makeError('VALIDATION_FAILED', 'Each ignoreRules entry needs a non-empty patterns array.', { details: { field: `ignoreRules[${i}].patterns`, reason: 'must_be_string_array' } });
      }
      if (patterns.length > MAX_PATTERNS_PER_SET) throw makeError('VALIDATION_FAILED', `A rule set holds more than ${MAX_PATTERNS_PER_SET} patterns.`, { details: { field: `ignoreRules[${i}].patterns`, reason: 'too_many_patterns' } });
      const trimmed = patterns.map((p) => p.trim());
      for (const pattern of trimmed) {
        if (pattern.length > MAX_PATTERN_LENGTH) throw makeError('VALIDATION_FAILED', `A pattern is longer than ${MAX_PATTERN_LENGTH} characters.`, { details: { field: `ignoreRules[${i}].patterns`, reason: 'pattern_too_long' } });
        if (pattern.split('**').length - 1 > MAX_DOUBLE_STARS) throw makeError('VALIDATION_FAILED', `A pattern uses ** more than ${MAX_DOUBLE_STARS} times.`, { details: { field: `ignoreRules[${i}].patterns`, reason: 'too_many_double_stars' } });
        if (!patternCompiles(pattern)) throw makeError('VALIDATION_FAILED', 'A pattern is not a valid gitignore pattern.', { details: { field: `ignoreRules[${i}].patterns`, reason: 'invalid_pattern' } });
      }
      return { name: rule.name === undefined ? '' : String(rule.name), patterns: trimmed };
    });
  }
  return clean;
}

function registerServerOps() {
  define({
    op: 'server.settings.get', cells: ['O14-R'], rest: { method: 'GET', path: '/server/settings' }, mcp: 'server_settings_get',
    mcpDescription: 'Read whitelisted Ignis server settings (secrets and env-only keys excluded).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' } }, required: [], additionalProperties: false },
    mutating: false, idempotent: true, admin: true, requiresVault: false, pathScopes: [],
    handler: async (c) => {
      const raw = await c.plugin.admin.settingsGet(c.req);
      return { settings: pickWhitelist(raw) };
    },
  });

  define({
    op: 'server.plugins.list', cells: ['O14-R'], rest: { method: 'GET', path: '/server/plugins' }, mcp: 'server_plugins_list',
    mcpDescription: 'List Ignis server plugins with their enabled vaults.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, limit: { type: 'integer' }, offset: { type: 'integer' } }, required: [], additionalProperties: false },
    mutating: false, idempotent: true, admin: true, requiresVault: false, pathScopes: [],
    handler: async (c) => {
      const limit = toInt(c.params.limit, 'limit', { min: 1, max: 500, def: 100 });
      const offset = toInt(c.params.offset, 'offset', { min: 0, def: 0 });
      const raw = await c.plugin.admin.pluginsList(c.req);
      const items = raw.map((p) => ({
        id: p.id,
        name: p.name !== undefined ? p.name : p.id,
        description: p.description !== undefined ? p.description : '',
        hasBundledPlugin: p.hasBundledPlugin === true || !!p.bundledPluginId,
        bundledPluginId: p.bundledPluginId !== undefined ? p.bundledPluginId : null,
        enabledVaults: Array.isArray(p.enabledVaults) ? p.enabledVaults : (Array.isArray(p.enabledForVaults) ? p.enabledForVaults : []),
        loaded: p.loaded === true || p.isLoaded === true,
      })).sort((a, b) => String(a.id).localeCompare(String(b.id)));
      const page = items.slice(offset, offset + limit);
      return { items: page, total: items.length, limit, offset, hasMore: offset + limit < items.length };
    },
  });

  define({
    op: 'server.settings.update', cells: ['O14-W', 'O14-E'], rest: { method: 'PATCH', path: '/server/settings' }, mcp: 'server_settings_update',
    mcpDescription: 'Update whitelisted Ignis server settings (validated locally before forwarding).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, settings: { type: 'object' } }, required: ['settings'], additionalProperties: false },
    mutating: true, idempotent: true, admin: true, requiresVault: false, pathScopes: [],
    handler: async (c) => {
      const knownVaults = c.plugin.ctx.getEnabledVaults();
      const clean = validateSettingsUpdate(c.params.settings, { knownVaults });
      const res = await c.plugin.admin.settingsPost(clean, c.req);
      return { ok: true, settings: pickWhitelist(res) };
    },
  });

  async function setServerPlugin(c, enabled) {
    const id = c.params.id;
    if (typeof id !== 'string' || !id) throw validationError('id', 'required');
    const vault = c.vaultId;
    if (!vault) throw validationError('vault', 'required');
    const list = await c.plugin.admin.pluginsList(c.req);
    if (!list.some((p) => p && p.id === id)) throw makeError('PLUGIN_NOT_FOUND', `Server plugin not found: ${id}`);
    // The target vault is not required to be enabled for this plugin yet; it must exist in Ignis.
    await c.plugin.admin.vaultInfo(vault, c.req);
    if (enabled) await c.plugin.admin.pluginEnable(id, vault, c.req);
    else await c.plugin.admin.pluginDisable(id, vault, c.req);
    return { ok: true, id, vault, enabled: !!enabled };
  }

  define({
    op: 'server.plugins.enable', cells: ['O14-W'], rest: { method: 'POST', path: '/server/plugins/{id}/enable' }, mcp: 'server_plugin_enable',
    mcpDescription: 'Enable an Ignis server plugin for the target vault (explicit vault, or the resolved vault when omitted).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, id: { type: 'string' } }, required: ['id'], additionalProperties: false },
    mutating: true, idempotent: true, admin: true, explicitVault: true, pathScopes: [],
    handler: (c) => setServerPlugin(c, true),
  });

  define({
    op: 'server.plugins.disable', cells: ['O14-W'], rest: { method: 'POST', path: '/server/plugins/{id}/disable' }, mcp: 'server_plugin_disable',
    mcpDescription: 'Disable an Ignis server plugin for the target vault (explicit vault, or the resolved vault when omitted).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, id: { type: 'string' } }, required: ['id'], additionalProperties: false },
    mutating: true, idempotent: true, admin: true, explicitVault: true, pathScopes: [],
    handler: (c) => setServerPlugin(c, false),
  });
}

module.exports = { registerServerOps, validateSettingsUpdate, SETTINGS_WHITELIST, pickWhitelist, patternCompiles };
