'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { define } = require('../ops/catalog');
const {
  isPlainObject, validationError, toInt, toBool, toStr, toStrArray, paginated, raw, isRaw,
  pageOf, atomicWrite, mapBridgeError, bridgeCall, bridgeTry,
} = require('../ops/util');
const { makeError, isApiError, isVaultNameValid } = require('../api-error');
const { normalizeRelativePath, resolveVaultPath, walkFiles, appendFile, statPath } = require('../vault');
const { normalizeDestination, deleteFile: upstreamDeleteFile, moveFile: upstreamMoveFile, copyFile: upstreamCopyFile } = require('../vault');
const { strictUtf8, asBuffer, asText } = require('../service');
const { versionOf, parseFrontmatter, patchV2, legacyPatch, TargetNotFoundError, ContentPreexistsError, FrontmatterKeyCollisionError, PreconditionFailedError, PatchError } = require('../markdown-compat');
const { isObsidianWhitelisted } = require('../policy/paths');
const configGuard = require('../config-guard');
const trashLib = require('../trash');
const linkLib = require('../links');
const { parseBasesYaml } = require('../bases');
const { validateCanvas } = require('../canvas');
const H = require('./helpers');

const EXCLUDED_LIST_ENTRIES = new Set(['.obsidian', '.trash', '.git', 'node_modules']);

function stripTrailingSlash(p) {
  return String(p).replace(/\/+$/, '');
}

async function readTextStrict(abs, rel) {
  const buffer = await fs.promises.readFile(abs);
  try {
    return strictUtf8(buffer, rel);
  } catch {
    throw makeError('METHOD_VALID_ONLY_FOR_FILES', `Refusing to read ${rel} as text because its bytes are not valid UTF-8.`);
  }
}

function mapPatchError(e) {
  if (e instanceof TargetNotFoundError || (e && e.statusCode === 404)) {
    return makeError('TARGET_NOT_FOUND', e.message);
  }
  if (e instanceof ContentPreexistsError) {
    return makeError('CONFLICT', e.message, { details: { reason: 'content_preexists' } });
  }
  if (e instanceof FrontmatterKeyCollisionError) {
    return makeError('CONFLICT', e.message, { details: { reason: 'frontmatter_key_collision' } });
  }
  if (e instanceof PreconditionFailedError || (e && e.statusCode === 412)) {
    return makeError('STALE_VERSION', e.message);
  }
  if (e instanceof PatchError) {
    if (e.statusCode === 409) return makeError('CONFLICT', e.message, { details: { reason: 'conflict' } });
    if (e.statusCode === 404) return makeError('TARGET_NOT_FOUND', e.message);
    return e;
  }
  if (isApiError(e)) return e;
  return makeError('PATCH_FAILED', (e && e.message) || 'Patch failed.');
}

async function runPatch(c, filePath, instruction, version = 2) {
  if (isObsidianWhitelisted(filePath)) {
    throw makeError('VALIDATION_FAILED', 'Markdown patch is not supported for .obsidian JSON config; use note.write or plugin.*/property.types.*.', { details: { reason: 'patch_not_supported_for_obsidian_config' } });
  }
  const abs = H.absPath(c, filePath);
  const st = await H.statOrNull(abs);
  if (!st) throw makeError('NOT_FOUND', `File not found: ${filePath}`);
  if (st.isDirectory()) throw makeError('METHOD_VALID_ONLY_FOR_FILES');
  const current = await readTextStrict(abs, filePath);
  if (instruction.ifMatch !== undefined && instruction.ifMatch !== null && instruction.ifMatch !== '') {
    const actual = versionOf(current);
    if (String(instruction.ifMatch) !== actual) {
      throw makeError('STALE_VERSION', undefined, { details: { expected: String(instruction.ifMatch), actual } });
    }
  }
  let result;
  try {
    result = version === 1 ? legacyPatch(current, instruction) : patchV2(current, instruction);
  } catch (e) {
    throw mapPatchError(e);
  }
  await atomicWrite(abs, result.document);
  return result;
}

function validateInstructionBasics(ins) {
  const types = ['heading', 'block', 'frontmatter'];
  if (ins.targetType === undefined || ins.targetType === null || ins.targetType === '') throw makeError('MISSING_TARGET_TYPE');
  if (!types.includes(ins.targetType)) throw makeError('INVALID_TARGET_TYPE');
  if (ins.target === undefined || ins.target === null) throw makeError('MISSING_TARGET');
  const ops = ['replace', 'prepend', 'append', 'delete'];
  if (ins.operation === undefined || ins.operation === null || ins.operation === '') throw makeError('MISSING_OPERATION');
  if (!ops.includes(ins.operation)) throw makeError('INVALID_OPERATION');
  const scopes = ['content', 'marker', 'markerAndContent', 'parent'];
  if (ins.scope !== undefined && !scopes.includes(ins.scope)) throw makeError('INVALID_TARGET_SCOPE');
}

function bodyValueFor(c) {
  if (c.params.__bodyJson !== undefined) return c.params.__bodyJson;
  if (c.params.content !== undefined) return c.params.content;
  if (c.params.__bodyText !== undefined) return c.params.__bodyText;
  if (c.params.body !== undefined) return asText(c.params.body);
  return '';
}

async function targetedWrite(c, filePath, resolved, operation) {
  const instruction = {
    targetType: resolved.targetType,
    target: resolved.target,
    operation,
    scope: c.params.__scope || 'content',
    ...(operation === 'replace' ? { createTargetIfMissing: true } : {}),
  };
  if (resolved.targetType === 'frontmatter') instruction.value = bodyValueFor(c);
  else instruction.content = c.params.__bodyText !== undefined ? c.params.__bodyText : bodyValueFor(c);
  const version = c.params.__version === 1 ? 1 : 2;
  const result = await runPatch(c, filePath, instruction, version);
  return { __markdown: result.document, warnings: result.warnings || [] };
}

async function headerTargetedWrite(c, filePath, h, operation) {
  const version = c.params.__version === 1 ? 1 : 2;
  if (version !== 1) throw makeError('HEADER_TARGETING_REQUIRES_V1', 'Header-based targeting requires Markdown-Patch-Version: 1.');
  const ins = {
    targetType: h.targetType,
    target: h.target,
    operation,
    targetScope: c.params.__scope || 'content',
    targetDelimiter: c.params.__targetDelimiter || '::',
    trimTargetWhitespace: false,
    createTargetIfMissing: c.params.__createTargetIfMissing === true,
    rejectIfContentPreexists: c.params.__rejectIfContentPreexists === true,
  };
  if (h.targetType === 'frontmatter' && c.params.__bodyJson !== undefined) ins.value = c.params.__bodyJson;
  else ins.content = c.params.__bodyText !== undefined ? c.params.__bodyText : bodyValueFor(c);
  const result = await runPatch(c, filePath, ins, 1);
  return { __markdown: result.document, warnings: result.warnings || [] };
}

function pickInstruction(params) {
  const out = {};
  for (const key of ['targetType', 'target', 'operation', 'scope', 'within', 'content', 'value', 'destination', 'ifMatch', 'createTargetIfMissing', 'rejectIfContentPreexists', 'targetScope', 'targetDelimiter', 'trimTargetWhitespace']) {
    if (params[key] !== undefined) out[key] = params[key];
  }
  return out;
}

function vaultStatsSync(root) {
  const stats = { files: 0, markdownFiles: 0, attachments: 0, folders: 0, totalBytes: 0 };
  const walk = (abs) => {
    let entries;
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (['.obsidian', '.trash', '.git', 'node_modules'].includes(entry.name)) continue;
        stats.folders++;
        walk(path.join(abs, entry.name));
      } else if (entry.isFile()) {
        stats.files++;
        if (/\.md$/i.test(entry.name)) stats.markdownFiles++;
        else stats.attachments++;
        try { stats.totalBytes += fs.statSync(path.join(abs, entry.name)).size; } catch { /* ignore */ }
      }
    }
  };
  walk(root);
  return stats;
}

// Ignis' /api/vault/rename and /api/vault/remove only touch the vault directory; they do not
// update this plugin's enabledVaults list. Ignis' disable route also rejects ids whose directory
// is already gone, so the old id has to be disabled before the rename/remove and (for rename)
// the new id enabled after it. Disabling the last enabled vault unloads the plugin mid-request
// (Ignis calls shutdown(), which nulls ctx/admin): keep the old ctx reachable through the
// captured admin client until the follow-up enable re-registers, and restore the unloaded
// shape when no enable follows.
async function detachVaultFromPlugin(plugin, admin, vaultId, req) {
  const savedCtx = plugin.ctx;
  await admin.pluginDisable(plugin.id, vaultId, req);
  const unloaded = !plugin.ctx;
  if (unloaded && savedCtx) plugin.ctx = savedCtx;
  return { savedCtx, unloaded };
}

function settleDetachedCtx(plugin, savedCtx, unloaded) {
  if (unloaded && plugin.ctx === savedCtx) plugin.ctx = null;
}

function registerVaultOps() {
  define({
    op: 'vault.list', cells: ['O1-R'], rest: { method: 'GET', path: '/vaults' }, mcp: 'vaults_list',
    mcpDescription: 'List enabled Ignis vaults and the configured default vault.',
    mcpSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    mutating: false, idempotent: true, requiresVault: false,
    handler: async (c) => ({ vaults: c.plugin.ctx.getEnabledVaults(), defaultVault: c.config.defaultVault || null }),
  });

  define({
    op: 'vault.info', cells: ['O1-R'], rest: { method: 'GET', path: '/vaults/{vault}' }, mcp: 'vault_info',
    mcpDescription: 'Read vault details, statistics, and capability summary.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' } }, required: [], additionalProperties: false },
    mutating: false, idempotent: true, admin: true,
    handler: async (c) => {
      const vaultId = c.vaultId;
      const info = await c.plugin.admin.vaultInfo(vaultId, c.req);
      const root = H.vaultRootOf(c);
      const stats = vaultStatsSync(root);
      const { describeAdapters } = require('../adapters/registry');
      const adapters = await describeAdapters(c.plugin, vaultId, { timeoutMs: 800 });
      const available = adapters.filter((a) => a.available).map((a) => a.id);
      const extensions = c.plugin.extensions ? c.plugin.extensions.summary().filter((e) => e.vaultId === vaultId) : [];
      return {
        id: vaultId,
        name: info.name || vaultId,
        enabled: true,
        platform: info.platform || process.platform,
        obsidianVersion: info.obsidianVersion ?? info.version ?? null,
        trustPlugins: info.trustPlugins === true,
        stats,
        capabilities: { adaptersAvailable: available, extensionCount: extensions.length },
      };
    },
  });

  define({
    op: 'vault.create', cells: ['O1-W'], rest: { method: 'POST', path: '/vaults' }, mcp: 'vault_create',
    mcpDescription: 'Create a new Ignis vault.', mcpSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'], additionalProperties: false },
    mutating: true, idempotent: false, admin: true, requiresVault: false,
    handler: async (c) => {
      const name = toStr(c.params.name, 'name', { required: true, allowEmpty: false });
      if (!isVaultNameValid(name)) throw makeError('INVALID_NAME', 'Vault name is not valid.', { details: { kind: 'vault_name' } });
      if (c.plugin.ctx.getEnabledVaults().includes(name)) throw makeError('VAULT_ALREADY_EXISTS');
      const res = await c.plugin.admin.vaultCreate(name, c.req);
      const id = res.id || name;
      // AC-O1W requires the new vault to appear in GET /vaults; vault.list reports ctx.getEnabledVaults() (§1.3),
      // so this plugin must be enabled for the new vault. If enabling fails, POST /server/plugins/<id>/enable?vault=<name> retries idempotently.
      await c.plugin.admin.pluginEnable(c.plugin.id, id, c.req);
      return { ok: true, id, name, path: res.path || null };
    },
  });

  define({
    op: 'vault.rename', cells: ['O1-M'], rest: { method: 'POST', path: '/vaults/{vault}/rename' }, mcp: 'vault_rename',
    mcpDescription: 'Rename a vault.', mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, name: { type: 'string' } }, required: ['name'], additionalProperties: false },
    mutating: true, idempotent: true, admin: true,
    handler: async (c) => {
      const name = toStr(c.params.name, 'name', { required: true, allowEmpty: false });
      if (!isVaultNameValid(name)) throw makeError('INVALID_NAME', 'Vault name is not valid.', { details: { kind: 'vault_name' } });
      if (name === c.vaultId) {
        const root = c.plugin.ctx.config.getVaultPath(c.vaultId) || null;
        return { ok: true, id: c.vaultId, path: root, renamed: false };
      }
      const plugin = c.plugin;
      const admin = plugin.admin;
      const oldId = c.vaultId;
      if (plugin.ctx.getEnabledVaults().includes(name)) throw makeError('VAULT_ALREADY_EXISTS');
      const { savedCtx, unloaded } = await detachVaultFromPlugin(plugin, admin, oldId, c.req);
      let res;
      try {
        res = await admin.vaultRename(oldId, name, c.req);
      } catch (e) {
        try { await admin.pluginEnable(plugin.id, oldId, c.req); } catch { /* rename failed; rollback of the enabled list is best effort */ }
        settleDetachedCtx(plugin, savedCtx, unloaded);
        throw e;
      }
      try {
        await admin.pluginEnable(plugin.id, name, c.req);
      } catch (e) {
        settleDetachedCtx(plugin, savedCtx, unloaded);
        throw e;
      }
      if (plugin.config && plugin.config.defaultVault === oldId) plugin.config.defaultVault = name;
      return { ok: true, id: res.id || name, path: res.path || null, renamed: true };
    },
  });

  define({
    op: 'vault.delete', cells: ['O1-D'], rest: { method: 'DELETE', path: '/vaults/{vault}' }, mcp: 'vault_remove',
    mcpDescription: 'Delete a vault permanently (disabled by default; requires confirm=<vault>).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, confirm: { type: 'string' } }, required: ['confirm'], additionalProperties: false },
    mutating: true, confirmGate: true, mcpDestructiveHint: true, idempotent: false, admin: true,
    handler: async (c) => {
      const plugin = c.plugin;
      const admin = plugin.admin;
      const id = c.vaultId;
      const { savedCtx, unloaded } = await detachVaultFromPlugin(plugin, admin, id, c.req);
      try {
        await admin.vaultRemove(id, c.req);
      } catch (e) {
        try { await admin.pluginEnable(plugin.id, id, c.req); } catch { /* remove failed; rollback of the enabled list is best effort */ }
        settleDetachedCtx(plugin, savedCtx, unloaded);
        throw e;
      }
      settleDetachedCtx(plugin, savedCtx, unloaded);
      if (plugin.config && plugin.config.defaultVault === id) plugin.config.defaultVault = null;
      return { ok: true };
    },
  });

  define({
    op: 'vault.refresh', cells: ['O1-X'], rest: { method: 'POST', path: '/vaults/{vault}/refresh' }, mcp: 'vault_refresh',
    mcpDescription: 'Rebuild the Ignis vault index.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' } }, required: [], additionalProperties: false },
    mutating: false, idempotent: true, admin: true,
    handler: async (c) => {
      const plugin = c.plugin;
      if (!plugin._refreshAt) plugin._refreshAt = new Map();
      const last = plugin._refreshAt.get(c.vaultId) || 0;
      const now = Date.now();
      if (now - last < 10000) {
        throw makeError('REFRESH_COOLDOWN', undefined, { details: { retryAfterMs: 10000 - (now - last) }, retryAfterMs: 10000 - (now - last) });
      }
      try {
        const res = await plugin.admin.vaultRefresh(c.vaultId, c.req);
        plugin._refreshAt.set(c.vaultId, Date.now());
        return { ok: true, reconciled: res.reconciled === true, drifted: res.drifted === true };
      } catch (e) {
        if (isApiError(e) && e.errorCode === 42900) {
          throw makeError('REFRESH_COOLDOWN', undefined, { details: { retryAfterMs: 10000 }, retryAfterMs: 10000 });
        }
        throw e;
      }
    },
  });

  define({
    op: 'vault.export', cells: ['O1-E', 'O4-E'], rest: { method: 'GET', path: '/vaults/{vault}/export' }, mcp: 'vault_export',
    mcpDescription: 'Export a vault as a zip archive (MCP limit 1 MiB; use REST for larger vaults).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' } }, required: [], additionalProperties: false },
    mutating: false, idempotent: true, admin: true,
    handler: async (c) => {
      const buffer = await c.plugin.admin.downloadZip({ vault: c.vaultId, path: '' }, c.req);
      return raw(buffer, 'application/zip', { filename: `${c.vaultId}.zip` });
    },
  });
}

function registerFolderOps() {
  define({
    op: 'folder.list', cells: ['O2-R'], rest: { method: 'GET', path: '/vault/{path}' }, mcp: 'vault_list',
    mutating: false, idempotent: true, pathScopes: ['path'],
    handler: async (c) => {
      const rel = c.params.path || '';
      const root = H.vaultRootOf(c);
      const abs = resolveVaultPath(root, rel);
      const st = await H.statOrNull(abs);
      if (!st) throw makeError('NOT_FOUND', `Directory not found: ${rel || '/'}`);
      if (!st.isDirectory()) throw validationError('path', 'not_a_directory');
      const entries = await fs.promises.readdir(abs, { withFileTypes: true });
      const files = entries
        .filter((e) => (e.isDirectory() || e.isFile()) && !EXCLUDED_LIST_ENTRIES.has(e.name))
        .map((e) => e.name + (e.isDirectory() ? '/' : ''))
        .sort((a, b) => a.localeCompare(b));
      const limit = toInt(c.params.limit, 'limit', { min: 1, max: 5000, def: 1000 });
      const offset = toInt(c.params.offset, 'offset', { min: 0, def: 0 });
      return paginated({ files: files.slice(offset, offset + limit) }, { total: files.length, limit, offset });
    },
  });

  define({
    op: 'folder.tree', cells: ['O2-R'], rest: { method: 'GET', path: '/folders/tree' }, mcp: 'folder_tree',
    mcpDescription: 'Recursively list a folder tree with size and mtime.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, depth: { type: 'integer' }, limit: { type: 'integer' }, offset: { type: 'integer' } }, required: [], additionalProperties: false },
    mutating: false, idempotent: true, pathScopes: ['path'],
    handler: async (c) => {
      const rel = stripTrailingSlash(c.params.path || '');
      const depth = toInt(c.params.depth, 'depth', { min: 0, max: 20, def: 5 });
      const limit = toInt(c.params.limit, 'limit', { min: 1, max: 5000, def: 1000 });
      const offset = toInt(c.params.offset, 'offset', { min: 0, def: 0 });
      const root = H.vaultRootOf(c);
      const startAbs = resolveVaultPath(root, rel);
      const st = await H.statOrNull(startAbs);
      if (!st) throw makeError('NOT_FOUND', `Directory not found: ${rel || '/'}`);
      if (!st.isDirectory()) throw validationError('path', 'not_a_directory');
      const items = [];
      let truncated = false;
      async function walk(absDir, relDir, level) {
        if (level > depth) return;
        let entries;
        try {
          entries = await fs.promises.readdir(absDir, { withFileTypes: true });
        } catch {
          return;
        }
        entries = entries.filter((e) => (e.isDirectory() || e.isFile()) && !EXCLUDED_LIST_ENTRIES.has(e.name)).sort((a, b) => a.name.localeCompare(b.name));
        for (const entry of entries) {
          const childRel = relDir ? `${relDir}/${entry.name}` : entry.name;
          const childAbs = path.join(absDir, entry.name);
          let st2;
          try { st2 = await fs.promises.stat(childAbs); } catch { continue; }
          items.push({ path: childRel, type: entry.isDirectory() ? 'folder' : 'file', size: st2.size, ctime: st2.ctimeMs, mtime: st2.mtimeMs });
          if (entry.isDirectory()) {
            if (level < depth) await walk(childAbs, childRel, level + 1);
            else {
              try {
                const inner = await fs.promises.readdir(childAbs);
                if (inner.some((n) => !EXCLUDED_LIST_ENTRIES.has(n))) truncated = true;
              } catch { /* ignore */ }
            }
          }
        }
      }
      await walk(startAbs, rel, 1);
      const page = items.slice(offset, offset + limit);
      return { root: rel, items: page, total: items.length, limit, offset, hasMore: offset + limit < items.length, truncated };
    },
  });

  define({
    op: 'folder.stat', cells: ['O2-R'], rest: { method: 'GET', path: '/folders/stat' }, mcp: 'folder_stat',
    mcpDescription: 'Stat a vault path (file or folder).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' } }, required: [], additionalProperties: false },
    mutating: false, idempotent: true, pathScopes: ['path'],
    handler: async (c) => {
      const rel = stripTrailingSlash(c.params.path || '');
      const abs = H.absPath(c, rel);
      const st = await H.statOrNull(abs);
      if (!st) throw makeError('NOT_FOUND', `Path not found: ${rel || '/'}`);
      return { path: rel, type: st.isDirectory() ? 'folder' : 'file', size: st.size, ctime: st.ctimeMs, mtime: st.mtimeMs };
    },
  });

  define({
    op: 'search.simple', cells: ['O3-Q', 'O2-Q'], rest: { method: 'POST', path: '/search/simple/' }, mcp: 'search_simple',
    mutating: false, idempotent: true, pathScopes: ['pathPrefix'],
    handler: async (c) => {
      const query = c.params.query;
      if (typeof query !== 'string') throw makeError('INVALID_SEARCH', "A single '?query=' parameter is required.");
      const contextLength = c.params.contextLength === undefined || c.params.contextLength === null || c.params.contextLength === ''
        ? 100
        : Number(c.params.contextLength);
      if (!Number.isFinite(contextLength) || contextLength < 0 || contextLength > 1000) {
        throw makeError('INVALID_SEARCH', 'contextLength must be a number between 0 and 1000.');
      }
      const limit = toInt(c.params.limit, 'limit', { min: 1, max: 1000, def: 200 });
      const offset = toInt(c.params.offset, 'offset', { min: 0, def: 0 });
      const prefix = stripTrailingSlash((c.params.pathPrefix || '').replace(/^\/+|\/+$/g, ''));
      const results = await c.plugin.service.simpleSearch(c.vaultId, query, contextLength);
      const filtered = prefix ? results.filter((r) => r.filename === prefix || r.filename.startsWith(`${prefix}/`)) : results;
      const page = filtered.slice(offset, offset + limit);
      return paginated(page, { total: filtered.length, limit, offset });
    },
  });

  define({
    op: 'folder.create', cells: ['O2-W'], rest: { method: 'POST', path: '/folders' }, mcp: 'folder_create',
    mcpDescription: 'Create a folder (nested parents included; idempotent).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' } }, required: ['path'], additionalProperties: false },
    mutating: true, idempotent: true, pathScopes: ['path'],
    handler: async (c) => {
      const rel = stripTrailingSlash(c.params.path || '');
      if (!rel) throw validationError('path', 'must_not_be_empty');
      const abs = H.absPath(c, rel);
      const st = await H.statOrNull(abs);
      if (st) {
        if (st.isDirectory()) return { ok: true, path: rel, created: false };
        throw makeError('DESTINATION_ALREADY_EXISTS', `A file already exists at ${rel}`);
      }
      try {
        await fs.promises.mkdir(abs, { recursive: true });
      } catch (e) {
        if (e.code === 'ENOTDIR' || e.code === 'EEXIST') throw makeError('DESTINATION_ALREADY_EXISTS', `A file blocks the path ${rel}`);
        throw e;
      }
      return { ok: true, path: rel, created: true };
    },
  });

  define({
    op: 'folder.move', cells: ['O2-M', 'O7-M', 'O7-W'], rest: { method: 'POST', path: '/folders/move' }, mcp: 'folder_move',
    mcpDescription: 'Move or rename a folder, rewriting internal links offline.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, destination: { type: 'string' }, overwrite: { type: 'boolean' }, allowBrokenLinks: { type: 'boolean' } }, required: ['path', 'destination'], additionalProperties: false },
    mutating: true, mcpDestructiveHint: true, idempotent: false, pathScopes: ['path', 'destination'],
    handler: async (c) => {
      const src = stripTrailingSlash(c.params.path || '');
      const dest = stripTrailingSlash(c.params.destination || '');
      if (!src) throw validationError('path', 'must_not_be_empty');
      if (!dest) throw validationError('destination', 'must_not_be_empty');
      const overwrite = toBool(c.params.overwrite, 'overwrite', false);
      const allowBrokenLinks = toBool(c.params.allowBrokenLinks, 'allowBrokenLinks', false);
      if (dest === src || dest.startsWith(`${src}/`)) throw validationError('destination', 'must_not_be_inside_source');
      const root = H.vaultRootOf(c);
      const srcAbs = resolveVaultPath(root, src);
      const srcSt = await H.statOrNull(srcAbs);
      if (!srcSt) throw makeError('NOT_FOUND', `Folder not found: ${src}`);
      if (!srcSt.isDirectory()) throw validationError('path', 'not_a_folder');
      const destAbs = resolveVaultPath(root, dest);
      const destSt = await H.statOrNull(destAbs);
      const online = await H.bridgeMaybe(c, 'folder.move', { path: src, destination: dest, allowOverwrite: overwrite }, 1800);
      if (online && online.newPath) {
        return { ok: true, oldPath: src, newPath: online.newPath, linksRewritten: null, warnings: [] };
      }
      if (destSt) {
        if (!overwrite) throw makeError('DESTINATION_ALREADY_EXISTS', `Destination already exists: ${dest}`);
        await fs.promises.rm(destAbs, { recursive: true, force: true });
      }
      const mapping = new Map();
      for await (const rel of walkFiles(root, src, { markdownOnly: true })) {
        mapping.set(rel, `${dest}${rel.slice(src.length)}`);
      }
      const rewrite = mapping.size ? await linkLib.rewriteLinksForMove(root, mapping) : { rewritten: 0, warnings: [], pending: [] };
      await fs.promises.mkdir(path.dirname(destAbs), { recursive: true });
      await fs.promises.rename(srcAbs, destAbs);
      let linksRewritten = 0;
      const warnings = allowBrokenLinks ? rewrite.warnings : [];
      if (allowBrokenLinks) {
        linksRewritten = 0;
      } else {
        linksRewritten = rewrite.rewritten;
        for (const pending of rewrite.pending || []) {
          await atomicWrite(resolveVaultPath(root, pending.path), pending.text);
        }
      }
      return { ok: true, oldPath: src, newPath: dest, linksRewritten, warnings };
    },
  });

  define({
    op: 'folder.copy', cells: ['O2-M'], rest: { method: 'POST', path: '/folders/copy' }, mcp: 'folder_copy',
    mcpDescription: 'Recursively copy a folder.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, destination: { type: 'string' }, overwrite: { type: 'boolean' } }, required: ['path', 'destination'], additionalProperties: false },
    mutating: true, mcpDestructiveHint: true, idempotent: false, pathScopes: ['path', 'destination'],
    handler: async (c) => {
      const src = stripTrailingSlash(c.params.path || '');
      const dest = stripTrailingSlash(c.params.destination || '');
      if (!src) throw validationError('path', 'must_not_be_empty');
      if (!dest) throw validationError('destination', 'must_not_be_empty');
      const overwrite = toBool(c.params.overwrite, 'overwrite', false);
      if (dest === src || dest.startsWith(`${src}/`)) throw validationError('destination', 'must_not_be_inside_source');
      const root = H.vaultRootOf(c);
      const srcAbs = resolveVaultPath(root, src);
      const srcSt = await H.statOrNull(srcAbs);
      if (!srcSt) throw makeError('NOT_FOUND', `Folder not found: ${src}`);
      if (!srcSt.isDirectory()) throw validationError('path', 'not_a_folder');
      const destAbs = resolveVaultPath(root, dest);
      const destSt = await H.statOrNull(destAbs);
      const online = await H.bridgeMaybe(c, 'folder.copy', { path: src, destination: dest, allowOverwrite: overwrite }, 1800);
      if (online && online.newPath) {
        let filesCopied = 0;
        for await (const _rel of walkFiles(root, src)) filesCopied++;
        return { ok: true, sourcePath: src, newPath: online.newPath, filesCopied };
      }
      if (destSt) {
        if (!overwrite) throw makeError('DESTINATION_ALREADY_EXISTS', `Destination already exists: ${dest}`);
        await fs.promises.rm(destAbs, { recursive: true, force: true });
      }
      let filesCopied = 0;
      for await (const _rel of walkFiles(root, src)) filesCopied++;
      await fs.promises.mkdir(path.dirname(destAbs), { recursive: true });
      await fs.promises.cp(srcAbs, destAbs, { recursive: true, force: true });
      return { ok: true, sourcePath: src, newPath: dest, filesCopied };
    },
  });

  define({
    op: 'folder.delete', cells: ['O2-D'], rest: { method: 'DELETE', path: '/folders' }, mcp: 'folder_delete',
    mcpDescription: 'Delete a folder (to .trash by default; permanent requires confirm=<path>).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, recursive: { type: 'boolean' }, permanent: { type: 'boolean' }, confirm: { type: 'string' } }, required: ['path'], additionalProperties: false },
    mutating: true, confirmGate: true, mcpDestructiveHint: true, idempotent: false, pathScopes: ['path'],
    handler: async (c) => {
      const rel = stripTrailingSlash(c.params.path || '');
      if (!rel) throw validationError('path', 'must_not_be_empty');
      const recursive = toBool(c.params.recursive, 'recursive', false);
      const permanent = toBool(c.params.permanent, 'permanent', false);
      const root = H.vaultRootOf(c);
      const abs = resolveVaultPath(root, rel);
      const st = await H.statOrNull(abs);
      if (!st) throw makeError('NOT_FOUND', `Folder not found: ${rel}`);
      if (!st.isDirectory()) throw validationError('path', 'not_a_folder');
      const entries = await fs.promises.readdir(abs);
      if (entries.length > 0 && !recursive) throw makeError('FOLDER_NOT_EMPTY', `Folder is not empty: ${rel}`);
      if (permanent) {
        await fs.promises.rm(abs, { recursive: true, force: true });
        return { ok: true, path: rel, deleted: 'permanent' };
      }
      const trashedTo = await trashLib.moveToTrash(root, rel);
      return { ok: true, path: rel, deleted: 'trash', trashedTo };
    },
  });

  define({
    op: 'folder.export', cells: ['O2-E', 'O4-E'], rest: { method: 'GET', path: '/folders/export' }, mcp: 'folder_export',
    mcpDescription: 'Export a folder as a zip archive (MCP limit 1 MiB; use REST for larger folders).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' } }, required: ['path'], additionalProperties: false },
    mutating: false, idempotent: true, admin: true, pathScopes: ['path'],
    handler: async (c) => {
      const rel = stripTrailingSlash(c.params.path || '');
      if (!rel) throw validationError('path', 'must_not_be_empty');
      const abs = H.absPath(c, rel);
      const st = await H.statOrNull(abs);
      if (!st) throw makeError('NOT_FOUND', `Folder not found: ${rel}`);
      if (!st.isDirectory()) throw validationError('path', 'not_a_folder');
      const buffer = await c.plugin.admin.downloadZip({ vault: c.vaultId, path: rel }, c.req);
      return raw(buffer, 'application/zip', { filename: `${path.posix.basename(rel)}.zip` });
    },
  });
}

function registerNoteOps() {
  define({
    op: 'note.read', cells: ['O3-R', 'O3-E', 'O5-R', 'O6-R', 'O7-R'], rest: { method: 'GET', path: '/vault/{path}' }, mcp: 'vault_read',
    mutating: false, idempotent: true, pathScopes: ['path'],
    handler: async (c) => {
      const resolved = c.params.__resolved || null;
      const filePath = (resolved && resolved.filePath !== undefined ? resolved.filePath : c.params.path) || '';
      const targetType = (resolved && resolved.targetType) || c.params.targetType || null;
      if (targetType) {
        const target = resolved && resolved.targetType ? resolved.target : c.params.target;
        const scope = c.params.scope || c.params.__scope || 'content';
        let result;
        try {
          result = await c.plugin.service.targetedRead(c.vaultId, filePath, targetType, target, scope);
        } catch (e) {
          if (e instanceof TargetNotFoundError || e.statusCode === 404) throw makeError('TARGET_NOT_FOUND', e.message);
          throw e;
        }
        return { __kind: 'target', kind: result.kind, value: result.value, content: result.content };
      }
      const accept = c.params.__accept || 'raw';
      if (accept === 'note') {
        try {
          return await c.plugin.service.metadata(c.vaultId, filePath, { includeContent: true });
        } catch (e) {
          if (e.statusCode === 404) throw makeError('NOT_FOUND', e.message);
          if (e.statusCode === 40510) throw makeError('METHOD_VALID_ONLY_FOR_FILES');
          throw e;
        }
      }
      const abs = H.absPath(c, filePath);
      const st = await H.statOrNull(abs);
      if (!st) throw makeError('NOT_FOUND', `File not found: ${filePath}`);
      if (st.isDirectory()) throw validationError('path', 'is_a_directory');
      const buffer = await fs.promises.readFile(abs);
      return raw(buffer, require('../mime').lookup(filePath), { path: filePath, stat: { ctime: st.ctimeMs, mtime: st.mtimeMs, size: st.size } });
    },
  });

  define({
    op: 'note.document_map', cells: ['O3-R', 'O5-R', 'O7-R'], rest: { method: 'GET', path: '/vault/{path}' }, mcp: 'vault_get_document_map',
    mutating: false, idempotent: true, pathScopes: ['path'],
    handler: async (c) => {
      const resolved = c.params.__resolved || null;
      const filePath = (resolved && resolved.filePath !== undefined ? resolved.filePath : c.params.path) || '';
      const abs = H.absPath(c, filePath);
      const st = await H.statOrNull(abs);
      if (!st) throw makeError('NOT_FOUND', `File not found: ${filePath}`);
      if (st.isDirectory()) throw makeError('METHOD_VALID_ONLY_FOR_FILES');
      const version = c.params.__version === 1 ? 1 : 2;
      const text = await readTextStrict(abs, filePath);
      return version === 1 ? require('../markdown-compat').legacyDocumentMap(text) : require('../markdown-compat').projectMap(text);
    },
  });

  define({
    op: 'note.write', cells: ['O3-W', 'O3-E', 'O5-E', 'O9-W'], rest: { method: 'PUT', path: '/vault/{path}' }, mcp: 'vault_write',
    mutating: true, idempotent: true, pathScopes: ['path'],
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'], additionalProperties: false },
    handler: async (c) => {
      const resolved = c.params.__resolved || null;
      const pathValue = c.params.path || '';
      if (String(pathValue).endsWith('/')) throw makeError('METHOD_VALID_ONLY_FOR_FILES');
      const targeted = resolved && resolved.targetType;
      if (targeted) {
        return targetedWrite(c, resolved.filePath, resolved, 'replace');
      }
      if (c.params.__targetHeaders) {
        return headerTargetedWrite(c, pathValue, c.params.__targetHeaders, 'replace');
      }
      let content;
      if (typeof c.params.content === 'string') content = Buffer.from(c.params.content, 'utf8');
      else if (Buffer.isBuffer(c.params.body)) content = c.params.body;
      else if (typeof c.params.body === 'string') content = Buffer.from(c.params.body, 'utf8');
      else if (c.params.body instanceof Uint8Array) content = Buffer.from(c.params.body);
      else if (c.params.body === undefined) throw validationError('content', 'required');
      else if (typeof c.params.body === 'object') content = Buffer.from(JSON.stringify(c.params.body), 'utf8');
      else content = Buffer.from(String(c.params.body), 'utf8');
      const abs = resolveVaultPath(H.vaultRootOf(c), pathValue);
      if (isObsidianWhitelisted(pathValue)) {
        const { backup } = configGuard.writeGuarded(c.plugin, abs, pathValue, content);
        return { message: 'OK', path: pathValue, needsReload: true, backup };
      }
      if (/\.md$/i.test(pathValue)) {
        const text = content.toString('utf8');
        if (/^---(?:\r\n|\r|\n)/.test(text)) {
          parseFrontmatter(text);
        }
      } else if (/\.base$/i.test(pathValue)) {
        const text = content.toString('utf8');
        try {
          parseBasesYaml(text);
        } catch (e) {
          throw makeError('INVALID_YAML', `YAML content is not valid: ${e.message}`);
        }
      }
      await atomicWrite(abs, content);
      return { message: 'OK', path: pathValue };
    },
  });

  define({
    op: 'note.append', cells: ['O3-W'], rest: { method: 'POST', path: '/vault/{path}' }, mcp: 'vault_append',
    mutating: true, mcpDestructiveHint: false, idempotent: false, pathScopes: ['path'],
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'], additionalProperties: false },
    handler: async (c) => {
      const resolved = c.params.__resolved || null;
      const pathValue = c.params.path || '';
      if (String(pathValue).endsWith('/')) throw makeError('METHOD_VALID_ONLY_FOR_FILES');
      if (resolved && resolved.targetType) {
        return targetedWrite(c, resolved.filePath, resolved, 'append');
      }
      if (c.params.__targetHeaders) {
        return headerTargetedWrite(c, pathValue, c.params.__targetHeaders, 'append');
      }
      if (isObsidianWhitelisted(pathValue)) {
        throw makeError('VALIDATION_FAILED', 'Append is not supported for .obsidian JSON config; use note.write or plugin.* ops.', { details: { reason: 'append_not_supported_for_obsidian_config' } });
      }
      if (c.params.__contentType !== undefined && !String(c.params.__contentType).startsWith('text/')) {
        throw makeError('TEXT_CONTENT_TYPE_REQUIRED');
      }
      let text;
      if (typeof c.params.content === 'string') text = c.params.content;
      else if (c.params.__contentType !== undefined) text = asText(c.params.body || '');
      else if (c.params.body !== undefined) text = asText(c.params.body);
      else throw validationError('content', 'required');
      const root = H.vaultRootOf(c);
      await appendFile(root, pathValue, text);
      return { message: 'OK' };
    },
  });

  define({
    op: 'note.patch', cells: ['O3-W', 'O3-E', 'O5-E', 'O7-W', 'O7-D'], rest: { method: 'PATCH', path: '/vault/{path}' }, mcp: 'vault_patch',
    mutating: true, mcpDestructiveHint: true, idempotent: false, pathScopes: ['path'],
    mcpSchema: {
      type: 'object',
      properties: {
        vault: { type: 'string' }, path: { type: 'string' },
        targetType: { enum: ['heading', 'block', 'frontmatter'] },
        target: {},
        operation: { enum: ['replace', 'prepend', 'append', 'delete'] },
        scope: { enum: ['content', 'marker', 'markerAndContent', 'parent'] },
        within: { type: 'integer' }, content: { type: 'string' }, value: {}, destination: { type: 'object' },
        ifMatch: { type: 'string' }, createTargetIfMissing: { type: 'boolean' }, rejectIfContentPreexists: { type: 'boolean' },
      },
      required: ['path', 'targetType', 'target', 'operation'],
      additionalProperties: false,
    },
    handler: async (c) => {
      const resolved = c.params.__resolved || null;
      let instruction;
      let version;
      if (c.params.instruction && isPlainObject(c.params.instruction)) {
        instruction = c.params.instruction;
        version = c.params.__version === 1 ? 1 : 2;
      } else if (resolved && resolved.targetType) {
        instruction = {
          targetType: resolved.targetType,
          target: resolved.target,
          operation: c.params.__operation || 'replace',
          scope: c.params.__scope || 'content',
          ...pickInstruction(c.params),
        };
        version = c.params.__version === 1 ? 1 : 2;
      } else {
        instruction = pickInstruction(c.params);
        version = 2;
        validateInstructionBasics(instruction);
      }
      const filePath = resolved && resolved.filePath !== undefined ? resolved.filePath : c.params.path;
      if (String(filePath).endsWith('/')) throw makeError('METHOD_VALID_ONLY_FOR_FILES');
      const result = await runPatch(c, filePath, instruction, version);
      return { __markdown: result.document, warnings: result.warnings || [] };
    },
  });

  define({
    op: 'file.move', cells: ['O3-M', 'O4-M', 'O8-M', 'O9-M', 'O7-M', 'O7-W'], rest: { method: 'MOVE', path: '/vault/{path}' }, mcp: 'vault_move',
    mutating: true, mcpDestructiveHint: true, idempotent: false, pathScopes: ['path', 'destination'],
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, destination: { type: 'string' }, allowOverwrite: { type: 'boolean' }, allowBrokenLinks: { type: 'boolean' } }, required: ['path', 'destination'], additionalProperties: false },
    handler: async (c) => {
      const src = c.params.path || '';
      const rawDest = c.params.destination !== undefined ? c.params.destination : c.params.__destinationHeader;
      if (rawDest === undefined || rawDest === null || rawDest === '') throw makeError('MISSING_DESTINATION');
      const allowOverwrite = toBool(c.params.allowOverwrite, 'allowOverwrite', false);
      const allowBrokenLinks = toBool(c.params.allowBrokenLinks, 'allowBrokenLinks', false);
      const root = H.vaultRootOf(c);
      const srcAbs = resolveVaultPath(root, src);
      const srcSt = await H.statOrNull(srcAbs);
      if (!srcSt) throw makeError('NOT_FOUND', `File not found: ${src}`);
      if (srcSt.isDirectory()) throw makeError('METHOD_VALID_ONLY_FOR_FILES', 'Directories must use folder.move.');
      let dest;
      try {
        dest = normalizeDestination(src, rawDest);
      } catch (e) {
        throw makeError('PATH_TRAVERSAL_NOT_ALLOWED', e.message);
      }
      if (dest === src) return { message: 'OK', oldPath: src, newPath: dest, linksRewritten: 0, warnings: [] };
      const destAbs = resolveVaultPath(root, dest);
      const destSt = await H.statOrNull(destAbs);
      if (destSt && destSt.isDirectory()) throw makeError('DESTINATION_ALREADY_EXISTS', 'Destination is a directory.');
      if (destSt && !allowOverwrite) throw makeError('DESTINATION_ALREADY_EXISTS');
      const online = await H.bridgeMaybe(c, 'file.move', { path: src, destination: rawDest, allowOverwrite }, 1800);
      if (online && online.newPath) {
        return { message: 'OK', oldPath: src, newPath: online.newPath, linksRewritten: null, warnings: [] };
      }
      if (isObsidianWhitelisted(dest)) {
        const bytes = await fs.promises.readFile(srcAbs);
        configGuard.writeGuarded(c.plugin, destAbs, dest, bytes);
        await fs.promises.unlink(srcAbs);
        return { message: 'OK', oldPath: src, newPath: dest, linksRewritten: 0, warnings: [], needsReload: true };
      }
      const isMd = /\.md$/i.test(src) || /\.md$/i.test(dest);
      const mapping = isMd ? new Map([[src, dest]]) : new Map();
      const rewrite = isMd ? await linkLib.rewriteLinksForMove(root, mapping) : { rewritten: 0, warnings: [], pending: [] };
      if (destSt && allowOverwrite) await fs.promises.unlink(destAbs);
      await fs.promises.mkdir(path.dirname(destAbs), { recursive: true });
      await fs.promises.rename(srcAbs, destAbs);
      let linksRewritten = 0;
      if (isMd && !allowBrokenLinks) {
        linksRewritten = rewrite.rewritten;
        for (const pending of rewrite.pending || []) {
          await atomicWrite(resolveVaultPath(root, pending.path), pending.text);
        }
      }
      return { message: 'OK', oldPath: src, newPath: dest, linksRewritten, warnings: allowBrokenLinks ? rewrite.warnings : [] };
    },
  });

  define({
    op: 'file.copy', cells: ['O3-M', 'O4-M', 'O8-M', 'O9-M'], rest: { method: 'COPY', path: '/vault/{path}' }, mcp: 'vault_copy',
    mutating: true, mcpDestructiveHint: true, idempotent: false, pathScopes: ['path', 'destination'],
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, destination: { type: 'string' }, allowOverwrite: { type: 'boolean' } }, required: ['path', 'destination'], additionalProperties: false },
    handler: async (c) => {
      const src = c.params.path || '';
      const rawDest = c.params.destination !== undefined ? c.params.destination : c.params.__destinationHeader;
      if (rawDest === undefined || rawDest === null || rawDest === '') throw makeError('MISSING_DESTINATION');
      const allowOverwrite = toBool(c.params.allowOverwrite, 'allowOverwrite', false);
      const root = H.vaultRootOf(c);
      const srcAbs = resolveVaultPath(root, src);
      const srcSt = await H.statOrNull(srcAbs);
      if (!srcSt) throw makeError('NOT_FOUND', `File not found: ${src}`);
      if (srcSt.isDirectory()) throw makeError('METHOD_VALID_ONLY_FOR_FILES', 'Directories must use folder.copy.');
      let dest;
      try {
        dest = normalizeDestination(src, rawDest);
      } catch (e) {
        throw makeError('PATH_TRAVERSAL_NOT_ALLOWED', e.message);
      }
      const destAbs = resolveVaultPath(root, dest);
      const destSt = await H.statOrNull(destAbs);
      if (destSt && destSt.isDirectory()) throw makeError('DESTINATION_ALREADY_EXISTS', 'Destination is a directory.');
      if (destSt && !allowOverwrite) throw makeError('DESTINATION_ALREADY_EXISTS');
      const online = await H.bridgeMaybe(c, 'file.copy', { path: src, destination: rawDest, allowOverwrite }, 1500);
      if (online && online.newPath) return { message: 'OK', sourcePath: src, newPath: online.newPath };
      if (isObsidianWhitelisted(dest)) {
        const bytes = await fs.promises.readFile(srcAbs);
        configGuard.writeGuarded(c.plugin, destAbs, dest, bytes);
        return { message: 'OK', sourcePath: src, newPath: dest, needsReload: true };
      }
      if (destSt && allowOverwrite) await fs.promises.unlink(destAbs);
      await fs.promises.mkdir(path.dirname(destAbs), { recursive: true });
      await fs.promises.copyFile(srcAbs, destAbs);
      return { message: 'OK', sourcePath: src, newPath: dest };
    },
  });

  define({
    op: 'file.delete', cells: ['O3-D', 'O4-D', 'O8-D', 'O9-D', 'O7-D'], rest: { method: 'DELETE', path: '/vault/{path}' }, mcp: 'vault_delete',
    mutating: true, confirmGate: true, mcpDestructiveHint: true, idempotent: false, pathScopes: ['path'],
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, permanent: { type: 'boolean' }, confirm: { type: 'string' } }, required: ['path'], additionalProperties: false },
    handler: async (c) => {
      const resolved = c.params.__resolved || null;
      if (resolved && resolved.targetType) {
        throw makeError('METHOD_NOT_ALLOWED', 'Deleting a targeted section via URL is not supported. Use PATCH with operation delete.');
      }
      const rel = c.params.path || '';
      const permanent = toBool(c.params.permanent, 'permanent', false);
      const root = H.vaultRootOf(c);
      const abs = resolveVaultPath(root, rel);
      const st = await H.statOrNull(abs);
      if (!st || !st.isFile()) throw makeError('NOT_FOUND', `File not found: ${rel}`);
      if (permanent) {
        await fs.promises.unlink(abs);
        return { message: 'OK', path: rel, permanent: true };
      }
      if (resolved && resolved.fromActive) {
        const result = await upstreamDeleteFile(root, rel, { permanent: false });
        return { message: 'OK', path: rel, trashedTo: result.trashedTo, permanent: false };
      }
      const online = await H.bridgeMaybe(c, 'file.delete', { path: rel, permanent: false }, 1200);
      if (online && online.deleted) return { message: 'OK', path: rel, trashedTo: online.trashedTo, permanent: false };
      const result = await upstreamDeleteFile(root, rel, { permanent: false });
      return { message: 'OK', path: rel, trashedTo: result.trashedTo, permanent: false };
    },
  });

  define({
    op: 'search.structured', cells: ['O3-Q', 'O5-Q', 'O6-Q', 'O7-Q'], rest: { method: 'POST', path: '/search' }, mcp: 'search_query',
    mutating: false, idempotent: true, pathScopes: ['pathPrefix'],
    handler: async (c) => {
      const query = c.params.query;
      if (query === undefined || query === null || typeof query !== 'object' || Array.isArray(query)) throw validationError('query', 'must_be_object');
      const limit = toInt(c.params.limit, 'limit', { min: 1, max: 1000, def: 200 });
      const offset = toInt(c.params.offset, 'offset', { min: 0, def: 0 });
      const prefix = stripTrailingSlash((c.params.pathPrefix || '').replace(/^\/+|\/+$/g, ''));
      const results = await c.plugin.service.structuredSearch(c.vaultId, query);
      let filtered = results;
      if (prefix) filtered = results.filter((r) => r.filename === prefix || r.filename.startsWith(`${prefix}/`));
      filtered = filtered.slice().sort((a, b) => String(a.filename).localeCompare(String(b.filename)));
      const page = filtered.slice(offset, offset + limit);
      return paginated(page, { total: filtered.length, limit, offset });
    },
  });
}

function registerAttachmentOps() {
  define({
    op: 'attachment.read', cells: ['O4-R', 'O4-E'], rest: { method: 'GET', path: '/vault/{path}' }, mcp: 'vault_read_binary',
    mutating: false, idempotent: true, pathScopes: ['path'],
    handler: async (c) => {
      const rel = c.params.path || '';
      if (!rel) throw validationError('path', 'must_not_be_empty');
      const abs = H.absPath(c, rel);
      const st = await H.statOrNull(abs);
      if (!st) throw makeError('NOT_FOUND', `File not found: ${rel}`);
      if (!st.isFile()) throw validationError('path', 'not_a_file');
      const buffer = await fs.promises.readFile(abs);
      const mimeType = require('../mime').lookup(rel);
      return raw(buffer, mimeType, { path: rel, mimeType, stat: { ctime: st.ctimeMs, mtime: st.mtimeMs, size: st.size } });
    },
  });

  define({
    op: 'attachment.search', cells: ['O4-Q'], rest: { method: 'POST', path: '/search/files' }, mcp: 'attachment_search',
    mcpDescription: 'Search vault files by name/path (optionally by extension).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, query: { type: 'string' }, pathPrefix: { type: 'string' }, extensions: { type: 'array', items: { type: 'string' } }, includeDirectories: { type: 'boolean' }, limit: { type: 'integer' }, offset: { type: 'integer' } }, required: ['query'], additionalProperties: false },
    mutating: false, idempotent: true, pathScopes: ['pathPrefix'],
    handler: async (c) => {
      const query = toStr(c.params.query, 'query', { required: true });
      const limit = toInt(c.params.limit, 'limit', { min: 1, max: 500, def: 100 });
      const offset = toInt(c.params.offset, 'offset', { min: 0, def: 0 });
      const includeDirectories = toBool(c.params.includeDirectories, 'includeDirectories', false);
      const prefix = stripTrailingSlash((c.params.pathPrefix || '').replace(/^\/+|\/+$/g, ''));
      let extensions = null;
      if (c.params.extensions !== undefined) {
        extensions = new Set(toStrArray(c.params.extensions, 'extensions').map((e) => e.replace(/^\./, '').toLowerCase()).filter(Boolean));
      }
      const needle = query.toLowerCase();
      const root = H.vaultRootOf(c);
      const items = [];
      const walk = async (absDir, relDir) => {
        let entries;
        try { entries = await fs.promises.readdir(absDir, { withFileTypes: true }); } catch { return; }
        entries.sort((a, b) => a.name.localeCompare(b.name));
        for (const entry of entries) {
          if (EXCLUDED_LIST_ENTRIES.has(entry.name)) continue;
          const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
          const abs = path.join(absDir, entry.name);
          if (entry.isDirectory()) {
            if (includeDirectories && !extensions) {
              const st = await fs.promises.stat(abs).catch(() => null);
              if (st && (!needle || rel.toLowerCase().includes(needle) || entry.name.toLowerCase().includes(needle))) {
                items.push({ path: rel, name: entry.name, ext: '', type: 'folder', size: st.size, mtime: st.mtimeMs });
              }
            }
            await walk(abs, rel);
          } else if (entry.isFile()) {
            const ext = path.extname(entry.name).replace(/^\./, '').toLowerCase();
            if (extensions && !extensions.has(ext)) continue;
            if (prefix && !(rel === prefix || rel.startsWith(`${prefix}/`))) continue;
            if (needle && !rel.toLowerCase().includes(needle) && !entry.name.toLowerCase().includes(needle)) continue;
            const st = await fs.promises.stat(abs).catch(() => null);
            if (!st) continue;
            items.push({ path: rel, name: entry.name, ext, type: 'file', size: st.size, mtime: st.mtimeMs });
          }
        }
      };
      await walk(root, '');
      items.sort((a, b) => a.path.localeCompare(b.path));
      const page = items.slice(offset, offset + limit);
      return { items: page, total: items.length, limit, offset, hasMore: offset + limit < items.length };
    },
  });

  define({
    op: 'attachment.write', cells: ['O4-W'], rest: { method: 'PUT', path: '/vault/{path}' }, mcp: 'vault_write_binary',
    mutating: true, idempotent: true, pathScopes: ['path'],
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, content: { type: 'string', description: 'Base64 payload' } }, required: ['path', 'content'], additionalProperties: false },
    handler: async (c) => {
      const rel = c.params.path || '';
      if (String(rel).endsWith('/')) throw makeError('METHOD_VALID_ONLY_FOR_FILES');
      if (isObsidianWhitelisted(rel)) {
        throw makeError('VALIDATION_FAILED', 'Binary writes are not allowed for .obsidian whitelist paths.', { details: { reason: 'obsidian_binary_not_allowed' } });
      }
      let buffer;
      if (typeof c.params.content === 'string' && c.params.body === undefined) {
        const s = c.params.content;
        if (s.length % 4 === 1 || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw validationError('content', 'invalid_base64');
        buffer = Buffer.from(s, 'base64');
        if (buffer.toString('base64').replace(/=+$/, '') !== s.replace(/=+$/, '')) throw validationError('content', 'invalid_base64');
        if (buffer.length > 1024 * 1024) {
          throw makeError('PAYLOAD_TOO_LARGE', `Binary write is limited to ${1024 * 1024} bytes. Use REST PUT for larger files.`, { details: { limitBytes: 1024 * 1024 }, hint: 'Use REST PUT /vault/{path}' });
        }
      } else if (Buffer.isBuffer(c.params.body)) buffer = c.params.body;
      else if (typeof c.params.body === 'string') buffer = Buffer.from(c.params.body, 'utf8');
      else if (c.params.body instanceof Uint8Array) buffer = Buffer.from(c.params.body);
      else throw validationError('content', 'required');
      const abs = H.absPath(c, rel);
      await atomicWrite(abs, buffer);
      return { message: 'OK', size: buffer.length, path: rel };
    },
  });
}

function registerCommandOps() {
  define({
    op: 'command.list', cells: ['O12-R'], rest: { method: 'GET', path: '/commands/' }, mcp: 'command_list',
    mutating: false, idempotent: true,
    handler: async (c) => {
      const limit = toInt(c.params.limit, 'limit', { min: 1, max: 2000, def: 500 });
      const offset = toInt(c.params.offset, 'offset', { min: 0, def: 0 });
      const list = await H.bridge(c, 'commands.list', {}, c.config.bridgeTimeoutMs);
      const commands = (Array.isArray(list) ? list : []).map((cmd) => ({ id: cmd.id, name: cmd.name })).sort((a, b) => String(a.name).localeCompare(String(b.name)));
      return paginated({ commands: commands.slice(offset, offset + limit) }, { total: commands.length, limit, offset });
    },
  });

  define({
    op: 'command.execute', cells: ['O12-X'], rest: { method: 'POST', path: '/commands/{commandId}/' }, mcp: 'command_execute',
    mutating: true, mcpDestructiveHint: true, idempotent: false,
    policyGate: ({ params, config }) => {
      const commandId = params.commandId;
      const allow = Array.isArray(config.commandAllowlist) ? config.commandAllowlist : [];
      if (typeof commandId !== 'string' || !allow.includes(commandId)) {
        throw makeError('COMMAND_NOT_ALLOWED', `Command is not in commandAllowlist: ${commandId}`, { details: { commandId } });
      }
    },
    handler: async (c) => {
      const commandId = toStr(c.params.commandId, 'commandId', { required: true, allowEmpty: false });
      try {
        const res = await H.bridge(c, 'commands.execute', { commandId }, 15000);
        return { message: 'OK', commandId, awaitingUserInteraction: !!(res && res.awaitingUserInteraction) };
      } catch (e) {
        if (isApiError(e) && e.errorCode === 40400) throw makeError('NOT_FOUND', `Command not found: ${commandId}`, { details: { commandId } });
        throw e;
      }
    },
  });
}

function registerTrashOps() {
  define({
    op: 'trash.list', cells: ['O15-R'], rest: { method: 'GET', path: '/trash' }, mcp: 'trash_list',
    mcpDescription: 'List .trash entries with derived original paths.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, limit: { type: 'integer' }, offset: { type: 'integer' } }, required: [], additionalProperties: false },
    mutating: false, idempotent: true,
    handler: async (c) => {
      const limit = toInt(c.params.limit, 'limit', { min: 1, max: 500, def: 100 });
      const offset = toInt(c.params.offset, 'offset', { min: 0, def: 0 });
      const items = await trashLib.scanTrash(H.vaultRootOf(c));
      const page = items.slice(offset, offset + limit);
      return { items: page, total: items.length, limit, offset, hasMore: offset + limit < items.length };
    },
  });

  define({
    op: 'trash.find', cells: ['O15-Q'], rest: { method: 'GET', path: '/trash/find' }, mcp: 'trash_find',
    mcpDescription: 'Find .trash entries by original path.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, limit: { type: 'integer' }, offset: { type: 'integer' } }, required: ['path'], additionalProperties: false },
    mutating: false, idempotent: true, pathScopes: ['path'],
    handler: async (c) => {
      const original = c.params.path;
      if (!original) throw validationError('path', 'must_not_be_empty');
      const limit = toInt(c.params.limit, 'limit', { min: 1, max: 500, def: 100 });
      const offset = toInt(c.params.offset, 'offset', { min: 0, def: 0 });
      const all = await trashLib.scanTrash(H.vaultRootOf(c));
      const items = all.filter((it) => it.originalPath === original);
      const page = items.slice(offset, offset + limit);
      return { items: page, total: items.length, limit, offset, hasMore: offset + limit < items.length };
    },
  });

  define({
    op: 'trash.restore', cells: ['O15-D'], rest: { method: 'POST', path: '/trash/restore' }, mcp: 'trash_restore',
    mcpDescription: 'Restore a .trash entry to its original path or an explicit destination.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, trashPath: { type: 'string' }, destination: { type: 'string' }, overwrite: { type: 'boolean' } }, required: ['trashPath'], additionalProperties: false },
    mutating: true, mcpDestructiveHint: true, idempotent: false, pathScopes: ['trashPath', 'destination'],
    handler: async (c) => {
      const trashPath = c.params.trashPath || '';
      if (!trashPath) throw validationError('trashPath', 'must_not_be_empty');
      const overwrite = toBool(c.params.overwrite, 'overwrite', false);
      const root = H.vaultRootOf(c);
      let destination = c.params.destination;
      if (destination === undefined || destination === null || destination === '') {
        destination = trashLib.deriveOriginalPath(trashPath);
        const { checkPath } = require('../policy/paths');
        destination = await checkPath(destination, { opId: 'trash.restore', scope: 'destination', config: c.config, vaultRoot: root, mutating: true });
      }
      const result = await trashLib.restoreTrashEntry(root, trashPath, destination, { overwrite });
      return { ok: true, restoredTo: result.restoredTo, trashPath, ...(result.displacedTo ? { displacedTo: result.displacedTo } : {}) };
    },
  });

  define({
    op: 'trash.purge', cells: ['O15-D'], rest: { method: 'POST', path: '/trash/purge' }, mcp: 'trash_purge',
    mcpDescription: 'Permanently delete one .trash entry or the whole trash (requires confirm).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, trashPath: { type: 'string' }, all: { type: 'boolean' }, confirm: { type: 'string' } }, required: ['confirm'], additionalProperties: false },
    mutating: true, confirmGate: true, mcpDestructiveHint: true, idempotent: true, pathScopes: ['trashPath'],
    handler: async (c) => {
      const all = toBool(c.params.all, 'all', false);
      const trashPath = c.params.trashPath;
      if (all && trashPath) throw validationError('all', 'trashPath_and_all_are_mutually_exclusive');
      if (!all && !trashPath) throw validationError('trashPath', 'required_unless_all');
      const root = H.vaultRootOf(c);
      if (all) {
        const entries = await trashLib.topLevelTrashEntries(root);
        for (const entry of entries) await trashLib.purgeTrashEntry(root, entry);
        return { ok: true, purged: entries, count: entries.length };
      }
      await trashLib.purgeTrashEntry(root, trashPath);
      return { ok: true, purged: [trashPath], count: 1 };
    },
  });

  define({
    op: 'trash.export', cells: ['O15-E'], rest: { method: 'GET', path: '/trash/export' }, mcp: 'trash_export',
    mcpDescription: 'Export the .trash listing as JSON.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' } }, required: [], additionalProperties: false },
    mutating: false, idempotent: true,
    handler: async (c) => {
      const format = c.params.format === undefined || c.params.format === '' ? 'json' : c.params.format;
      if (format !== 'json') throw validationError('format', 'must_be_json');
      const items = await trashLib.scanTrash(H.vaultRootOf(c));
      if (items.length > 5000) {
        throw makeError('PAYLOAD_TOO_LARGE', 'Trash listing exceeds 5000 items.', { details: { limitItems: 5000 }, hint: 'Use trash_list pagination' });
      }
      return { format: 'json', vault: c.vaultId, exportedAt: new Date().toISOString(), total: items.length, items };
    },
  });
}

function registerUiOps() {
  define({
    op: 'ui.active_file', cells: ['O16-R'], rest: { method: 'GET', path: '/ui/active' }, mcp: 'active_file_get_path',
    mutating: false, idempotent: true,
    handler: async (c) => {
      try {
        const res = await H.bridge(c, 'active.getPath', {}, c.config.bridgeTimeoutMs);
        return { path: res && res.path !== undefined ? res.path : null };
      } catch (e) {
        if (isApiError(e) && e.errorCode === 40400) return { path: null };
        throw e;
      }
    },
  });

  define({
    op: 'ui.render', cells: ['O16-R'], rest: { method: 'GET', path: '/vault/{path}' }, mcp: 'ui_render',
    mcpDescription: 'Render a markdown note to HTML using the Obsidian renderer (bridge required).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' } }, required: ['path'], additionalProperties: false },
    mutating: false, idempotent: true, pathScopes: ['path'],
    handler: async (c) => {
      const rel = c.params.path || '';
      H.requireMd(rel);
      const abs = H.absPath(c, rel);
      const st = await H.statOrNull(abs);
      if (!st) throw makeError('NOT_FOUND', `File not found: ${rel}`);
      const markdown = await fs.promises.readFile(abs, 'utf8');
      const res = await H.bridge(c, 'render.markdown', { path: rel, markdown }, 1500);
      if (!res || res.html == null) throw makeError('BRIDGE_OFFLINE', 'Renderer returned no HTML.', { hint: 'Open an Ignis browser tab for this vault' });
      return { path: rel, html: res.html, renderer: 'obsidian' };
    },
  });

  define({
    op: 'ui.open', cells: ['O16-X'], rest: { method: 'POST', path: '/open/{path}' }, mcp: 'open_file',
    mutating: true, mcpDestructiveHint: false, idempotent: false, pathScopes: ['path'],
    handler: async (c) => {
      const rel = c.params.path || '';
      const newLeaf = toBool(c.params.newLeaf, 'newLeaf', false);
      const abs = H.absPath(c, rel);
      const st = await H.statOrNull(abs);
      if (!st) throw makeError('NOT_FOUND', `File not found: ${rel}`);
      await H.bridge(c, 'open', { path: rel, newLeaf }, c.config.bridgeTimeoutMs);
      return { message: 'OK' };
    },
  });
}

function registerAuditOps() {
  define({
    op: 'audit.read', cells: [], ac: 'AC-G4', rest: { method: 'GET', path: '/audit' }, mcp: 'audit_list',
    mcpDescription: 'Read audit log entries (newest first).',
    mcpSchema: { type: 'object', properties: { op: { type: 'string' }, vault: { type: 'string' }, phase: { enum: ['intent', 'result'] }, outcome: { enum: ['attempt', 'ok', 'error'] }, requestId: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, limit: { type: 'integer' }, offset: { type: 'integer' } }, required: [], additionalProperties: false },
    mutating: false, idempotent: true, requiresVault: false, pathScopes: [],
    handler: async (c) => {
      const phase = c.params.phase;
      if (phase !== undefined && !['intent', 'result'].includes(phase)) throw validationError('phase', 'must_be_intent_or_result');
      const outcome = c.params.outcome;
      if (outcome !== undefined && !['attempt', 'ok', 'error'].includes(outcome)) throw validationError('outcome', 'must_be_attempt_ok_or_error');
      const format = c.params.format === undefined || c.params.format === '' ? 'json' : c.params.format;
      if (!['json', 'jsonl'].includes(format)) throw validationError('format', 'must_be_json_or_jsonl');
      const limit = toInt(c.params.limit, 'limit', { min: 1, max: 1000, def: 200 });
      const offset = toInt(c.params.offset, 'offset', { min: 0, def: 0 });
      for (const field of ['from', 'to']) {
        if (c.params[field] !== undefined && Number.isNaN(Date.parse(c.params[field]))) throw validationError(field, 'must_be_rfc3339');
      }
      const result = await c.audit.read({
        op: c.params.op, vault: c.params.vault, phase, outcome, requestId: c.params.requestId,
        from: c.params.from, to: c.params.to, limit, offset,
      });
      if (format === 'jsonl') return { __ndjson: result.items.map((item) => JSON.stringify(item)).join('\n'), __pagination: { total: result.total, limit, offset, hasMore: result.hasMore } };
      return result;
    },
  });
}

function registerCoreOps() {
  registerVaultOps();
  registerFolderOps();
  registerNoteOps();
  registerAttachmentOps();
  registerCommandOps();
  registerTrashOps();
  registerUiOps();
  registerAuditOps();
}

module.exports = { registerCoreOps, runPatch, pickInstruction, validateInstructionBasics, vaultStatsSync, EXCLUDED_LIST_ENTRIES };
