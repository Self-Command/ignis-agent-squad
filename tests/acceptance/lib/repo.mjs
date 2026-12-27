import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
);

export const PRD_PATH = 'docs/product/0001-ignis-agent-squad.md';
export const CONTRACT_PATH = 'docs/api/plugin-api-contract.md';
export const MATRIX_DOC_PATH = 'docs/qa/acceptance-matrix.md';
export const REPORT_DOC_PATH = 'docs/qa/acceptance-report.md';
export const FORK_DIR = 'plugins/obsidian-ignis-rest-api';
export const SKILLS_DIR = 'skills';
export const SOURCE_MAP_PATH = 'docs/research/source-map.md';

export function abs(rel) {
  return path.join(REPO_ROOT, ...rel.split('/'));
}

export function exists(rel) {
  return fs.existsSync(abs(rel));
}

export function readText(rel) {
  return fs.readFileSync(abs(rel), 'utf8');
}

export function readJson(rel) {
  return JSON.parse(readText(rel));
}

export function toPosix(p) {
  return p.split(path.sep).join('/');
}

/** Recursively list repo-relative POSIX paths of files under `relDir`. */
export function walkFiles(relDir, { exts = null, excludeDirs = ['.git', 'node_modules'] } = {}) {
  const start = abs(relDir);
  if (!fs.existsSync(start)) return [];
  const out = [];
  const stack = [start];
  while (stack.length > 0) {
    const dir = stack.pop();
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (excludeDirs.includes(entry.name)) continue;
        stack.push(full);
        continue;
      }
      if (!entry.isFile()) continue;
      if (exts && !exts.some((ext) => entry.name.endsWith(ext))) continue;
      out.push(toPosix(path.relative(REPO_ROOT, full)));
    }
  }
  return out.sort();
}

/** Normalize CRLF to LF so content hashes match the git blob (index) form. */
export function normalizeEol(text) {
  return text.replace(/\r\n/g, '\n');
}

/**
 * Split a Markdown table row on unescaped pipes. Returns trimmed cell strings.
 * Handles `\|` used inside table cells.
 */
export function splitTableRow(line) {
  const SENTINEL = '\u0000';
  let s = line.trim().replace(/\\\|/g, SENTINEL);
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((c) => c.replaceAll(SENTINEL, '|').trim());
}

export function isSeparatorRow(cells) {
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

export function* tableRows(lines) {
  for (const line of lines) {
    if (!line.trim().startsWith('|')) continue;
    const cells = splitTableRow(line);
    if (isSeparatorRow(cells)) continue;
    yield { cells, line };
  }
}

/** Slice lines between a heading matching `startRe` and the next heading matching `endRe`. */
export function sliceLines(text, startRe, endRe) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => startRe.test(l));
  if (start < 0) throw new Error(`section start not found: ${startRe}`);
  let end = lines.findIndex((l, i) => i > start && endRe.test(l));
  if (end < 0) end = lines.length;
  return lines.slice(start, end);
}

export function escapeCell(text) {
  return String(text).replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
}
