#!/usr/bin/env node
// Runs every fork test (*.test.{js,mjs,cjs}) under the plugin fork except the 8 upstream files.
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
  toPosix,
  walkFiles,
} from './lib.mjs';

const TEST_FILE = /\.test\.(?:m?js|cjs)$/;
const JS_EXTS = new Set(['.js', '.mjs', '.cjs']);

const args = parseArgs();
const pluginDir = requirePlugin(pluginDirFrom(repoRootFrom(args)), 'Fork tests');
if (!pluginDir) process.exit(0);

const upstream = new Set(UPSTREAM_TESTS);
const forkTests = walkFiles(pluginDir, { exts: JS_EXTS })
  .filter((file) => TEST_FILE.test(path.basename(file)))
  .map((file) => toPosix(path.relative(pluginDir, file)))
  .filter((rel) => !upstream.has(rel));

if (forkTests.length === 0) {
  error(`No fork tests found under ${PLUGIN_REL}/. Add new-behavior tests as *.test.js (or .mjs/.cjs) outside the 8 upstream files.`);
  process.exit(1);
}

console.log(`Running ${forkTests.length} fork test file(s) in ${PLUGIN_REL}/: ${forkTests.join(', ')}`);
const result = spawnSync(process.execPath, ['--test', ...forkTests], {
  cwd: pluginDir,
  stdio: 'inherit',
  env: childEnv(),
});

if (result.error) {
  error(`Failed to start node --test: ${result.error.message}`);
  process.exit(1);
}
if (result.status !== 0) {
  error(`Fork test suite failed (exit ${result.status ?? 'signal ' + result.signal}).`);
  process.exit(result.status || 1);
}

pass(`Fork test suite passed (${forkTests.length} file(s)).`);
