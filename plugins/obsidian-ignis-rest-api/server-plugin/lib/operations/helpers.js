'use strict';

const fs = require('fs');
const path = require('path');
const { resolveVaultPath, walkFiles, readFile, statPath } = require('../vault');
const { makeError, isApiError } = require('../api-error');
const { bridgeTry, bridgeCall, validationError, isPlainObject } = require('../ops/util');
const { lookup, isTextMime } = require('../mime');

function vaultRootOf(c) {
  const root = c.vaultRoot || (c.plugin.ctx.config && typeof c.plugin.ctx.config.getVaultPath === 'function' ? c.plugin.ctx.config.getVaultPath(c.vaultId) : null);
  if (!root) throw makeError('VAULT_NOT_FOUND', `Vault not found: ${c.vaultId}`);
  return root;
}

function absPath(c, rel) {
  return resolveVaultPath(vaultRootOf(c), rel);
}

function requireExt(rel, ext, field = 'path') {
  if (!String(rel || '').toLowerCase().endsWith(ext)) {
    throw validationError(field, `must_end_with_${ext}`);
  }
}

function requireMd(rel) {
  requireExt(rel, '.md');
}

async function statOrNull(abs) {
  try {
    return await fs.promises.stat(abs);
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null;
    throw e;
  }
}

async function readBufferOrNull(abs) {
  try {
    return await fs.promises.readFile(abs);
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'EISDIR') return null;
    throw e;
  }
}

async function readText(abs) {
  return (await fs.promises.readFile(abs)).toString('utf8');
}

function isTextPath(rel) {
  return isTextMime(lookup(rel));
}

// Calls a bridge RPC, returning null when the tab is offline.
function bridgeMaybe(c, method, params, timeoutMs) {
  return bridgeTry(c.plugin, c.vaultId, method, params, timeoutMs);
}

function bridge(c, method, params, timeoutMs) {
  return bridgeCall(c.plugin, c.vaultId, method, params, timeoutMs);
}

async function collectMdFrontmatterKeys(vaultRoot) {
  const keys = new Set();
  const { parseFrontmatter } = require('../markdown-compat');
  for await (const rel of walkFiles(vaultRoot, '', { markdownOnly: true })) {
    let text;
    try {
      text = (await readFile(vaultRoot, rel)).toString('utf8');
    } catch {
      continue;
    }
    if (!text.startsWith('---')) continue;
    try {
      const fm = parseFrontmatter(text);
      for (const key of Object.keys(fm)) keys.add(key);
    } catch {
      // skip notes whose frontmatter cannot be parsed
    }
  }
  return keys;
}

function isPaginationOk(v) {
  return isPlainObject(v);
}

function stripUndefined(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) out[k] = v;
  return out;
}

function bridgeErrorIs(e, name) {
  return isApiError(e) && e.errorCode === require('../api-error').CODES[name];
}

module.exports = {
  vaultRootOf,
  absPath,
  requireExt,
  requireMd,
  statOrNull,
  readBufferOrNull,
  readText,
  isTextPath,
  bridgeMaybe,
  bridge,
  collectMdFrontmatterKeys,
  isPaginationOk,
  stripUndefined,
  bridgeErrorIs,
  statPath,
};
