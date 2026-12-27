'use strict';

const fs = require('fs');
const path = require('path');
const { resolveVaultPath } = require('./vault');
const { makeError } = require('./api-error');

// Best-effort heuristic (contract D-C11): strip `.trash/`, then collapse a trailing
// "<stem> <n><ext>" conflict suffix (n >= 1) on the entry basename.
function deriveOriginalPath(trashPath) {
  const inside = String(trashPath).replace(/^\.trash\//, '');
  const parts = inside.split('/');
  const base = parts[parts.length - 1];
  const m = /^(.*?)(?: (\d+))(\.[^./]+)?$/.exec(base);
  if (m && Number(m[2]) >= 1) {
    parts[parts.length - 1] = `${m[1]}${m[3] || ''}`;
  }
  return parts.join('/');
}

async function dirSize(abs) {
  let total = 0;
  let entries;
  try {
    entries = await fs.promises.readdir(abs, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const child = path.join(abs, entry.name);
    if (entry.isDirectory()) total += await dirSize(child);
    else if (entry.isFile()) {
      try { total += (await fs.promises.stat(child)).size; } catch { /* ignore */ }
    }
  }
  return total;
}

async function scanTrash(vaultRoot) {
  const trashRoot = resolveVaultPath(vaultRoot, '.trash');
  const items = [];
  async function walk(absDir, relDir) {
    let entries;
    try {
      entries = await fs.promises.readdir(absDir, { withFileTypes: true });
    } catch (e) {
      if (e.code === 'ENOENT') return;
      throw e;
    }
    for (const entry of entries) {
      const rel = `${relDir}/${entry.name}`;
      const abs = path.join(absDir, entry.name);
      let st;
      try { st = await fs.promises.stat(abs); } catch { continue; }
      if (entry.isDirectory()) {
        items.push({ trashPath: rel, originalPath: deriveOriginalPath(rel), type: 'folder', size: await dirSize(abs), mtime: st.mtimeMs });
        await walk(abs, rel);
      } else if (entry.isFile()) {
        items.push({ trashPath: rel, originalPath: deriveOriginalPath(rel), type: 'file', size: st.size, mtime: st.mtimeMs });
      }
    }
  }
  await walk(trashRoot, '.trash');
  items.sort((a, b) => a.trashPath.localeCompare(b.trashPath));
  return items;
}

// Moves a vault-relative file or folder into `.trash/<rel>` with the upstream conflict suffix.
async function moveToTrash(vaultRoot, rel) {
  const base = `.trash/${rel}`;
  let trashRel = base;
  let n = 1;
  while (await exists(resolveVaultPath(vaultRoot, trashRel))) {
    const ext = path.posix.extname(base);
    const stem = ext ? base.slice(0, -ext.length) : base;
    trashRel = `${stem} ${n++}${ext}`;
  }
  const srcAbs = resolveVaultPath(vaultRoot, rel);
  const dstAbs = resolveVaultPath(vaultRoot, trashRel);
  await fs.promises.mkdir(path.dirname(dstAbs), { recursive: true });
  await fs.promises.rename(srcAbs, dstAbs);
  return trashRel;
}

async function exists(abs) {
  try {
    await fs.promises.lstat(abs);
    return true;
  } catch (e) {
    if (e.code === 'ENOENT') return false;
    throw e;
  }
}

async function purgeTrashEntry(vaultRoot, trashPath) {
  const abs = resolveVaultPath(vaultRoot, trashPath);
  if (!(await exists(abs))) throw makeError('NOT_FOUND', `Trash entry not found: ${trashPath}`);
  await fs.promises.rm(abs, { recursive: true, force: true });
}

async function topLevelTrashEntries(vaultRoot) {
  const trashRoot = resolveVaultPath(vaultRoot, '.trash');
  let entries;
  try {
    entries = await fs.promises.readdir(trashRoot, { withFileTypes: true });
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
  return entries
    .filter((e) => e.isDirectory() || e.isFile())
    .map((e) => `.trash/${e.name}`)
    .sort((a, b) => a.localeCompare(b));
}

async function restoreTrashEntry(vaultRoot, trashPath, destination, { overwrite = false } = {}) {
  const srcAbs = resolveVaultPath(vaultRoot, trashPath);
  if (!(await exists(srcAbs))) throw makeError('NOT_FOUND', `Trash entry not found: ${trashPath}`);
  const dstAbs = resolveVaultPath(vaultRoot, destination);
  let displacedTo;
  if (await exists(dstAbs)) {
    if (!overwrite) {
      throw makeError('DESTINATION_ALREADY_EXISTS', `Destination already exists: ${destination}`);
    }
    displacedTo = await moveToTrash(vaultRoot, destination);
  }
  await fs.promises.mkdir(path.dirname(dstAbs), { recursive: true });
  await fs.promises.rename(srcAbs, dstAbs);
  return { restoredTo: destination, displacedTo };
}

module.exports = {
  deriveOriginalPath,
  scanTrash,
  moveToTrash,
  purgeTrashEntry,
  topLevelTrashEntries,
  restoreTrashEntry,
};
