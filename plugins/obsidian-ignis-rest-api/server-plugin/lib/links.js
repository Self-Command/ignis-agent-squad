'use strict';

const path = require('path');
const { readFile } = require('./vault');
const { buildFileIndex, resolveLink, extractLinkTexts, extractTags, hierarchyTags } = require('./search');
const { parseFrontmatter } = require('./markdown');

function decodeMaybe(s) {
  try { return decodeURIComponent(s); } catch { return s; }
}

async function loadNotes(vaultRoot) {
  const idx = await buildFileIndex(vaultRoot);
  const notes = [];
  for (const rel of idx.files) {
    let text;
    try {
      text = (await readFile(vaultRoot, rel)).toString('utf8');
    } catch {
      continue;
    }
    const rawLinks = extractLinkTexts(text);
    const links = [];
    const unresolved = [];
    const rawUnresolved = [];
    for (const raw of rawLinks) {
      const resolved = resolveLink(idx, rel, raw);
      if (resolved) {
        if (!links.includes(resolved)) links.push(resolved);
      } else {
        rawUnresolved.push(raw);
        const key = String(raw).split('#')[0].trim();
        if (key && !unresolved.includes(key)) unresolved.push(key);
      }
    }
    notes.push({ path: rel, text, rawLinks, links, unresolved, rawUnresolved });
  }
  return { index: idx, notes };
}

function buildAdjacency(notes) {
  const outgoing = new Map();
  const incoming = new Map();
  for (const note of notes) {
    outgoing.set(note.path, new Set(note.links));
    for (const target of note.links) {
      if (!incoming.has(target)) incoming.set(target, new Set());
      incoming.get(target).add(note.path);
    }
  }
  return { outgoing, incoming };
}

function neighborsOf(adj, node, direction) {
  const out = new Set();
  if (direction === 'out' || direction === 'both') for (const t of adj.outgoing.get(node) || []) out.add(t);
  if (direction === 'in' || direction === 'both') for (const s of adj.incoming.get(node) || []) out.add(s);
  return out;
}

function bfs(adj, start, depth, direction) {
  const dist = new Map([[start, 0]]);
  const order = [start];
  const queue = [start];
  let depthCut = false;
  while (queue.length) {
    const node = queue.shift();
    const d = dist.get(node);
    if (d >= depth) {
      for (const next of neighborsOf(adj, node, direction)) {
        if (!dist.has(next)) { depthCut = true; break; }
      }
      continue;
    }
    for (const next of neighborsOf(adj, node, direction)) {
      if (dist.has(next)) continue;
      dist.set(next, d + 1);
      order.push(next);
      queue.push(next);
    }
  }
  return { dist, order, depthCut };
}

function edgesAmong(adj, nodeSet, direction) {
  const edges = [];
  for (const from of nodeSet) {
    for (const to of adj.outgoing.get(from) || []) {
      if (nodeSet.has(to)) edges.push({ from, to });
    }
  }
  edges.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  void direction;
  return edges;
}

function shortestPath(adj, from, to, maxDepth) {
  if (from === to) return [from];
  const prev = new Map([[from, null]]);
  let frontier = [from];
  for (let depth = 1; depth <= maxDepth; depth++) {
    const next = [];
    for (const node of frontier) {
      for (const neighbor of adj.outgoing.get(node) || []) {
        if (prev.has(neighbor)) continue;
        prev.set(neighbor, node);
        if (neighbor === to) {
          const out = [neighbor];
          let cur = node;
          while (cur !== null) {
            out.unshift(cur);
            cur = prev.get(cur);
          }
          return out;
        }
        next.push(neighbor);
      }
    }
    frontier = next;
    if (!frontier.length) break;
  }
  return [];
}

// Rewrites wiki and markdown links that point at moved notes.
// mapping: Map<oldRelPath, newRelPath> for .md files.
async function rewriteLinksForMove(vaultRoot, mapping) {
  const idx = await buildFileIndex(vaultRoot);
  // File index reflects pre-move paths; build a lookup for post-move targets.
  const oldPaths = new Set(mapping.keys());
  const result = { rewritten: 0, files: [], warnings: [] };
  const wikiRx = /\[\[([^\]]+)\]\]/g;
  const mdRx = /(?<!!)\[([^\]]*)\]\(([^)\s]+)((?:\s+['"][^'"]*['"])?)\)/g;

  for (const rel of idx.files) {
    const newSource = mapping.has(rel) ? mapping.get(rel) : rel;
    let text;
    try {
      text = (await readFile(vaultRoot, rel)).toString('utf8');
    } catch {
      continue;
    }
    let changed = 0;
    const rewriteWiki = (match, inner) => {
      const bar = inner.indexOf('|');
      const targetPart = bar >= 0 ? inner.slice(0, bar) : inner;
      const alias = bar >= 0 ? inner.slice(bar) : '';
      const hash = targetPart.indexOf('#');
      const pathPart = hash >= 0 ? targetPart.slice(0, hash) : targetPart;
      const anchor = hash >= 0 ? targetPart.slice(hash) : '';
      if (!pathPart.trim()) return match;
      const resolved = resolveLink(idx, rel, pathPart);
      if (!resolved || !mapping.has(resolved)) return match;
      const newTarget = mapping.get(resolved);
      if (newTarget === resolved && newSource === rel) return match;
      let relPath = path.posix.relative(path.posix.dirname(newSource), newTarget);
      if (!relPath) relPath = path.posix.basename(newTarget);
      relPath = relPath.replace(/\.md$/i, '');
      const replacement = `[[${relPath}${anchor}${alias}]]`;
      if (replacement === match) return match;
      changed++;
      return replacement;
    };
    const rewriteMd = (match, label, url, title) => {
      if (!url || /^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('#')) return match;
      const angle = url.startsWith('<') && url.endsWith('>');
      const rawUrl = angle ? url.slice(1, -1) : url;
      const hashIndex = rawUrl.indexOf('#');
      const pathPart = hashIndex >= 0 ? rawUrl.slice(0, hashIndex) : rawUrl;
      const anchor = hashIndex >= 0 ? rawUrl.slice(hashIndex) : '';
      const decoded = decodeMaybe(pathPart);
      const resolved = resolveLink(idx, rel, decoded);
      if (!resolved || !mapping.has(resolved)) return match;
      const newTarget = mapping.get(resolved);
      let relPath = path.posix.relative(path.posix.dirname(newSource), newTarget);
      if (!relPath) relPath = path.posix.basename(newTarget);
      relPath = relPath.split('/').map(encodeURIComponent).join('/') + anchor;
      const replacement = `[${label}](${relPath}${title || ''})`;
      if (replacement === match) return match;
      changed++;
      return replacement;
    };
    const next = text.replace(wikiRx, rewriteWiki).replace(mdRx, rewriteMd);
    if (changed > 0 && next !== text) {
      result.rewritten += changed;
      result.files.push({ path: newSource, changed });
      result.pending = result.pending || [];
      result.pending.push({ path: newSource, text: next });
    }
  }
  // warnings for allowBrokenLinks: references that point at moved notes
  for (const rel of idx.files) {
    const newSource = mapping.has(rel) ? mapping.get(rel) : rel;
    let text;
    try { text = (await readFile(vaultRoot, rel)).toString('utf8'); } catch { continue; }
    for (const raw of extractLinkTexts(text)) {
      const resolved = resolveLink(idx, rel, raw);
      if (resolved && mapping.has(resolved) && mapping.get(resolved) !== resolved) {
        result.warnings.push({ code: 'broken_links_allowed', source: newSource, target: mapping.get(resolved) });
      }
    }
  }
  void oldPaths;
  return result;
}

function noteTagsOf(text) {
  return hierarchyTags(extractTags(text, parseFrontmatter(text)));
}

module.exports = { loadNotes, buildAdjacency, neighborsOf, bfs, edgesAmong, shortestPath, rewriteLinksForMove, noteTagsOf };
