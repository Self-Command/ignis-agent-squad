'use strict';

const fs = require('fs');
const path = require('path');
const { backupBucketFor } = require('./policy/paths');
const { atomicWrite, backupIdNow, backupTimeOf } = require('./ops/util');
const { makeError, CODES } = require('./api-error');

function backupsRoot(plugin) {
  return path.join(plugin.ctx.dataDir, 'backups');
}

function bucketDir(plugin, segments) {
  return path.join(backupsRoot(plugin), ...segments);
}

function parseJsonObjectOrThrow(bytes) {
  let parsed;
  try {
    parsed = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw makeError('INVALID_JSON', 'Config content is not valid JSON.');
  }
  return parsed;
}

function createBackup(plugin, segments, rawBytes) {
  const dir = bucketDir(plugin, segments);
  const backupId = backupIdNow();
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${backupId}.json`), rawBytes);
  } catch (e) {
    throw makeError('BACKUP_FAILED', `Could not write backup: ${e.code || e.message}`);
  }
  return backupId;
}

function listBackups(plugin, segments) {
  const dir = bucketDir(plugin, segments);
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
  const items = [];
  for (const name of names) {
    if (!/^[0-9A-Za-z-]+\.json$/.test(name)) continue;
    const backupId = name.slice(0, -'.json'.length);
    let st;
    try {
      st = fs.statSync(path.join(dir, name));
    } catch {
      continue;
    }
    items.push({ backupId, createdAt: backupTimeOf(backupId) || st.mtime.toISOString(), bytes: st.size });
  }
  items.sort((a, b) => b.backupId.localeCompare(a.backupId));
  return items;
}

function readBackup(plugin, segments, backupId) {
  if (typeof backupId !== 'string' || !/^[0-9A-Za-z-]+$/.test(backupId)) {
    throw makeError('VALIDATION_FAILED', 'Invalid backupId.', { details: { field: 'backupId', reason: 'invalid_format' } });
  }
  const file = path.join(bucketDir(plugin, segments), `${backupId}.json`);
  try {
    return fs.readFileSync(file);
  } catch (e) {
    if (e.code === 'ENOENT') throw makeError('NOT_FOUND', `Backup not found: ${backupId}`);
    throw e;
  }
}

// §3.2 config write guard: JSON must parse; old bytes are snapshotted first; write is atomic.
// Returns { backup } where backup is the backupId of the previous bytes, or null when no previous file existed.
function writeGuarded(plugin, absPath, relPath, bytes) {
  parseJsonObjectOrThrow(bytes);
  const bucket = backupBucketFor(relPath);
  if (!bucket) throw makeError('PATH_FORBIDDEN', 'Path is not a whitelisted config path.', { details: { reason: 'obsidian_not_whitelisted' } });
  let backup = null;
  let previous = null;
  try {
    previous = fs.readFileSync(absPath);
  } catch (e) {
    if (e.code !== 'ENOENT') throw makeError('BACKUP_FAILED', `Could not read existing config: ${e.code || e.message}`);
  }
  if (previous) backup = createBackup(plugin, bucket.segments, previous);
  const dir = path.dirname(absPath);
  const tmp = path.join(dir, `.tmp-${require('crypto').randomBytes(8).toString('hex')}`);
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(tmp, bytes);
    fs.renameSync(tmp, absPath);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    throw e;
  }
  return { backup };
}

module.exports = { backupsRoot, bucketDir, createBackup, listBackups, readBackup, parseJsonObjectOrThrow, writeGuarded, CODES };
