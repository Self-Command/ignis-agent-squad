'use strict';

const fs = require('fs');
const path = require('path');
const { normalizeRelativePath, resolveVaultPath } = require('../vault');
const { makeError } = require('../api-error');

const CONFIG_WHITELIST = Object.freeze(['community-plugins.json', 'core-plugins.json', 'appearance.json', 'types.json']);
const PLUGIN_DATA_RE = /^\.obsidian\/plugins\/([a-z0-9][a-z0-9-_]*)\/data\.json$/;

function isObsidianWhitelisted(rel) {
  if (typeof rel !== 'string' || !rel.startsWith('.obsidian/')) return false;
  const rest = rel.slice('.obsidian/'.length);
  if (CONFIG_WHITELIST.includes(rest)) return true;
  return PLUGIN_DATA_RE.test(rel);
}

// Resolves the backup bucket for a whitelisted .obsidian file, or null for ordinary vault paths.
function backupBucketFor(rel) {
  if (typeof rel !== 'string') return null;
  const rest = rel.startsWith('.obsidian/') ? rel.slice('.obsidian/'.length) : rel;
  if (CONFIG_WHITELIST.includes(rest)) return { kind: 'config', name: rest, segments: ['config', rest] };
  const m = PLUGIN_DATA_RE.exec(rel);
  if (m) return { kind: 'plugin', name: m[1], segments: ['plugins', m[1]] };
  return null;
}

function globToRegex(glob) {
  let out = '^';
  const source = String(glob).replace(/\\/g, '/');
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === '*') {
      if (source[i + 1] === '*') {
        i++;
        if (source[i + 1] === '/') {
          i++;
          out += '(?:.*/)?';
        } else {
          out += '.*';
        }
      } else {
        out += '[^/]*';
      }
    } else if (ch === '?') {
      out += '[^/]';
    } else {
      out += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  out += '$';
  return new RegExp(out);
}

function matchGlob(pattern, value) {
  try {
    return globToRegex(pattern).test(String(value));
  } catch {
    return false;
  }
}

function isInsideTrash(norm) {
  return norm === '.trash' || norm.startsWith('.trash/');
}

function forbiddenReason(norm) {
  if (norm === '.git' || norm.startsWith('.git/')) return 'forbidden_git';
  return null;
}

async function assertNoSymlinkEscape(vaultRoot, rel) {
  if (!vaultRoot) return;
  let realRoot;
  try {
    realRoot = await fs.promises.realpath(vaultRoot);
  } catch {
    return;
  }
  const parts = rel.split('/').filter(Boolean);
  let current = realRoot;
  for (const part of parts) {
    current = path.join(current, part);
    let real;
    try {
      real = await fs.promises.realpath(current);
    } catch (e) {
      if (e.code === 'ENOENT') break; // remaining segments do not exist yet
      return; // unreadable ancestor: do not block reads
    }
    if (real !== realRoot && !real.startsWith(realRoot + path.sep)) {
      throw makeError('PATH_FORBIDDEN', 'Path escapes the vault through a symbolic link.', { details: { reason: 'symlink_escape' } });
    }
  }
}

// Checks one path argument against the full path policy (§3.2).
// scope: 'path' | 'destination' | 'trashPath' | 'pathPrefix'
async function checkPath(rawValue, { opId, scope = 'path', config, vaultRoot, mutating = false } = {}) {
  let norm;
  try {
    norm = normalizeRelativePath(rawValue === undefined || rawValue === null ? '' : String(rawValue));
  } catch (e) {
    throw e; // 40021 PATH_TRAVERSAL_NOT_ALLOWED from normalizeRelativePath
  }
  const isTrashOp = String(opId || '').startsWith('trash.');
  if (scope === 'trashPath') {
    if (!isTrashOp) throw makeError('PATH_FORBIDDEN', 'Only trash operations may address .trash paths.', { details: { reason: 'reserved_trash' } });
    if (!norm.startsWith('.trash/')) {
      throw makeError('PATH_TRAVERSAL_NOT_ALLOWED', 'trashPath must be inside .trash/.', { details: { reason: 'not_in_trash' } });
    }
    return norm;
  }
  const gitReason = forbiddenReason(norm);
  if (gitReason) throw makeError('PATH_FORBIDDEN', 'Access to .git is not allowed.', { details: { reason: gitReason } });
  if (isInsideTrash(norm)) {
    throw makeError('PATH_FORBIDDEN', 'The .trash directory is reserved for trash operations.', { details: { reason: 'reserved_trash' } });
  }
  if (mutating && scope !== 'pathPrefix') {
    await assertNoSymlinkEscape(vaultRoot, norm);
  }
  if (norm === '.obsidian' || norm.startsWith('.obsidian/')) {
    if (scope === 'pathPrefix' || !isObsidianWhitelisted(norm)) {
      throw makeError('PATH_FORBIDDEN', 'This .obsidian path is not in the fork write whitelist.', { details: { reason: 'obsidian_not_whitelisted' } });
    }
  }
  const policy = (config && config.pathPolicy) || {};
  const allow = Array.isArray(policy.allow) ? policy.allow.filter((p) => typeof p === 'string' && p) : [];
  const deny = Array.isArray(policy.deny) ? policy.deny.filter((p) => typeof p === 'string' && p) : [];
  if (allow.length && !allow.some((glob) => matchGlob(glob, norm))) {
    throw makeError('PATH_FORBIDDEN', 'Path is not in pathPolicy.allow.', { details: { reason: 'not_in_allowlist' } });
  }
  if (deny.some((glob) => matchGlob(glob, norm))) {
    throw makeError('PATH_FORBIDDEN', 'Path matches pathPolicy.deny.', { details: { reason: 'deny_list' } });
  }
  return norm;
}

// Resolves a vault-relative path to an absolute path and rejects symlink escapes for writes.
function vaultPath(vaultRoot, rel) {
  return resolveVaultPath(vaultRoot, rel);
}

module.exports = {
  CONFIG_WHITELIST,
  PLUGIN_DATA_RE,
  isObsidianWhitelisted,
  backupBucketFor,
  globToRegex,
  matchGlob,
  checkPath,
  assertNoSymlinkEscape,
  vaultPath,
};
