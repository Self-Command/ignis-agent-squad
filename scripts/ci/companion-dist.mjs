#!/usr/bin/env node
// ADR-002 / architecture D1: companion dist is a byte copy of the readable src file.
import fs from 'node:fs';
import path from 'node:path';
import {
  PLUGIN_REL,
  error,
  parseArgs,
  pass,
  pluginDirFrom,
  repoRootFrom,
  requirePlugin,
  shortSha,
  toPosix,
} from './lib.mjs';

const SRC_REL = 'server-plugin/obsidian/src/companion.js';
const DIST_REL = 'server-plugin/obsidian/dist/obsidian-local-rest-api.js';

const args = parseArgs();
const pluginDir = requirePlugin(pluginDirFrom(repoRootFrom(args)), 'Companion dist == src');
if (!pluginDir) process.exit(0);

const srcPath = path.join(pluginDir, ...SRC_REL.split('/'));
const distPath = path.join(pluginDir, ...DIST_REL.split('/'));

if (!fs.existsSync(srcPath)) {
  error(`Missing companion source: ${PLUGIN_REL}/${SRC_REL}. The fork keeps the readable source and generates dist from it.`);
  process.exit(1);
}
if (!fs.existsSync(distPath)) {
  error(`Missing companion dist: ${PLUGIN_REL}/${DIST_REL}.`);
  process.exit(1);
}

const src = fs.readFileSync(srcPath);
const dist = fs.readFileSync(distPath);

if (Buffer.compare(src, dist) !== 0) {
  const shortest = Math.min(src.length, dist.length);
  let offset = 0;
  while (offset < shortest && src[offset] === dist[offset]) offset += 1;
  const srcLine = src.subarray(0, Math.min(offset, src.length)).toString('utf8').split('\n').length;
  const distLine = dist.subarray(0, Math.min(offset, dist.length)).toString('utf8').split('\n').length;
  error(
    `Companion dist != src: ${toPosix(`${PLUGIN_REL}/${SRC_REL}`)} (${src.length} bytes, sha256 ${shortSha(src)}) ` +
      `vs ${toPosix(`${PLUGIN_REL}/${DIST_REL}`)} (${dist.length} bytes, sha256 ${shortSha(dist)}); ` +
      `first difference at src line ${srcLine} / dist line ${distLine} (byte ${offset}). ` +
      'Regenerate dist by copying src verbatim (see FORK.md).',
  );
  process.exit(1);
}

pass(`Companion dist == src (${src.length} bytes, sha256 ${shortSha(src)}).`);
