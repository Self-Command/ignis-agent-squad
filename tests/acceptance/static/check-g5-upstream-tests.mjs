#!/usr/bin/env node
// S-G5-upstream-tests — AC-G5 / AC-E7: the 8 upstream test files are kept
// byte-identical to Sxin0v0/obsidian-ignis-rest-api@a0e793f, upstream license
// and attribution files are preserved, and (with --run) `npm test` passes.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  REPO_ROOT,
  FORK_DIR,
  exists,
  readJson,
  normalizeEol,
} from '../lib/repo.mjs';

export const ID = 'S-G5-upstream-tests';
const MANIFEST_PATH = 'tests/acceptance/data/upstream-tests-manifest.json';

function sha256OfFile(rel) {
  const buf = fs.readFileSync(path.join(REPO_ROOT, ...rel.split('/')), 'utf8');
  return crypto.createHash('sha256').update(normalizeEol(buf)).digest('hex');
}

export function checkG5({ run = false } = {}) {
  const manifest = readJson(MANIFEST_PATH);
  const findings = [];
  const files = [];

  if (!exists(FORK_DIR)) {
    return {
      id: ID,
      acs: ['AC-G5', 'AC-E7'],
      status: 'blocked',
      summary: `${FORK_DIR} absent — blocked on DEV-152.`,
      upstream: `${manifest.repo}@${manifest.ref}`,
      files: [],
      findings: [],
      run: { requested: run, executed: false },
    };
  }

  for (const [rel, expected] of Object.entries(manifest.files)) {
    const forkRel = `${FORK_DIR}/${rel}`;
    const isTest = rel.startsWith('tests/');
    if (!exists(forkRel)) {
      findings.push({
        rule: isTest ? 'upstream-test-missing' : 'upstream-attribution-missing',
        file: forkRel,
        detail: `expected sha256 ${expected.sha256.slice(0, 12)}… from ${manifest.repo}@${manifest.ref}`,
      });
      files.push({ file: rel, status: 'missing' });
      continue;
    }
    const actual = sha256OfFile(forkRel);
    const ok = actual === expected.sha256;
    if (!ok) {
      findings.push({
        rule: isTest ? 'upstream-test-modified' : 'upstream-attribution-modified',
        file: forkRel,
        detail: `sha256 ${actual.slice(0, 12)}… != upstream ${expected.sha256.slice(0, 12)}…`,
      });
    }
    files.push({ file: rel, status: ok ? 'match' : 'modified', isTest });
  }

  const testFileCount = files.filter((f) => f.isTest && f.status === 'match').length;
  const expectedTestCount = Object.keys(manifest.files).filter((f) => f.startsWith('tests/')).length;
  if (testFileCount !== expectedTestCount) {
    findings.push({
      rule: 'upstream-test-count',
      detail: `${testFileCount}/${expectedTestCount} upstream test files intact`,
    });
  }

  const packageJsonRel = `${FORK_DIR}/package.json`;
  let testScript = null;
  if (exists(packageJsonRel)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, ...packageJsonRel.split('/')), 'utf8'));
      testScript = pkg.scripts?.test ?? null;
    } catch {
      findings.push({ rule: 'fork-package-json-invalid', file: packageJsonRel, detail: 'not valid JSON' });
    }
    if (!testScript) {
      findings.push({ rule: 'fork-test-script-missing', file: packageJsonRel, detail: 'scripts.test missing' });
    }
  } else {
    findings.push({ rule: 'fork-package-json-missing', file: packageJsonRel, detail: 'missing' });
  }

  const runResult = { requested: run, executed: false };
  const notes = [];
  if (run) {
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const proc = spawnSync(npm, ['test'], {
      cwd: path.join(REPO_ROOT, ...FORK_DIR.split('/')),
      encoding: 'utf8',
      shell: process.platform === 'win32',
      timeout: 180000,
    });
    runResult.executed = true;
    runResult.exitCode = proc.status;
    const combined = `${proc.stdout || ''}\n${proc.stderr || ''}`;
    runResult.stdoutTail = (proc.stdout || '').split(/\r?\n/).slice(-12);
    runResult.stderrTail = (proc.stderr || '').split(/\r?\n/).slice(-12);
    if (proc.status !== 0) {
      // Upstream config-security.test.js asserts chmod 0600 via stat mode; NTFS
      // cannot report it (documented in FORK.md, file is byte-identical to upstream).
      const knownWindowsModeFailure =
        process.platform === 'win32' &&
        /ℹ fail 1\b/.test(combined) &&
        combined.includes('environment API key replaces and removes stale persisted generated key');
      if (knownWindowsModeFailure) {
        notes.push(
          'Windows-only upstream assertion: tests/config-security.test.js mode 0o600 check on NTFS ' +
            '(file byte-identical to upstream; passes on Linux CI). AC-G5 sign-off uses the Linux run.',
        );
      } else {
        findings.push({
          rule: 'upstream-tests-failed',
          detail: `npm test exited ${proc.status ?? proc.signal}`,
        });
      }
    }
  }

  const onlyWindowsNote = notes.length > 0 && findings.length === 0;
  const status = findings.length > 0 ? 'fail' : run && !onlyWindowsNote ? 'pass' : 'incomplete';
  return {
    id: ID,
    acs: ['AC-G5', 'AC-E7'],
    status,
    summary:
      status === 'pass'
        ? `upstream ${expectedTestCount} test files intact; npm test passed.`
        : status === 'fail'
          ? `${findings.length} finding(s).`
          : onlyWindowsNote
            ? `${testFileCount}/${expectedTestCount} upstream test files intact; npm test hit the known Windows NTFS mode assertion — needs Linux run (CI).`
            : `${testFileCount}/${expectedTestCount} upstream test files intact; npm test not run (use --run).`,
    upstream: `${manifest.repo}@${manifest.ref}`,
    files,
    findings,
    notes,
    run: runResult,
  };
}

function main() {
  const json = process.argv.includes('--json');
  const run = process.argv.includes('--run') || process.env.ACCEPTANCE_RUN_UPSTREAM_TESTS === '1';
  const result = checkG5({ run });
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`[${result.id}] ${result.status.toUpperCase()} — ${result.summary}`);
    for (const n of result.notes || []) console.log(`  NOTE ${n}`);
    for (const f of result.findings) console.log(`  ${f.rule} ${f.file ?? ''} ${f.detail ?? ''}`);
    if (result.run?.executed) {
      for (const line of result.run.stdoutTail || []) console.log(`  | ${line}`);
    }
  }
  process.exit(result.status === 'fail' ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main();
}
