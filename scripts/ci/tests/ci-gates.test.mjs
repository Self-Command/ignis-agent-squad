import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..', '..');
const CI_DIR = path.join(ROOT, 'scripts', 'ci');

const UPSTREAM = [
  'config-security',
  'extensions-mcp',
  'markdown',
  'mcp-rpc',
  'raw-body',
  'release-layout',
  'status-privacy',
  'vault-search',
];

function runGate(script, args = []) {
  const res = spawnSync(process.execPath, [path.join(CI_DIR, script), ...args], { encoding: 'utf8' });
  return { status: res.status, stdout: res.stdout || '', stderr: res.stderr || '' };
}

function makeRepo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ignis-ci-gates-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function write(root, rel, content) {
  const full = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  return full;
}

function writePluginFixture(root, { upstreamBody = "const test = require('node:test');\ntest('ok', () => {});\n" } = {}) {
  write(root, 'plugins/obsidian-ignis-rest-api/package.json', JSON.stringify({ name: 'obsidian-ignis-rest-api', version: '1.0.0' }));
  for (const name of UPSTREAM) {
    write(root, `plugins/obsidian-ignis-rest-api/tests/${name}.test.js`, upstreamBody);
  }
}

test('plugin gates skip with a notice in the pre-fork state', (t) => {
  const repo = makeRepo(t);
  for (const script of ['upstream-tests.mjs', 'fork-tests.mjs', 'syntax-check.mjs', 'companion-dist.mjs']) {
    const res = runGate(script, ['--repo-root', repo]);
    assert.equal(res.status, 0, `${script}: ${res.stderr}`);
    assert.match(res.stdout, /pre-fork state/);
  }
  const hardcode = runGate('hardcode-scan.mjs', ['--repo-root', repo]);
  assert.equal(hardcode.status, 0, hardcode.stderr);
  assert.match(hardcode.stdout, /pre-fork state/);
});

test('upstream-tests passes the 8 fixture test files and fails when one is missing or failing', (t) => {
  const repo = makeRepo(t);
  writePluginFixture(repo);
  const ok = runGate('upstream-tests.mjs', ['--repo-root', repo]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /Upstream 8 test files passed/);

  fs.rmSync(path.join(repo, 'plugins/obsidian-ignis-rest-api/tests/markdown.test.js'));
  const missing = runGate('upstream-tests.mjs', ['--repo-root', repo]);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /tests\/markdown\.test\.js/);

  const failing = makeRepo(t);
  writePluginFixture(failing, { upstreamBody: "const test = require('node:test');\ntest('bad', () => { throw new Error('boom'); });\n" });
  const fail = runGate('upstream-tests.mjs', ['--repo-root', failing]);
  assert.equal(fail.status, 1);
  assert.match(fail.stderr, /Upstream test suite failed/);
});

test('fork-tests runs only fork tests and excludes the 8 upstream files', (t) => {
  const repo = makeRepo(t);
  // An upstream fixture that would fail if it were picked up by the fork-test selection.
  writePluginFixture(repo, { upstreamBody: "const test = require('node:test');\ntest('upstream only', () => { throw new Error('should not run here'); });\n" });
  write(repo, 'plugins/obsidian-ignis-rest-api/tests/fork/new-behavior.test.js', "const test = require('node:test');\ntest('fork', () => {});\n");
  const res = runGate('fork-tests.mjs', ['--repo-root', repo]);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /tests\/fork\/new-behavior\.test\.js/);
  assert.doesNotMatch(res.stdout, /tests\/markdown\.test\.js/);

  const empty = makeRepo(t);
  writePluginFixture(empty);
  const none = runGate('fork-tests.mjs', ['--repo-root', empty]);
  assert.equal(none.status, 1);
  assert.match(none.stderr, /No fork tests found/);
});

test('syntax-check accepts valid JS and rejects a syntax error', (t) => {
  const repo = makeRepo(t);
  writePluginFixture(repo);
  write(repo, 'plugins/obsidian-ignis-rest-api/server-plugin/lib/ok.js', 'module.exports = () => 1;\n');
  const ok = runGate('syntax-check.mjs', ['--repo-root', repo]);
  assert.equal(ok.status, 0, ok.stderr);

  write(repo, 'plugins/obsidian-ignis-rest-api/server-plugin/lib/broken.js', 'function broken( {\n');
  const bad = runGate('syntax-check.mjs', ['--repo-root', repo]);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /server-plugin\/lib\/broken\.js/);
});

test('companion-dist requires src and dist to be byte-identical', (t) => {
  const repo = makeRepo(t);
  writePluginFixture(repo);
  write(repo, 'plugins/obsidian-ignis-rest-api/server-plugin/obsidian/src/companion.js', 'class Companion {}\n');
  write(repo, 'plugins/obsidian-ignis-rest-api/server-plugin/obsidian/dist/obsidian-local-rest-api.js', 'class Companion {}\n');
  const ok = runGate('companion-dist.mjs', ['--repo-root', repo]);
  assert.equal(ok.status, 0, ok.stderr);

  write(repo, 'plugins/obsidian-ignis-rest-api/server-plugin/obsidian/dist/obsidian-local-rest-api.js', 'class Companion { /* drift */ }\n');
  const drift = runGate('companion-dist.mjs', ['--repo-root', repo]);
  assert.equal(drift.status, 1);
  assert.match(drift.stderr, /Companion dist != src/);

  fs.rmSync(path.join(repo, 'plugins/obsidian-ignis-rest-api/server-plugin/obsidian/src/companion.js'));
  const missing = runGate('companion-dist.mjs', ['--repo-root', repo]);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Missing companion source/);
});

test('secret-scan flags a planted token and accepts documented placeholders', (t) => {
  const repo = makeRepo(t);
  write(repo, 'docs/guide.md', 'Use `Authorization: Bearer ${IGNIS_API_KEY}` and `YOUR_API_KEY`.\n');
  const clean = runGate('secret-scan.mjs', ['--repo-root', repo]);
  assert.equal(clean.status, 0, clean.stderr);
  assert.match(clean.stdout, /0 findings/);

  const token = 'ghp' + '_' + 'A'.repeat(24);
  write(repo, 'docs/leak.md', `token: ${token}\n`);
  const leak = runGate('secret-scan.mjs', ['--repo-root', repo]);
  assert.equal(leak.status, 1);
  assert.match(leak.stderr, /docs\/leak\.md:1 GitHub classic token/);
});

test('hardcode-scan catches denied literals in code and skills, and admin-plane paths in skills', (t) => {
  const repo = makeRepo(t);
  const denylist = path.join(repo, 'scripts', 'ci', 'hardcode-denylist.txt');
  write(repo, 'scripts/ci/hardcode-denylist.txt', '# comment\ndemo-2026\n');
  writePluginFixture(repo);
  write(repo, 'plugins/obsidian-ignis-rest-api/server-plugin/lib/core.js', "module.exports = (vault) => vault;\n");
  write(repo, 'skills/ignis-notes/SKILL.md', 'Call `vault_list` with BASE-relative `GET /vault/`. Never call /api/exec directly.\n');

  const clean = runGate('hardcode-scan.mjs', ['--repo-root', repo, '--denylist', denylist]);
  assert.equal(clean.status, 0, clean.stderr);
  assert.match(clean.stdout, /0 hits/);

  write(repo, 'plugins/obsidian-ignis-rest-api/server-plugin/lib/core.js', "const vault = 'demo-2026';\nmodule.exports = vault;\n");
  const codeHit = runGate('hardcode-scan.mjs', ['--repo-root', repo, '--denylist', denylist]);
  assert.equal(codeHit.status, 1);
  assert.match(codeHit.stderr, /core\.js:1 contains denied literal "demo-2026"/);

  write(repo, 'plugins/obsidian-ignis-rest-api/server-plugin/lib/core.js', 'module.exports = (vault) => vault;\n');
  write(repo, 'skills/ignis-notes/SKILL.md', 'First GET /api/vault/list then continue.\n');
  const skillHit = runGate('hardcode-scan.mjs', ['--repo-root', repo, '--denylist', denylist]);
  assert.equal(skillHit.status, 1);
  assert.match(skillHit.stderr, /admin-plane path/);

  write(repo, 'scripts/ci/hardcode-denylist.txt', '# only comments\n');
  const emptyDenylist = runGate('hardcode-scan.mjs', ['--repo-root', repo, '--denylist', denylist]);
  assert.equal(emptyDenylist.status, 1);
  assert.match(emptyDenylist.stderr, /denylist is empty/);
});

function makeCells(count) {
  const cells = [];
  for (let object = 1; object <= 16 && cells.length < count; object += 1) {
    for (const family of ['R', 'Q', 'W', 'D']) {
      if (cells.length < count) cells.push(`O${object}-${family}`);
    }
  }
  for (let object = 1; object <= 16 && cells.length < count; object += 1) {
    if (cells.length < count) cells.push(`O${object}-E`);
  }
  return cells;
}

function writeContract(repo, v1Cells) {
  const rows = [...v1Cells, 'O14-X']
    .map((cell) => `| ${cell} | AC-${cell.replace('-', '')} | \`op\` | \`GET /x\` | \`tool\` | 40000 |`)
    .join('\n');
  write(
    repo,
    'docs/api/plugin-api-contract.md',
    `# Contract\n\n## 8. 覆盖矩阵\n\n| 格 | AC | 入口 op | REST | MCP | 关键错误码 |\n|---|---|---|---|---|---|\n${rows}\n\n## 9. 扩展入口\n\nprose\n`,
  );
}

function writeReport(repo, entries, headers = ['Cell', 'AC', 'Result', 'Evidence']) {
  const rows = entries.map((e) => `| ${e.cell} | AC | ${e.status} | ${e.evidence} |`).join('\n');
  write(
    repo,
    'docs/acceptance/v1-acceptance-report.md',
    `# Acceptance\n\n| ${headers.join(' | ')} |\n|---|---|---|---|\n${rows}\n`,
  );
}

function allCells() {
  return [...makeCells(73), 'O14-X'];
}

test('acceptance-records passes a complete all-PASS report and fails on gaps, placeholders, dupes and v2 cells', (t) => {
  const repo = makeRepo(t);
  writeContract(repo, makeCells(73));
  writeReport(repo, allCells().map((cell) => ({ cell, status: 'PASS', evidence: 'curl output recorded' })));

  const ok = runGate('acceptance-records.mjs', ['--repo-root', repo]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /74\/74 cells recorded/);

  const entries = allCells().map((cell) => ({ cell, status: 'PASS', evidence: 'curl output recorded' }));
  writeReport(repo, entries.filter((e) => e.cell !== 'O3-R'));
  const missing = runGate('acceptance-records.mjs', ['--repo-root', repo]);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /missing record\(s\) for 1 cell\(s\): O3-R/);

  const failEntries = entries.map((e) => (e.cell === 'O3-R' ? { ...e, status: 'FAIL' } : e));
  writeReport(repo, failEntries);
  const failOpen = runGate('acceptance-records.mjs', ['--repo-root', repo]);
  assert.equal(failOpen.status, 0, failOpen.stderr);
  assert.match(failOpen.stdout, /FAIL 1/);
  const failStrict = runGate('acceptance-records.mjs', ['--repo-root', repo, '--require-pass']);
  assert.equal(failStrict.status, 1);
  assert.match(failStrict.stderr, /O3-R/);

  writeReport(repo, entries.map((e) => (e.cell === 'O1-R' ? { ...e, evidence: '—' } : e)));
  const placeholder = runGate('acceptance-records.mjs', ['--repo-root', repo]);
  assert.equal(placeholder.status, 1);
  assert.match(placeholder.stderr, /O1-R.*placeholder/);

  writeReport(repo, [...entries, { cell: 'O5-M', status: 'PASS', evidence: 'v2 cell' }]);
  const v2 = runGate('acceptance-records.mjs', ['--repo-root', repo]);
  assert.equal(v2.status, 1);
  assert.match(v2.stderr, /unexpected cell "O5-M"/);

  writeReport(repo, [...entries, entries[0]]);
  const duplicate = runGate('acceptance-records.mjs', ['--repo-root', repo]);
  assert.equal(duplicate.status, 1);
  assert.match(duplicate.stderr, /duplicate record for O1-R/);
});

test('acceptance-suite skips with a notice when tests/acceptance is absent', (t) => {
  const repo = makeRepo(t);
  const res = runGate('acceptance-suite.mjs', ['--repo-root', repo]);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /tests\/acceptance\/ is not present yet/);
});

function acceptanceTest(name, { fail = false } = {}) {
  return (
    "import test from 'node:test';\n" +
    "import assert from 'node:assert/strict';\n" +
    `test('${name}', () => {\n  assert.equal(1, ${fail ? 2 : 1});\n});\n`
  );
}

test('acceptance-suite runs every acceptance test file across subdirectories and fails on red', (t) => {
  const repo = makeRepo(t);
  write(repo, 'tests/acceptance/contract.test.mjs', acceptanceTest('root'));
  write(repo, 'tests/acceptance/runtime/client.test.mjs', acceptanceTest('runtime'));
  write(repo, 'tests/acceptance/impl/negative-surface.test.mjs', acceptanceTest('impl'));
  write(repo, 'tests/acceptance/lib/load.mjs', 'export const helper = 1;\n');

  const ok = runGate('acceptance-suite.mjs', ['--repo-root', repo]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /Running 3 acceptance test file\(s\)/);
  assert.match(ok.stdout, /tests\/acceptance\/runtime\/client\.test\.mjs/);
  assert.match(ok.stdout, /tests\/acceptance\/impl\/negative-surface\.test\.mjs/);
  assert.doesNotMatch(ok.stdout, /tests\/acceptance\/lib\/load\.mjs/);
  assert.match(ok.stdout, /Acceptance test suite passed \(3 file\(s\)\)/);

  write(repo, 'tests/acceptance/impl/negative-surface.test.mjs', acceptanceTest('impl', { fail: true }));
  const red = runGate('acceptance-suite.mjs', ['--repo-root', repo]);
  assert.equal(red.status, 1);
  assert.match(red.stderr, /Acceptance test suite failed/);

  const empty = makeRepo(t);
  write(empty, 'tests/acceptance/README.md', '# no tests yet\n');
  const none = runGate('acceptance-suite.mjs', ['--repo-root', empty]);
  assert.equal(none.status, 1);
  assert.match(none.stderr, /No acceptance tests found/);

  const notDir = makeRepo(t);
  write(notDir, 'tests/acceptance', 'not a directory\n');
  const invalid = runGate('acceptance-suite.mjs', ['--repo-root', notDir]);
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /not a directory/);
});

test('acceptance-records accepts Chinese headers, skips a missing report unless required, and rejects a wrong contract count', (t) => {
  const repo = makeRepo(t);
  writeContract(repo, makeCells(73));
  const before = runGate('acceptance-records.mjs', ['--repo-root', repo]);
  assert.equal(before.status, 0, before.stderr);
  assert.match(before.stdout, /not present yet/);
  const required = runGate('acceptance-records.mjs', ['--repo-root', repo, '--require-report']);
  assert.equal(required.status, 1);

  writeReport(
    repo,
    allCells().map((cell) => ({ cell, status: '通过', evidence: '证据见报告' })),
    ['矩阵格', 'AC', '结果', '证据'],
  );
  const chinese = runGate('acceptance-records.mjs', ['--repo-root', repo]);
  assert.equal(chinese.status, 0, chinese.stderr);

  writeContract(repo, makeCells(72));
  const wrongCount = runGate('acceptance-records.mjs', ['--repo-root', repo]);
  assert.equal(wrongCount.status, 1);
  assert.match(wrongCount.stderr, /72 v1 cells; expected 73/);
});
