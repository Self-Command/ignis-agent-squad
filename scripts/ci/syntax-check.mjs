#!/usr/bin/env node
// Upstream `npm run check` equivalent: `node --check` every JS file in the plugin fork.
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  error,
  parseArgs,
  pass,
  pluginDirFrom,
  repoRootFrom,
  requirePlugin,
  toPosix,
  walkFiles,
} from './lib.mjs';

const JS_EXTS = new Set(['.js', '.mjs', '.cjs']);

const args = parseArgs();
const pluginDir = requirePlugin(pluginDirFrom(repoRootFrom(args)), 'Syntax check');
if (!pluginDir) process.exit(0);

const files = walkFiles(pluginDir, { exts: JS_EXTS });
if (files.length === 0) {
  error('Syntax check found no JS files under the plugin fork.');
  process.exit(1);
}

const failures = [];
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    const rel = toPosix(path.relative(pluginDir, file));
    const detail = (result.stderr || result.error?.message || '').trim().split(/\r?\n/).slice(0, 4).join(' | ');
    failures.push(`${rel}: ${detail}`);
  }
}

if (failures.length > 0) {
  for (const failure of failures) error(`Syntax check failed — ${failure}`);
  process.exit(1);
}

pass(`Syntax check passed for ${files.length} JS file(s).`);
