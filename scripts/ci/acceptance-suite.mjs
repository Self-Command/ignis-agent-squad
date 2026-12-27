#!/usr/bin/env node
// DEV-153 acceptance suite: contract/matrix/report guards, static checks, impl
// conformance, negative-surface probes and runtime client fixtures under tests/acceptance/.
// Skips with a notice until the suite lands (PR #9); strict once the directory exists.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { childEnv, error, notice, parseArgs, pass, repoRootFrom, toPosix, walkFiles } from './lib.mjs';

const ACCEPTANCE_REL = 'tests/acceptance';
const TEST_FILE = /\.test\.(?:m?js|cjs)$/;
const JS_EXTS = new Set(['.js', '.mjs', '.cjs']);

const args = parseArgs();
const repoRoot = repoRootFrom(args);
const acceptanceDir = path.join(repoRoot, ...ACCEPTANCE_REL.split('/'));

let state = 'present';
if (!fs.existsSync(acceptanceDir)) state = 'absent';
else if (!fs.statSync(acceptanceDir).isDirectory()) state = 'invalid';

if (state === 'absent') {
  notice(`${ACCEPTANCE_REL}/ is not present yet — gate skipped. It runs once the acceptance suite lands.`);
  process.exit(0);
}
if (state === 'invalid') {
  error(`${ACCEPTANCE_REL} exists but is not a directory — the acceptance suite is incomplete.`);
  process.exit(1);
}

const testFiles = walkFiles(acceptanceDir, { exts: JS_EXTS })
  .filter((file) => TEST_FILE.test(path.basename(file)))
  .map((file) => toPosix(path.relative(repoRoot, file)));

if (testFiles.length === 0) {
  error(`No acceptance tests found under ${ACCEPTANCE_REL}/. Add tests as *.test.mjs (or .js/.cjs).`);
  process.exit(1);
}

console.log(`Running ${testFiles.length} acceptance test file(s) in ${ACCEPTANCE_REL}/: ${testFiles.join(', ')}`);
const result = spawnSync(process.execPath, ['--test', ...testFiles], {
  cwd: repoRoot,
  stdio: 'inherit',
  env: childEnv(),
});

if (result.error) {
  error(`Failed to start node --test: ${result.error.message}`);
  process.exit(1);
}
if (result.status !== 0) {
  error(`Acceptance test suite failed (exit ${result.status ?? 'signal ' + result.signal}).`);
  process.exit(result.status || 1);
}

pass(`Acceptance test suite passed (${testFiles.length} file(s)).`);
