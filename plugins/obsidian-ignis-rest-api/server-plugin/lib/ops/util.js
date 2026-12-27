'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ApiError, makeError } = require('../api-error');

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v) && !Buffer.isBuffer(v);
}

function validationError(field, reason) {
  return makeError('VALIDATION_FAILED', undefined, { details: { field, reason } });
}

function toInt(value, field, { min, max, def } = {}) {
  if (value === undefined || value === null || value === '') {
    if (def !== undefined) return def;
    throw validationError(field, 'required');
  }
  let n;
  if (typeof value === 'number') n = value;
  else if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) n = Number(value.trim());
  else throw validationError(field, 'must_be_integer');
  if (!Number.isInteger(n)) throw validationError(field, 'must_be_integer');
  if (min !== undefined && n < min) throw validationError(field, `must_be_at_least_${min}`);
  if (max !== undefined && n > max) throw validationError(field, `must_be_at_most_${max}`);
  return n;
}

function toBool(value, field, def = false) {
  if (value === undefined || value === null || value === '') return def;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    if (value === 'true') return true;
    if (value === 'false') return false;
  }
  throw validationError(field, 'must_be_boolean');
}

function toStr(value, field, { required = false, allowEmpty = true, maxLength } = {}) {
  if (value === undefined || value === null) {
    if (required) throw validationError(field, 'required');
    return '';
  }
  if (typeof value !== 'string') throw validationError(field, 'must_be_string');
  if (!allowEmpty && value.length === 0) throw validationError(field, 'must_not_be_empty');
  if (maxLength !== undefined && value.length > maxLength) throw validationError(field, 'too_long');
  return value;
}

function toStrArray(value, field, { max } = {}) {
  if (!Array.isArray(value)) throw validationError(field, 'must_be_array');
  if (max !== undefined && value.length > max) throw validationError(field, 'too_many_items');
  return value.map((v, i) => {
    if (typeof v !== 'string') throw validationError(`${field}[${i}]`, 'must_be_string');
    return v;
  });
}

function requirePlainObject(value, field) {
  if (!isPlainObject(value)) throw validationError(field, 'must_be_object');
  return value;
}

function paginated(value, pagination) {
  const { total, limit, offset } = pagination;
  return { __paginated: true, value, pagination: { total, limit, offset, hasMore: offset + limit < total } };
}

function isPaginated(v) {
  return Boolean(v && typeof v === 'object' && v.__paginated === true);
}

function raw(buffer, contentType, extra = {}) {
  return { __raw: true, buffer, contentType, ...extra };
}

function isRaw(v) {
  return Boolean(v && typeof v === 'object' && v.__raw === true);
}

function pageOf(all, limit, offset) {
  return { total: all.length, limit, offset, items: all.slice(offset, offset + limit) };
}

async function atomicWrite(absPath, data) {
  const dir = path.dirname(absPath);
  await fs.promises.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `.tmp-${crypto.randomBytes(8).toString('hex')}`);
  try {
    await fs.promises.writeFile(tmp, data);
    await fs.promises.rename(tmp, absPath);
  } catch (e) {
    try { await fs.promises.unlink(tmp); } catch { /* ignore */ }
    throw e;
  }
}

function sha6(value) {
  return crypto.createHash('sha256').update(value).digest('hex').slice(0, 6);
}

function backupIdNow() {
  const now = new Date();
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.(\d{3})Z$/, '$1Z');
  return `${stamp}-${crypto.randomBytes(2).toString('hex')}`;
}

function backupTimeOf(backupId) {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\d{3})Z-/.exec(String(backupId));
  if (!m) return null;
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.${m[7]}Z`;
}

const PREFIX_CODES = [
  [/^\[PLUGIN_NOT_INSTALLED\]/, 'PLUGIN_NOT_INSTALLED'],
  [/^\[PLUGIN_NOT_ENABLED\]/, 'PLUGIN_NOT_ENABLED'],
  [/^\[INVALID_DQL\]/, 'INVALID_DQL'],
  [/^\[UNSUPPORTED\]/, 'PLUGIN_NOT_ENABLED'],
  [/^\[NOT_FOUND\]/, 'NOT_FOUND'],
  [/^\[CONFLICT\]/, 'DESTINATION_ALREADY_EXISTS'],
];

function mapBridgeError(e) {
  if (e instanceof ApiError) return e;
  const message = String((e && e.message) || e || 'Browser RPC failed');
  for (const [rx, codeOrName] of PREFIX_CODES) {
    if (rx.test(message)) {
      const clean = message.replace(rx, '').trim() || undefined;
      if (codeOrName === 'INVALID_DQL') return makeError('VALIDATION_FAILED', clean || 'Dataview query is invalid.', { details: { reason: 'invalid_dql' } });
      return makeError(codeOrName, clean);
    }
  }
  const status = e && e.statusCode;
  if (status === 404) return makeError('NOT_FOUND', message);
  if (status === 409) return makeError('DESTINATION_ALREADY_EXISTS', message);
  if (status === 403) return makeError('PATH_FORBIDDEN', message, { details: { reason: 'bridge_rejected' } });
  if (status === 400) return makeError('VALIDATION_FAILED', message);
  if (status === 503 || status === 504) return makeError('BRIDGE_TIMEOUT', message);
  return makeError('INTERNAL_ERROR', message);
}

async function bridgeCall(plugin, vaultId, method, params, timeoutMs) {
  const rpc = plugin.rpc;
  if (!rpc || !rpc.isOnline(vaultId)) {
    throw makeError('BRIDGE_OFFLINE', undefined, { hint: 'Open an Ignis browser tab for this vault' });
  }
  try {
    return await rpc.call(vaultId, method, params || {}, timeoutMs || plugin.config.bridgeTimeoutMs || 5000);
  } catch (e) {
    throw mapBridgeError(e);
  }
}

async function bridgeTryCall(plugin, vaultId, method, params, timeoutMs) {
  const rpc = plugin.rpc;
  if (!rpc || !rpc.isOnline(vaultId)) return null;
  try {
    return await rpc.call(vaultId, method, params || {}, timeoutMs);
  } catch (e) {
    if (e && e.statusCode === 503 && /No active Ignis browser tab/.test(String(e.message || ''))) return null;
    throw mapBridgeError(e);
  }
}

// Calls a browser RPC but treats only the "tab went away" case as offline (null); real errors propagate.
async function bridgeTry(plugin, vaultId, method, params, timeoutMs) {
  const rpc = plugin.rpc;
  if (!rpc || !rpc.isOnline(vaultId)) return null;
  try {
    return await rpc.call(vaultId, method, params || {}, timeoutMs);
  } catch (e) {
    if (e && e.statusCode === 503 && /No active Ignis browser tab/.test(String(e.message || ''))) return null;
    throw mapBridgeError(e);
  }
}

module.exports = {
  isPlainObject,
  validationError,
  toInt,
  toBool,
  toStr,
  toStrArray,
  requirePlainObject,
  paginated,
  isPaginated,
  raw,
  isRaw,
  pageOf,
  atomicWrite,
  sha6,
  backupIdNow,
  backupTimeOf,
  mapBridgeError,
  bridgeCall,
  bridgeTryCall,
  bridgeTry,
};
