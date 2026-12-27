'use strict';

const fs = require('fs');
const path = require('path');
const { define } = require('../ops/catalog');
const {
  isPlainObject, validationError, toInt, toBool, toStr, toStrArray, raw, atomicWrite, sha6,
  bridgeCall, mapBridgeError,
} = require('../ops/util');
const { makeError, isApiError } = require('../api-error');
const { normalizeRelativePath, resolveVaultPath, walkFiles } = require('../vault');
const { parseFrontmatter, patchV2, frontmatterBounds, versionOf, TargetNotFoundError } = require('../markdown-compat');
const { extractTags, hierarchyTags } = require('../search');
const { lookup } = require('../mime');
const configGuard = require('../config-guard');
const linkLib = require('../links');
const { validateCanvas } = require('../canvas');
const { parseBasesYaml, viewsOf, unknownPropertyWarnings } = require('../bases');
const H = require('./helpers');
const { runPatch, vaultStatsSync } = require('./core');

// ---------- O5 Property ----------

async function readMd(c, rel) {
  H.requireMd(rel);
  const abs = H.absPath(c, rel);
  const st = await H.statOrNull(abs);
  if (!st) throw makeError('NOT_FOUND', `File not found: ${rel}`);
  if (!st.isFile()) throw validationError('path', 'not_a_file');
  const text = await fs.promises.readFile(abs, 'utf8');
  const frontmatter = parseFrontmatter(text);
  return { abs, text, frontmatter };
}

function assertValueShape(value) {
  if (value === undefined) throw validationError('value', 'required');
  if (value === null) throw validationError('value', 'null_not_allowed');
  const t = typeof value;
  if (!['string', 'number', 'boolean', 'object'].includes(t)) throw validationError('value', 'unsupported_type');
  if (t === 'number' && !Number.isFinite(value)) throw validationError('value', 'must_be_finite_number');
  let jsonBytes;
  try {
    jsonBytes = Buffer.byteLength(JSON.stringify(value), 'utf8');
  } catch {
    throw validationError('value', 'not_json_serializable');
  }
  if (jsonBytes > 64 * 1024) throw validationError('value', 'exceeds_64kib');
}

function readTypesFile(abs) {
  let text;
  try {
    text = fs.readFileSync(abs, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return { exists: false, types: {} };
    throw e;
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw makeError('FILE_OPERATION_FAILED', 'Existing types.json is not valid JSON.', { details: { reason: 'existing_file_invalid' } });
  }
  return { exists: true, types: parsed && isPlainObject(parsed.types) ? parsed.types : {} };
}

function registerPropertyOps() {
  define({
    op: 'property.list', cells: ['O5-R'], rest: { method: 'GET', path: '/properties' }, mcp: 'property_list',
    mcpDescription: 'List frontmatter key/values and property types of a note.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' } }, required: ['path'], additionalProperties: false },
    mutating: false, idempotent: true, pathScopes: ['path'],
    handler: async (c) => {
      const rel = c.params.path || '';
      const { frontmatter } = await readMd(c, rel);
      let types = null;
      try {
        const info = readTypesFile(resolveVaultPath(H.vaultRootOf(c), '.obsidian/types.json'));
        types = info.exists ? info.types : null;
      } catch {
        types = null;
      }
      return { path: rel, properties: frontmatter, keys: Object.keys(frontmatter), types };
    },
  });

  async function setProperty(c, { createOnly }) {
    const rel = c.params.path || '';
    const key = toStr(c.params.key, 'key', { required: true, allowEmpty: false });
    const value = c.params.value;
    assertValueShape(value);
    const { abs, text, frontmatter } = await readMd(c, rel);
    if (c.params.ifMatch !== undefined && c.params.ifMatch !== null && c.params.ifMatch !== '') {
      const actual = versionOf(text);
      if (String(c.params.ifMatch) !== actual) throw makeError('STALE_VERSION', undefined, { details: { expected: String(c.params.ifMatch), actual } });
    }
    const exists = Object.prototype.hasOwnProperty.call(frontmatter, key);
    if (createOnly && exists) {
      throw makeError('CONFLICT', `Frontmatter key already exists: ${key}`, { details: { reason: 'frontmatter_key_collision' } });
    }
    let result;
    try {
      result = patchV2(text, {
        targetType: 'frontmatter',
        target: key,
        operation: 'replace',
        scope: 'content',
        value,
        createTargetIfMissing: true,
      });
    } catch (e) {
      if (e instanceof TargetNotFoundError) throw makeError('TARGET_NOT_FOUND', e.message);
      if (isApiError(e)) throw e;
      throw makeError('PATCH_FAILED', e.message);
    }
    await atomicWrite(abs, result.document);
    return { ok: true, path: rel, key, value, version: versionOf(result.document) };
  }

  define({
    op: 'property.set', cells: ['O5-W', 'O5-E'], rest: { method: 'PUT', path: '/properties' }, mcp: 'property_set',
    mcpDescription: 'Set or update a frontmatter property on a note.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, key: { type: 'string' }, value: {}, ifMatch: { type: 'string' } }, required: ['path', 'key', 'value'], additionalProperties: false },
    mutating: true, idempotent: true, pathScopes: ['path'],
    handler: (c) => setProperty(c, { createOnly: false }),
  });

  define({
    op: 'property.add', cells: ['O5-W'], rest: { method: 'POST', path: '/properties' }, mcp: 'property_add',
    mcpDescription: 'Add a frontmatter property only when the key does not exist (409 on collision).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, key: { type: 'string' }, value: {}, ifMatch: { type: 'string' } }, required: ['path', 'key', 'value'], additionalProperties: false },
    mutating: true, mcpDestructiveHint: false, idempotent: false, pathScopes: ['path'],
    handler: (c) => setProperty(c, { createOnly: true }),
  });

  define({
    op: 'property.delete', cells: ['O5-D'], rest: { method: 'DELETE', path: '/properties' }, mcp: 'property_delete',
    mcpDescription: 'Delete a frontmatter property from a note.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, key: { type: 'string' }, ifMatch: { type: 'string' } }, required: ['path', 'key'], additionalProperties: false },
    mutating: true, mcpDestructiveHint: true, idempotent: true, pathScopes: ['path'],
    handler: async (c) => {
      const rel = c.params.path || '';
      const key = toStr(c.params.key, 'key', { required: true, allowEmpty: false });
      const { abs, text, frontmatter } = await readMd(c, rel);
      const ifMatch = c.params.ifMatch !== undefined ? c.params.ifMatch : c.params.__ifMatchHeader;
      if (ifMatch !== undefined && ifMatch !== null && ifMatch !== '') {
        const actual = versionOf(text);
        if (String(ifMatch) !== actual) throw makeError('STALE_VERSION', undefined, { details: { expected: String(ifMatch), actual } });
      }
      if (!Object.prototype.hasOwnProperty.call(frontmatter, key)) {
        throw makeError('NOT_FOUND', `Frontmatter key not found: ${key}`, { details: { path: rel, key } });
      }
      let result;
      try {
        result = patchV2(text, { targetType: 'frontmatter', target: key, operation: 'delete', scope: 'markerAndContent' });
      } catch (e) {
        if (isApiError(e)) throw e;
        throw makeError('PATCH_FAILED', e.message);
      }
      await atomicWrite(abs, result.document);
      return { ok: true, path: rel, key, deleted: true, version: versionOf(result.document) };
    },
  });

  define({
    op: 'property.types.get', cells: ['O5-X'], rest: { method: 'GET', path: '/properties/types' }, mcp: 'property_types_get',
    mcpDescription: 'Read .obsidian/types.json property type definitions.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' } }, required: [], additionalProperties: false },
    mutating: false, idempotent: true, pathScopes: [],
    handler: async (c) => {
      const abs = resolveVaultPath(H.vaultRootOf(c), '.obsidian/types.json');
      const info = readTypesFile(abs);
      return { types: info.types, exists: info.exists };
    },
  });

  define({
    op: 'property.types.set', cells: ['O5-X'], rest: { method: 'PUT', path: '/properties/types' }, mcp: 'property_types_set',
    mcpDescription: 'Replace .obsidian/types.json property type definitions (backup + needsReload).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, types: { type: 'object' } }, required: ['types'], additionalProperties: false },
    mutating: true, idempotent: true, pathScopes: [],
    handler: async (c) => {
      const types = c.params.types;
      if (!isPlainObject(types)) throw validationError('types', 'must_be_object');
      for (const [k, v] of Object.entries(types)) {
        if (typeof v !== 'string' || !v.trim()) throw validationError(`types.${k}`, 'must_be_non_empty_string');
      }
      const bytes = Buffer.from(`${JSON.stringify({ types }, null, 2)}\n`, 'utf8');
      if (bytes.length > 1024 * 1024) throw makeError('PAYLOAD_TOO_LARGE', 'Body exceeds 1 MiB.', { details: { limitBytes: 1024 * 1024 } });
      const root = H.vaultRootOf(c);
      const rel = '.obsidian/types.json';
      const { backup } = configGuard.writeGuarded(c.plugin, resolveVaultPath(root, rel), rel, bytes);
      return { ok: true, types, backup, needsReload: true };
    },
  });
}

// ---------- O6 Tag ----------

const TAG_RX = /^[\p{L}\p{N}_][\p{L}\p{N}_/-]*$/u;

function normalizeTag(raw) {
  if (typeof raw !== 'string') throw makeError('INVALID_NAME', 'Tag must be a string.', { details: { kind: 'tag' } });
  let tag = raw.trim().replace(/^#/, '');
  if (!tag || !TAG_RX.test(tag) || /^\d+$/.test(tag)) {
    throw makeError('INVALID_NAME', `Invalid tag: ${raw}`, { details: { kind: 'tag' } });
  }
  return tag;
}

function normalizeTagList(value) {
  const list = toStrArray(value, 'tags', { max: 100 });
  if (!list.length) throw validationError('tags', 'must_not_be_empty');
  return list.map(normalizeTag);
}

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function bodySegments(text) {
  // Splits into fenced-code and non-code segments (line based).
  const lines = text.split('\n');
  const segments = [];
  let buffer = [];
  let inFence = false;
  let fenceMarker = null;
  const flush = (code) => {
    if (buffer.length) segments.push({ text: buffer.join('\n'), code });
    buffer = [];
  };
  for (const line of lines) {
    const m = /^\s*(```+|~~~+)/.exec(line);
    if (m) {
      if (!inFence) {
        flush(false);
        inFence = true;
        fenceMarker = m[1][0];
        buffer.push(line);
      } else if (m[1][0] === fenceMarker) {
        buffer.push(line);
        flush(true);
        inFence = false;
        fenceMarker = null;
      } else {
        buffer.push(line);
      }
      continue;
    }
    buffer.push(line);
  }
  flush(inFence);
  return segments;
}

function splitInlineCode(segment) {
  return segment.split(/(`+[^`]*`+)/).map((part, i) => ({ text: part, code: i % 2 === 1 }));
}

function inlineHasTag(body, tag) {
  const rx = new RegExp(`(^|[\\s(\\[{:;,])#${escapeRegex(tag)}(?=$|[\\s)\\]}.,;:!?]|$)`, 'u');
  for (const seg of bodySegments(body)) {
    if (seg.code) continue;
    for (const part of splitInlineCode(seg.text)) {
      if (part.code) continue;
      if (rx.test(part.text)) return true;
    }
  }
  return false;
}

function inlineRemoveTag(body, tag) {
  const rx = new RegExp(`(^|[\\s(\\[{:;,])(#${escapeRegex(tag)})(?=$|[\\s)\\]}.,;:!?]|$)`, 'gu');
  let removed = 0;
  const transform = (text) => text.replace(rx, (full, sep, tagPart) => {
    removed++;
    if (sep === '' || sep === '\n' || sep === '\r') return sep;
    return sep === ' ' ? '' : sep;
  });
  const segments = bodySegments(body);
  const out = segments.map((seg) => {
    if (seg.code) return seg.text;
    return splitInlineCode(seg.text).map((part) => (part.code ? part.text : transform(part.text))).join('');
  }).join('\n');
  return { text: out, removed };
}

function inlineAppendTag(body, tag) {
  const line = `#${tag}`;
  if (!body) return `${line}\n`;
  if (body.endsWith('\n')) return `${body}${line}\n`;
  return `${body}\n${line}\n`;
}

function splitDoc(text) {
  const bounds = frontmatterBounds(text);
  if (!bounds) return { fm: '', body: text };
  return { fm: text.slice(0, bounds.end), body: text.slice(bounds.end) };
}

function fmTagInfo(frontmatter) {
  if (Object.prototype.hasOwnProperty.call(frontmatter, 'tags')) {
    const raw = frontmatter.tags;
    const list = Array.isArray(raw) ? raw.map((v) => String(v).replace(/^#/, '').trim()).filter(Boolean)
      : typeof raw === 'string' ? raw.split(/[ ,]+/).map((v) => v.replace(/^#/, '').trim()).filter(Boolean) : [];
    return { key: 'tags', list, isString: typeof raw === 'string', isArray: Array.isArray(raw) };
  }
  if (Object.prototype.hasOwnProperty.call(frontmatter, 'tag')) {
    const raw = frontmatter.tag;
    const list = Array.isArray(raw) ? raw.map((v) => String(v).replace(/^#/, '').trim()).filter(Boolean)
      : typeof raw === 'string' ? raw.split(/[ ,]+/).map((v) => v.replace(/^#/, '').trim()).filter(Boolean) : [];
    return { key: 'tag', list, isString: typeof raw === 'string', isArray: Array.isArray(raw) };
  }
  return { key: null, list: [], isString: false, isArray: false };
}

function setFmTags(text, info, newList) {
  const value = info.key && info.isString ? newList.join(', ') : newList;
  if (info.key === null) {
    if (!newList.length) return text;
    return patchV2(text, { targetType: 'frontmatter', target: 'tags', operation: 'replace', scope: 'content', value: newList, createTargetIfMissing: true }).document;
  }
  return patchV2(text, { targetType: 'frontmatter', target: info.key, operation: 'replace', scope: 'content', value }).document;
}

function registerTagOps() {
  define({
    op: 'tag.list', cells: ['O6-R'], rest: { method: 'GET', path: '/tags/' }, mcp: 'tag_list',
    mutating: false, idempotent: true,
    handler: async (c) => {
      const limit = toInt(c.params.limit, 'limit', { min: 1, max: 5000, def: 1000 });
      const offset = toInt(c.params.offset, 'offset', { min: 0, def: 0 });
      const tags = await c.plugin.service.tags(c.vaultId);
      const all = Array.isArray(tags) ? tags : [];
      return require('../ops/util').paginated({ tags: all.slice(offset, offset + limit) }, { total: all.length, limit, offset });
    },
  });

  async function mutateTags(c, mode) {
    const rel = c.params.path || '';
    const position = c.params.position === undefined || c.params.position === '' ? 'both' : c.params.position;
    if (!['frontmatter', 'inline', 'both'].includes(position)) throw validationError('position', 'must_be_frontmatter_inline_or_both');
    const tags = normalizeTagList(c.params.tags);
    const { abs, text } = await readMd(c, rel);
    const { frontmatter } = { frontmatter: parseFrontmatter(text) };
    const info = fmTagInfo(frontmatter);
    const { fm, body } = splitDoc(text);
    const changed = [];
    const unchangedOrAbsent = [];
    let newFm = fm;
    let newBody = body;
    let fmChanged = false;

    if (mode === 'add') {
      const wantFm = position === 'frontmatter' || position === 'both';
      const wantInline = position === 'inline';
      const fmHas = (tag) => info.list.includes(tag);
      if (wantFm) {
        let list = info.list.slice();
        for (const tag of tags) {
          const present = position === 'both' ? (fmHas(tag) || inlineHasTag(body, tag)) : fmHas(tag);
          if (present) { unchangedOrAbsent.push(tag); continue; }
          list.push(tag);
          changed.push(tag);
        }
        if (list.length !== info.list.length) {
          newFm = setFmTags(fm + body, info, list);
          // when frontmatter was replaced, split again to keep body untouched
          const split = splitDoc(newFm);
          newFm = split.fm;
          newBody = split.body;
          fmChanged = true;
        }
      }
      if (wantInline) {
        for (const tag of tags) {
          if (inlineHasTag(newBody, tag)) { unchangedOrAbsent.push(tag); continue; }
          newBody = inlineAppendTag(newBody, tag);
          changed.push(tag);
        }
      }
      const finalText = fmChanged ? newFm + newBody : fm + newBody;
      if (changed.length) await atomicWrite(abs, finalText);
      const finalFm = parseFrontmatter(finalText);
      return { ok: true, path: rel, position, changed, unchanged: unchangedOrAbsent, tags: [...new Set(extractTags(finalText, finalFm))] };
    }

    // remove
    const wantFm = position === 'frontmatter' || position === 'both';
    const wantInline = position === 'inline' || position === 'both';
    let fmChangedRem = false;
    if (wantFm) {
      const list = info.list.slice();
      let removedAny = false;
      for (const tag of tags) {
        const idx = list.indexOf(tag);
        if (idx >= 0) { list.splice(idx, 1); removedAny = true; changed.push(tag); } else unchangedOrAbsent.push(tag);
      }
      if (removedAny) {
        newFm = setFmTags(fm + body, info, list);
        const split = splitDoc(newFm);
        newFm = split.fm;
        if (!wantInline) newBody = split.body;
        fmChangedRem = true;
      }
    }
    if (wantInline) {
      // do not touch frontmatter body; strip leading newline handling by processing body only
      let bodyToEdit = fmChangedRem ? splitDoc(newFm + body).body : body;
      for (const tag of tags) {
        const res = inlineRemoveTag(bodyToEdit, tag);
        if (res.removed > 0) {
          bodyToEdit = res.text;
          if (!changed.includes(tag)) changed.push(tag);
        } else if (!wantFm) unchangedOrAbsent.push(tag);
        else if (!changed.includes(tag) && !unchangedOrAbsent.includes(tag)) unchangedOrAbsent.push(tag);
      }
      newBody = bodyToEdit;
      if (fmChangedRem) {
        newFm = splitDoc(newFm).fm;
      }
    }
    const finalText = fmChangedRem ? newFm + newBody : fm + newBody;
    if (changed.length) await atomicWrite(abs, finalText);
    const finalFm = parseFrontmatter(finalText);
    const dedupChanged = [...new Set(changed)];
    const dedupAbsent = [...new Set(unchangedOrAbsent)].filter((t) => !dedupChanged.includes(t));
    return { ok: true, path: rel, position, changed: dedupChanged, absent: dedupAbsent, tags: [...new Set(extractTags(finalText, finalFm))] };
  }

  define({
    op: 'tag.add', cells: ['O6-W'], rest: { method: 'POST', path: '/tags' }, mcp: 'tag_add',
    mcpDescription: 'Add tags to a note (frontmatter / inline / both; idempotent).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, position: { enum: ['frontmatter', 'inline', 'both'] } }, required: ['path', 'tags'], additionalProperties: false },
    mutating: true, mcpDestructiveHint: false, idempotent: true, pathScopes: ['path'],
    handler: (c) => mutateTags(c, 'add'),
  });

  define({
    op: 'tag.remove', cells: ['O6-D', 'O6-W'], rest: { method: 'POST', path: '/tags/remove' }, mcp: 'tag_remove',
    mcpDescription: 'Remove tags from a note (frontmatter / inline / both; idempotent).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, position: { enum: ['frontmatter', 'inline', 'both'] } }, required: ['path', 'tags'], additionalProperties: false },
    mutating: true, mcpDestructiveHint: false, idempotent: true, pathScopes: ['path'],
    handler: (c) => mutateTags(c, 'remove'),
  });

  define({
    op: 'tag.export', cells: ['O6-E'], rest: { method: 'GET', path: '/tags/export' }, mcp: 'tag_export',
    mcpDescription: 'Export tag statistics as JSON or CSV.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, format: { enum: ['json', 'csv'] } }, required: [], additionalProperties: false },
    mutating: false, idempotent: true,
    handler: async (c) => {
      const format = c.params.format === undefined || c.params.format === '' ? 'json' : c.params.format;
      if (!['json', 'csv'].includes(format)) throw validationError('format', 'must_be_json_or_csv');
      const tags = await c.plugin.service.tags(c.vaultId);
      const all = Array.isArray(tags) ? tags : [];
      if (all.length > 10000) {
        throw makeError('PAYLOAD_TOO_LARGE', 'Tag export exceeds 10000 tags.', { details: { limitItems: 10000 }, hint: 'Use tag_list pagination' });
      }
      if (format === 'json') return { format: 'json', tags: all, exportedAt: new Date().toISOString() };
      const esc = (v) => {
        const s = String(v);
        return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const lines = ['name,count', ...all.map((t) => `${esc(t.name)},${t.count}`)];
      return { format: 'csv', content: `${lines.join('\n')}\n`, rowCount: all.length, __vault: c.vaultId };
    },
  });
}

// ---------- O7 Link / Graph ----------

function registerGraphOps() {
  define({
    op: 'link.list', cells: ['O7-R'], rest: { method: 'GET', path: '/graph/links' }, mcp: 'link_list',
    mcpDescription: 'Read links, backlinks, and unresolved links for a note.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' } }, required: ['path'], additionalProperties: false },
    mutating: false, idempotent: true, pathScopes: ['path'],
    handler: async (c) => {
      const rel = c.params.path || '';
      H.requireMd(rel);
      const abs = H.absPath(c, rel);
      const st = await H.statOrNull(abs);
      if (!st) throw makeError('NOT_FOUND', `File not found: ${rel}`);
      const meta = await c.plugin.service.metadata(c.vaultId, rel, { includeContent: false });
      return { path: rel, links: meta.links || [], backlinks: meta.backlinks || [], unresolvedLinks: meta.unresolvedLinks || [] };
    },
  });

  define({
    op: 'graph.query', cells: ['O7-Q'], rest: { method: 'POST', path: '/graph/query' }, mcp: 'graph_query',
    mcpDescription: 'Traverse the vault link graph (neighbors, traverse, path, statistics, tag-traverse).',
    mcpSchema: {
      type: 'object',
      properties: {
        vault: { type: 'string' }, mode: { enum: ['neighbors', 'traverse', 'path', 'statistics', 'tag-traverse'] },
        path: { type: 'string' }, start: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' },
        tag: { type: 'string' }, depth: { type: 'integer' }, direction: { enum: ['both', 'in', 'out'] }, maxDepth: { type: 'integer' }, limit: { type: 'integer' },
      },
      required: ['mode'],
      additionalProperties: false,
    },
    mutating: false, idempotent: true, pathScopes: [],
    handler: async (c) => {
      const mode = c.params.mode;
      if (!['neighbors', 'traverse', 'path', 'statistics', 'tag-traverse'].includes(mode)) throw validationError('mode', 'unknown_mode');
      const root = H.vaultRootOf(c);
      const { notes } = await linkLib.loadNotes(root);
      const adj = linkLib.buildAdjacency(notes);
      const known = new Set(notes.map((n) => n.path));
      const normNote = (raw, field) => {
        let p;
        try { p = normalizeRelativePath(String(raw || '')); } catch (e) { throw e; }
        if (!p) throw validationError(field, 'required');
        return p;
      };
      const direction = c.params.direction === undefined ? 'both' : c.params.direction;
      if (!['both', 'in', 'out'].includes(direction)) throw validationError('direction', 'must_be_both_in_or_out');
      if (mode === 'neighbors') {
        const p = normNote(c.params.path, 'path');
        if (!known.has(p)) throw makeError('NOT_FOUND', `Note not found: ${p}`);
        const depth = toInt(c.params.depth, 'depth', { min: 1, max: 3, def: 1 });
        const { dist, order } = linkLib.bfs(adj, p, depth, direction);
        const nodeSet = new Set(order);
        return {
          mode, root: p,
          nodes: order.map((n) => ({ path: n, distance: dist.get(n) })),
          edges: linkLib.edgesAmong(adj, nodeSet, direction),
        };
      }
      if (mode === 'traverse') {
        const start = normNote(c.params.start, 'start');
        if (!known.has(start)) throw makeError('NOT_FOUND', `Note not found: ${start}`);
        const depth = toInt(c.params.depth, 'depth', { min: 1, max: 6, def: 2 });
        const limit = toInt(c.params.limit, 'limit', { min: 1, max: 5000, def: 500 });
        const { dist, order, depthCut } = linkLib.bfs(adj, start, depth, direction);
        const included = order.slice(0, limit);
        const nodeSet = new Set(included);
        return {
          mode, start,
          nodes: included.map((n) => ({ path: n, distance: dist.get(n) })),
          edges: linkLib.edgesAmong(adj, nodeSet, direction),
          total: order.length,
          truncated: order.length > limit || depthCut,
        };
      }
      if (mode === 'path') {
        const from = normNote(c.params.from, 'from');
        const to = normNote(c.params.to, 'to');
        if (!known.has(from)) throw makeError('NOT_FOUND', `Note not found: ${from}`);
        if (!known.has(to)) throw makeError('NOT_FOUND', `Note not found: ${to}`);
        const maxDepth = toInt(c.params.maxDepth, 'maxDepth', { min: 1, max: 6, def: 4 });
        const foundPath = linkLib.shortestPath(adj, from, to, maxDepth);
        return { mode, from, to, found: foundPath.length > 0, path: foundPath };
      }
      if (mode === 'statistics') {
        const incoming = new Map();
        for (const n of notes) for (const target of n.links) incoming.set(target, (incoming.get(target) || 0) + 1);
        let links = 0;
        let unresolvedLinks = 0;
        let orphanNotes = 0;
        for (const n of notes) {
          links += n.links.length;
          unresolvedLinks += n.rawUnresolved.length;
          if (n.links.length === 0 && !(incoming.get(n.path) > 0)) orphanNotes++;
        }
        const topBacklinked = [...incoming.entries()]
          .map(([p, count]) => ({ path: p, count }))
          .sort((a, b) => b.count - a.count || a.path.localeCompare(b.path))
          .slice(0, 10);
        return { mode, notes: notes.length, links, unresolvedLinks, orphanNotes, topBacklinked };
      }
      // tag-traverse
      const tag = String(c.params.tag || '').replace(/^#/, '');
      if (!tag) throw validationError('tag', 'required');
      const depth = toInt(c.params.depth, 'depth', { min: 1, max: 3, def: 1 });
      const seed = new Set(notes.filter((n) => linkLib.noteTagsOf(n.text).includes(tag)).map((n) => n.path));
      const reached = new Set(seed);
      let frontier = [...seed];
      for (let d = 1; d < depth; d++) {
        const next = [];
        for (const node of frontier) {
          for (const neighbor of linkLib.neighborsOf(adj, node, 'both')) {
            if (!reached.has(neighbor)) { reached.add(neighbor); next.push(neighbor); }
          }
        }
        frontier = next;
        if (!frontier.length) break;
      }
      return { mode, tag, notes: [...reached].sort(), edges: linkLib.edgesAmong(adj, reached, 'both') };
    },
  });

  define({
    op: 'link.broken', cells: ['O7-E'], rest: { method: 'GET', path: '/graph/broken-links' }, mcp: 'link_broken',
    mcpDescription: 'List unresolved links across the vault.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, pathPrefix: { type: 'string' }, limit: { type: 'integer' }, offset: { type: 'integer' } }, required: [], additionalProperties: false },
    mutating: false, idempotent: true, pathScopes: ['pathPrefix'],
    handler: async (c) => {
      const limit = toInt(c.params.limit, 'limit', { min: 1, max: 5000, def: 500 });
      const offset = toInt(c.params.offset, 'offset', { min: 0, def: 0 });
      const prefix = String(c.params.pathPrefix || '').replace(/^\/+|\/+$/g, '');
      const root = H.vaultRootOf(c);
      const { notes } = await linkLib.loadNotes(root);
      const items = [];
      const seen = new Set();
      for (const note of notes) {
        if (prefix && !(note.path === prefix || note.path.startsWith(`${prefix}/`))) continue;
        for (const raw of note.rawUnresolved) {
          const key = `${note.path}::${raw}`;
          if (seen.has(key)) continue;
          seen.add(key);
          items.push({ source: note.path, target: raw });
        }
      }
      items.sort((a, b) => a.source.localeCompare(b.source) || String(a.target).localeCompare(String(b.target)));
      const page = items.slice(offset, offset + limit);
      return { items: page, total: items.length, limit, offset, hasMore: offset + limit < items.length };
    },
  });
}

// ---------- O8 Canvas ----------

function registerCanvasOps() {
  define({
    op: 'canvas.read', cells: ['O8-R'], rest: { method: 'GET', path: '/canvas' }, mcp: 'canvas_read',
    mcpDescription: 'Read a .canvas file as raw JSON text.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' } }, required: ['path'], additionalProperties: false },
    mutating: false, idempotent: true, pathScopes: ['path'],
    handler: async (c) => {
      const rel = c.params.path || '';
      H.requireExt(rel, '.canvas');
      const abs = H.absPath(c, rel);
      const st = await H.statOrNull(abs);
      if (!st) throw makeError('NOT_FOUND', `File not found: ${rel}`);
      if (st.size > 5 * 1024 * 1024) throw makeError('PAYLOAD_TOO_LARGE', 'Canvas file exceeds 5 MiB.', { details: { limitBytes: 5 * 1024 * 1024 } });
      const content = await fs.promises.readFile(abs, 'utf8');
      return { path: rel, content, stat: { ctime: st.ctimeMs, mtime: st.mtimeMs, size: st.size } };
    },
  });

  define({
    op: 'canvas.write', cells: ['O8-W'], rest: { method: 'PUT', path: '/canvas' }, mcp: 'canvas_write',
    mcpDescription: 'Create or overwrite a .canvas file (JSON object validated, not overwritten on parse failure).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, content: { type: 'object' } }, required: ['path', 'content'], additionalProperties: false },
    mutating: true, idempotent: true, pathScopes: ['path'],
    handler: async (c) => {
      const rel = c.params.path || '';
      H.requireExt(rel, '.canvas');
      let buffer;
      if (c.params.content !== undefined) {
        if (!isPlainObject(c.params.content)) throw makeError('INVALID_JSON', 'Canvas content must be a JSON object.');
        buffer = Buffer.from(`${JSON.stringify(c.params.content, null, 2)}\n`, 'utf8');
      } else if (Buffer.isBuffer(c.params.body)) {
        let parsed;
        try { parsed = JSON.parse(c.params.body.toString('utf8')); } catch { throw makeError('INVALID_JSON', 'Canvas body is not valid JSON.'); }
        if (!isPlainObject(parsed)) throw makeError('INVALID_JSON', 'Canvas document must be a JSON object.');
        buffer = c.params.body;
      } else if (typeof c.params.body === 'string') {
        let parsed;
        try { parsed = JSON.parse(c.params.body); } catch { throw makeError('INVALID_JSON', 'Canvas body is not valid JSON.'); }
        if (!isPlainObject(parsed)) throw makeError('INVALID_JSON', 'Canvas document must be a JSON object.');
        buffer = Buffer.from(c.params.body, 'utf8');
      } else {
        throw makeError('INVALID_JSON', 'Canvas JSON body is required.');
      }
      if (buffer.length > 5 * 1024 * 1024) throw makeError('PAYLOAD_TOO_LARGE', 'Canvas body exceeds 5 MiB.', { details: { limitBytes: 5 * 1024 * 1024 } });
      const abs = H.absPath(c, rel);
      await atomicWrite(abs, buffer);
      return { ok: true, path: rel, bytes: buffer.length, version: sha6(buffer) };
    },
  });

  define({
    op: 'canvas.validate', cells: ['O8-E'], rest: { method: 'POST', path: '/canvas/validate' }, mcp: 'canvas_validate',
    mcpDescription: 'Validate a JSON Canvas document structurally (by path or inline content).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, content: {} }, required: [], additionalProperties: false },
    mutating: false, idempotent: true, pathScopes: ['path'],
    handler: async (c) => {
      const hasPath = c.params.path !== undefined && c.params.path !== null && c.params.path !== '';
      const hasContent = c.params.content !== undefined && c.params.content !== null;
      if (hasPath === hasContent) throw validationError('path', 'provide_either_path_or_content');
      let doc;
      if (hasContent) {
        if (typeof c.params.content === 'string') {
          try { doc = JSON.parse(c.params.content); } catch { throw makeError('INVALID_JSON', 'Canvas content is not valid JSON.'); }
        } else if (typeof c.params.content === 'object') doc = c.params.content;
        else throw makeError('INVALID_JSON', 'Canvas content must be a JSON object or JSON string.');
      } else {
        H.requireExt(c.params.path, '.canvas');
        const abs = H.absPath(c, c.params.path);
        const st = await H.statOrNull(abs);
        if (!st) throw makeError('NOT_FOUND', `File not found: ${c.params.path}`);
        try { doc = JSON.parse(await fs.promises.readFile(abs, 'utf8')); } catch { throw makeError('INVALID_JSON', 'Canvas file is not valid JSON.'); }
      }
      return validateCanvas(doc);
    },
  });
}

// ---------- O9 Base ----------

function parseBaseText(text) {
  try {
    const parsed = parseBasesYaml(text);
    return { valid: true, parsed: parsed && typeof parsed === 'object' ? parsed : {}, parseError: null };
  } catch (e) {
    return { valid: false, parsed: null, parseError: e.message };
  }
}

function registerBaseOps() {
  define({
    op: 'base.list', cells: ['O9-R'], rest: { method: 'GET', path: '/bases' }, mcp: 'base_list',
    mcpDescription: 'List .base files with parsed view names.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, limit: { type: 'integer' }, offset: { type: 'integer' } }, required: [], additionalProperties: false },
    mutating: false, idempotent: true,
    handler: async (c) => {
      const limit = toInt(c.params.limit, 'limit', { min: 1, max: 500, def: 100 });
      const offset = toInt(c.params.offset, 'offset', { min: 0, def: 0 });
      const root = H.vaultRootOf(c);
      const paths = [];
      for await (const rel of walkFiles(root, '', {})) if (/\.base$/i.test(rel)) paths.push(rel);
      paths.sort((a, b) => a.localeCompare(b));
      const items = [];
      for (const rel of paths) {
        let text = '';
        try { text = await fs.promises.readFile(resolveVaultPath(root, rel), 'utf8'); } catch { /* ignore */ }
        const info = parseBaseText(text);
        const item = { path: rel, name: path.posix.basename(rel), views: info.valid ? viewsOf(info.parsed) : [], valid: info.valid };
        if (!info.valid) item.parseError = info.parseError;
        items.push(item);
      }
      const page = items.slice(offset, offset + limit);
      return { items: page, total: items.length, limit, offset, hasMore: offset + limit < items.length };
    },
  });

  define({
    op: 'base.read', cells: ['O9-R'], rest: { method: 'GET', path: '/base' }, mcp: 'base_read',
    mcpDescription: 'Read and parse a .base YAML file.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' } }, required: ['path'], additionalProperties: false },
    mutating: false, idempotent: true, pathScopes: ['path'],
    handler: async (c) => {
      const rel = c.params.path || '';
      H.requireExt(rel, '.base');
      const abs = H.absPath(c, rel);
      const st = await H.statOrNull(abs);
      if (!st) throw makeError('NOT_FOUND', `File not found: ${rel}`);
      if (st.size > 1024 * 1024) throw makeError('PAYLOAD_TOO_LARGE', 'Base file exceeds 1 MiB.', { details: { limitBytes: 1024 * 1024 } });
      const rawText = await fs.promises.readFile(abs, 'utf8');
      const info = parseBaseText(rawText);
      return {
        path: rel,
        raw: rawText,
        parsed: info.parsed,
        views: info.valid ? viewsOf(info.parsed) : [],
        valid: info.valid,
        warnings: [],
        stat: { ctime: st.ctimeMs, mtime: st.mtimeMs, size: st.size },
      };
    },
  });

  async function resolveView(c, parsed) {
    const views = viewsOf(parsed);
    if (c.params.view !== undefined && c.params.view !== null && c.params.view !== '') {
      if (!views.some((v) => v.name === c.params.view)) throw makeError('NOT_FOUND', `Base view not found: ${c.params.view}`, { details: { view: c.params.view } });
      return c.params.view;
    }
    if (!views.length) throw makeError('NOT_FOUND', 'Base file defines no views.', { details: { view: null } });
    return views[0].name;
  }

  define({
    op: 'base.query', cells: ['O9-Q'], rest: { method: 'POST', path: '/base/query' }, mcp: 'base_query',
    mcpDescription: 'Query one view of a .base file through the Obsidian Bases runtime (bridge required).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, view: { type: 'string' }, limit: { type: 'integer' }, offset: { type: 'integer' } }, required: ['path'], additionalProperties: false },
    mutating: false, idempotent: true, pathScopes: ['path'],
    handler: async (c) => {
      const rel = c.params.path || '';
      H.requireExt(rel, '.base');
      const abs = H.absPath(c, rel);
      const st = await H.statOrNull(abs);
      if (!st) throw makeError('NOT_FOUND', `File not found: ${rel}`);
      const text = await fs.promises.readFile(abs, 'utf8');
      const info = parseBaseText(text);
      if (!info.valid) throw makeError('INVALID_YAML', `Base YAML is not valid: ${info.parseError}`);
      const view = await resolveView(c, info.parsed);
      const limit = toInt(c.params.limit, 'limit', { min: 1, max: 1000, def: 100 });
      const offset = toInt(c.params.offset, 'offset', { min: 0, def: 0 });
      const res = await H.bridge(c, 'bases.query', { path: rel, view, limit, offset }, 10000);
      const rows = Array.isArray(res && res.rows) ? res.rows : [];
      const columns = Array.isArray(res && res.columns) ? res.columns : [];
      const total = res && Number.isInteger(res.total) ? res.total : null;
      const hasMore = total !== null ? offset + limit < total : (res && typeof res.hasMore === 'boolean' ? res.hasMore : rows.length === limit);
      return { path: rel, view, columns, rows, total, limit, offset, hasMore };
    },
  });

  define({
    op: 'base.create', cells: ['O9-W'], rest: { method: 'POST', path: '/bases' }, mcp: 'base_create',
    mcpDescription: 'Create a .base file from YAML (validated, unknown property warnings).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, content: { type: 'string' }, overwrite: { type: 'boolean' } }, required: ['path', 'content'], additionalProperties: false },
    mutating: true, idempotent: false, pathScopes: ['path'],
    handler: async (c) => {
      const rel = c.params.path || '';
      H.requireExt(rel, '.base');
      const content = toStr(c.params.content, 'content', { required: true });
      const overwrite = toBool(c.params.overwrite, 'overwrite', false);
      let parsed;
      try {
        parsed = parseBasesYaml(content);
      } catch (e) {
        throw makeError('INVALID_YAML', `YAML content is not valid: ${e.message}`);
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw makeError('INVALID_YAML', 'Base document must be a YAML mapping.');
      if (Buffer.byteLength(content, 'utf8') > 1024 * 1024) throw makeError('PAYLOAD_TOO_LARGE', 'Base content exceeds 1 MiB.', { details: { limitBytes: 1024 * 1024 } });
      const root = H.vaultRootOf(c);
      const abs = resolveVaultPath(root, rel);
      const st = await H.statOrNull(abs);
      if (st && !overwrite) throw makeError('DESTINATION_ALREADY_EXISTS', `Base file already exists: ${rel}`);
      await atomicWrite(abs, content);
      const knownKeys = await H.collectMdFrontmatterKeys(root);
      const warnings = unknownPropertyWarnings(parsed, knownKeys);
      return { ok: true, path: rel, views: viewsOf(parsed), warnings, created: !st };
    },
  });

  function csvEscape(v) {
    if (v === null || v === undefined) return '';
    const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  define({
    op: 'base.export', cells: ['O9-E'], rest: { method: 'GET', path: '/base/export' }, mcp: 'base_export',
    mcpDescription: 'Export a base view as CSV, JSON, or Markdown (bridge required).',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, view: { type: 'string' }, format: { enum: ['csv', 'json', 'markdown'] }, limit: { type: 'integer' }, offset: { type: 'integer' } }, required: ['path'], additionalProperties: false },
    mutating: false, idempotent: true, pathScopes: ['path'],
    handler: async (c) => {
      const rel = c.params.path || '';
      H.requireExt(rel, '.base');
      const abs = H.absPath(c, rel);
      const st = await H.statOrNull(abs);
      if (!st) throw makeError('NOT_FOUND', `File not found: ${rel}`);
      const format = c.params.format === undefined || c.params.format === '' ? 'csv' : c.params.format;
      if (!['csv', 'json', 'markdown'].includes(format)) throw validationError('format', 'must_be_csv_json_or_markdown');
      const limit = toInt(c.params.limit, 'limit', { min: 1, max: 20000, def: 5000 });
      const offset = toInt(c.params.offset, 'offset', { min: 0, def: 0 });
      const text = await fs.promises.readFile(abs, 'utf8');
      const info = parseBaseText(text);
      if (!info.valid) throw makeError('INVALID_YAML', `Base YAML is not valid: ${info.parseError}`);
      const view = await resolveView(c, info.parsed);
      const res = await H.bridge(c, 'bases.query', { path: rel, view, limit, offset }, 20000);
      const rows = Array.isArray(res && res.rows) ? res.rows : [];
      const columns = Array.isArray(res && res.columns) ? res.columns : [];
      const total = res && Number.isInteger(res.total) ? res.total : null;
      const truncated = res && typeof res.truncated === 'boolean' ? res.truncated : (total !== null ? offset + rows.length < total : rows.length >= limit);
      const rowCount = rows.length;
      const labels = columns.map((col) => (typeof col === 'string' ? col : (col && (col.label || col.key)) || ''));
      const keys = columns.map((col) => (typeof col === 'string' ? col : (col && col.key) || ''));
      let content;
      if (format === 'csv') {
        const lines = [labels.map(csvEscape).join(',')];
        for (const row of rows) lines.push(keys.map((k) => csvEscape(row ? row[k] : '')).join(','));
        content = `${lines.join('\n')}\n`;
      } else if (format === 'markdown') {
        const header = `| ${labels.join(' | ')} |`;
        const sep = `| ${labels.map(() => '---').join(' | ')} |`;
        const bodyRows = rows.map((row) => `| ${keys.map((k) => String(row && row[k] !== undefined && row[k] !== null ? (typeof row[k] === 'object' ? JSON.stringify(row[k]) : row[k]) : '').replace(/\|/g, '\\|')).join(' | ')} |`);
        content = `${[header, sep, ...bodyRows].join('\n')}\n`;
      }
      const base = { format, path: rel, view, columns, rows, total, truncated, rowCount };
      if (format === 'json') return base;
      return { ...base, content };
    },
  });

  define({
    op: 'base.validate', cells: ['O9-E'], rest: { method: 'POST', path: '/base/validate' }, mcp: 'base_validate',
    mcpDescription: 'Validate .base YAML and warn on unknown referenced properties.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, path: { type: 'string' }, content: { type: 'string' } }, required: [], additionalProperties: false },
    mutating: false, idempotent: true, pathScopes: ['path'],
    handler: async (c) => {
      const hasPath = c.params.path !== undefined && c.params.path !== null && c.params.path !== '';
      const hasContent = c.params.content !== undefined && c.params.content !== null;
      if (hasPath === hasContent) throw validationError('path', 'provide_either_path_or_content');
      let text;
      if (hasContent) {
        text = toStr(c.params.content, 'content');
      } else {
        H.requireExt(c.params.path, '.base');
        const abs = H.absPath(c, c.params.path);
        const st = await H.statOrNull(abs);
        if (!st) throw makeError('NOT_FOUND', `File not found: ${c.params.path}`);
        text = await fs.promises.readFile(abs, 'utf8');
      }
      const info = parseBaseText(text);
      if (!info.valid) return { valid: false, views: [], errors: [{ code: 'invalid_yaml', message: info.parseError }], warnings: [] };
      const knownKeys = await H.collectMdFrontmatterKeys(H.vaultRootOf(c));
      return { valid: true, views: viewsOf(info.parsed), errors: [], warnings: unknownPropertyWarnings(info.parsed, knownKeys) };
    },
  });
}

// ---------- O10 Dataview ----------

function formatCell(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function registerDataviewOps() {
  define({
    op: 'dataview.detect', cells: ['O10-R', 'O13-X'], rest: { method: 'GET', path: '/dataview' }, mcp: 'dataview_detect',
    mcpDescription: 'Detect whether the Dataview plugin is installed, enabled, and exposing its API.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' } }, required: [], additionalProperties: false },
    mutating: false, idempotent: true,
    handler: async (c) => {
      const res = await H.bridge(c, 'adapter.invoke', { adapterId: 'dataview', op: 'detect', args: {} }, 5000);
      if (!res || !res.hasApi) {
        if (res && res.installed === false) throw makeError('PLUGIN_NOT_INSTALLED', undefined, { details: { plugin: 'dataview' } });
        throw makeError('PLUGIN_NOT_ENABLED', undefined, { details: { plugin: 'dataview' } });
      }
      return { plugin: 'dataview', installed: true, enabled: true, hasApi: true, ...(res.version ? { version: res.version } : {}) };
    },
  });

  define({
    op: 'dataview.query', cells: ['O10-Q', 'O10-E', 'O13-X'], rest: { method: 'POST', path: '/dataview/query' }, mcp: 'dataview_query',
    mcpDescription: 'Run a Dataview DQL query and return rows/values as json, table, or list.',
    mcpSchema: { type: 'object', properties: { vault: { type: 'string' }, query: { type: 'string' }, format: { enum: ['json', 'table', 'list'] } }, required: ['query'], additionalProperties: false },
    mutating: false, idempotent: true,
    handler: async (c) => {
      const query = toStr(c.params.query, 'query', { required: true, allowEmpty: false });
      if (Buffer.byteLength(query, 'utf8') > 16 * 1024) throw validationError('query', 'exceeds_16kib');
      const format = c.params.format === undefined || c.params.format === '' ? 'json' : c.params.format;
      if (!['json', 'table', 'list'].includes(format)) throw validationError('format', 'must_be_json_table_or_list');
      const res = await H.bridge(c, 'adapter.invoke', { adapterId: 'dataview', op: 'query', args: { query } }, 15000);
      const type = res && ['table', 'list'].includes(res.type) ? res.type : (res && res.values !== undefined ? 'list' : 'table');
      let truncated = false;
      let headers = res && Array.isArray(res.headers) ? res.headers : [];
      let rows = res && Array.isArray(res.rows) ? res.rows.map((r) => (Array.isArray(r) ? r.slice() : [r])) : [];
      let values = res && Array.isArray(res.values) ? res.values.slice() : [];
      if (type === 'table') {
        if (rows.length > 10000) { rows = rows.slice(0, 10000); truncated = true; }
      } else if (values.length > 10000) {
        values = values.slice(0, 10000); truncated = true;
      }
      const rowCount = type === 'table' ? rows.length : values.length;
      if (format === 'json') {
        if (type === 'table') return { format: 'json', type, headers, rows, rowCount, truncated };
        return { format: 'json', type, values, rowCount, truncated };
      }
      if (format === 'table') {
        const safeHeaders = headers.length ? headers : (rows[0] ? rows[0].map((_, i) => `col${i + 1}`) : []);
        const headerLine = `| ${safeHeaders.map(formatCell).join(' | ')} |`;
        const sepLine = `| ${safeHeaders.map(() => '---').join(' | ')} |`;
        const bodyLines = rows.map((r) => `| ${safeHeaders.map((_, i) => formatCell(r[i])).join(' | ')} |`);
        return { format: 'table', content: `${[headerLine, sepLine, ...bodyLines].join('\n')}\n`, rowCount, truncated };
      }
      const listLines = values.map((v) => `- ${formatCell(v)}`);
      return { format: 'list', content: `${listLines.join('\n')}${listLines.length ? '\n' : ''}`, rowCount, truncated };
    },
  });
}

function registerSemanticOps() {
  registerPropertyOps();
  registerTagOps();
  registerGraphOps();
  registerCanvasOps();
  registerBaseOps();
  registerDataviewOps();
}

module.exports = { registerSemanticOps, normalizeTag, inlineHasTag, inlineRemoveTag, inlineAppendTag, parseBaseText, resolveView: undefined };
