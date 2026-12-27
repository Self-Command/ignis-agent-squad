#!/usr/bin/env node
// AC-G5: the 8 upstream test files (pinned at a0e793f) must stay present and pass.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  PLUGIN_REL,
  UPSTREAM_TESTS,
  childEnv,
  error,
  parseArgs,
  pass,
  pluginDirFrom,
  repoRootFrom,
  requirePlugin,
} from './lib.mjs';

const args = parseArgs();
const pluginDir = requirePlugin(pluginDirFrom(repoRootFrom(args)), 'Upstream tests');
if (!pluginDir) process.exit(0);

const missing = UPSTREAM_TESTS.filter((rel) => !fs.existsSync(path.join(pluginDir, ...rel.split('/'))));
if (missing.length > 0) {
  error(`Upstream test files missing from ${PLUGIN_REL}/: ${missing.join(', ')}. Upstream tests/ is the AC-G5 baseline and must not be deleted or renamed.`);
  process.exit(1);
}

console.log(`Running ${UPSTREAM_TESTS.length} upstream test files in ${PLUGIN_REL}/`);
const result = spawnSync(process.execPath, ['--test', ...UPSTREAM_TESTS], {
  cwd: pluginDir,
  stdio: 'inherit',
  env: childEnv(),
});

if (result.error) {
  error(`Failed to start node --test: ${result.error.message}`);
  process.exit(1);
}
if (result.status !== 0) {
  error(`Upstream test suite failed (exit ${result.status ?? 'signal ' + result.signal}).`);
  process.exit(result.status || 1);
}

pass(`Upstream ${UPSTREAM_TESTS.length} test files passed (AC-G5).`);
