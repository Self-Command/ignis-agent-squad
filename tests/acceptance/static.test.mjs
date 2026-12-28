// S-G1-admin-plane / S-G2-hardcoding / S-G3-source-map / S-G4-secret-scan /
// S-G5-upstream-tests — static regression guards. Self-tests prove each
// scanner detects the thing it claims to detect; repo checks assert current
// tree has zero findings (targets absent ⇒ blocked, not pass).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { scanRepo, scanText } from './static/secret-scan.mjs';
import {
  scanG1,
  scanAdminFile,
  scanRuntimeFile,
  scanSkillFile,
  stripJsComments,
  isAllowedAdminPath,
} from './static/scan-g1-admin-plane.mjs';
import { scanG2, scanTextForCanaries } from './static/scan-g2-hardcoding.mjs';
import { checkG3 } from './static/check-g3-source-map.mjs';
import { checkG5 } from './static/check-g5-upstream-tests.mjs';
import { readJson } from './lib/repo.mjs';

const HIT = 'h'.repeat(24);

describe('S-G4-secret-scan', () => {
  it('detects high-signal secret shapes assembled at runtime', () => {
    const samples = [
      ['github-token', ['ghp', '_', 'a'.repeat(36)].join('')],
      ['aws-access-key', ['AKIA', 'B'.repeat(16)].join('')],
      ['sk-api-key', ['sk', '-', 'c'.repeat(30)].join('')],
      ['authorization-bearer-literal', `Authorization: Bearer ${HIT}`],
      ['ignis-key-assignment', `IGNIS_API_KEY=${HIT}`],
      ['dotenv-secret-line', `IGNIS_LOCAL_REST_API_KEY=${HIT}`],
      ['private-key-block', ['-----BEGIN ', 'RSA PRIVATE KEY-----'].join('')],
    ];
    for (const [rule, sample] of samples) {
      const found = scanText(sample, { file: 'fixture' }).some((f) => f.rule === rule);
      assert.ok(found, `secret-scan missed ${rule}`);
      const masked = scanText(sample, { file: 'fixture' });
      for (const f of masked) assert.ok(!f.preview.includes(HIT), 'preview must not echo the value');
    }
  });

  it('ignores documented placeholders and template references', () => {
    const placeholders = [
      'Authorization: Bearer ${IGNIS_API_KEY}',
      'Authorization: Bearer <apiKey>',
      'Authorization: Bearer ****',
      'IGNIS_API_KEY=<random-long-key>',
      'IGNIS_LOCAL_REST_API_KEY=your-key-here-please',
      'API_KEY=<redacted>',
    ];
    for (const sample of placeholders) {
      assert.deepEqual(scanText(sample, { file: 'fixture' }), [], `placeholder flagged: ${sample}`);
    }
  });

  it('current repository has 0 findings', () => {
    const result = scanRepo();
    assert.equal(result.status, 'pass', JSON.stringify(result.findings, null, 2));
    assert.equal(result.findings.length, 0);
  });
});

describe('S-G1-admin-plane', () => {
  it('stripJsComments removes comments but keeps string literals', () => {
    const src = "// /api/exec\nconst a = '/api/settings'; /* /api/proxy */ const b = `/api/plugins/${id}/enable`;";
    const out = stripJsComments(src);
    assert.ok(!out.includes('/api/exec'));
    assert.ok(!out.includes('/api/proxy'));
    assert.ok(out.includes("'/api/settings'"));
    assert.ok(out.includes('/api/plugins/${id}/enable'));
  });

  it('accepts only the fixed loopback whitelist entries in lib/admin.js', () => {
    assert.ok(isAllowedAdminPath('/api/settings'));
    assert.ok(isAllowedAdminPath('/api/plugins'));
    assert.ok(isAllowedAdminPath('/api/plugins/:id/enable'));
    assert.ok(isAllowedAdminPath('/api/vault/info'));
    assert.ok(isAllowedAdminPath('/api/vault/refresh'));
    assert.ok(isAllowedAdminPath('/api/vault/create'));
    assert.ok(isAllowedAdminPath('/api/vault/rename'));
    assert.ok(isAllowedAdminPath('/api/vault/remove'));
    assert.ok(isAllowedAdminPath('/api/fs/download-zip'));
    assert.ok(!isAllowedAdminPath('/api/exec'));
    assert.ok(!isAllowedAdminPath('/api/proxy'));
    assert.ok(!isAllowedAdminPath('/api/fs/readFile'));
    assert.ok(!isAllowedAdminPath('/api/vault/list'));
  });

  it('admin.js scan flags exec/proxy and any non-whitelisted admin path', () => {
    const clean = [
      "const p = '/api/settings';",
      'const e = `/api/plugins/${id}/enable`;',
      "const z = '/api/fs/download-zip';",
      '// never call /api/exec or /api/proxy',
    ].join('\n');
    assert.deepEqual(scanAdminFile('server-plugin/lib/admin.js', clean).findings, []);

    const dirty = "const p = `/api/plugins/${id}/enable`;\nconst x = '/api/exec';";
    const rules = scanAdminFile('server-plugin/lib/admin.js', dirty).findings.map((f) => f.rule);
    assert.ok(rules.includes('negative-surface-in-admin'));
    assert.ok(rules.includes('admin-path-not-whitelisted'));

    const fsDirty = "const f = '/api/fs/readFile';";
    assert.ok(
      scanAdminFile('server-plugin/lib/admin.js', fsDirty).findings.some(
        (f) => f.rule === 'admin-path-not-whitelisted',
      ),
    );
  });

  it('non-admin runtime files may not touch the admin plane or expose /exec, /proxy', () => {
    assert.deepEqual(scanRuntimeFile('server-plugin/lib/routes.js', "const a = '/vault/x';"), []);
    const findings = scanRuntimeFile(
      'server-plugin/lib/routes.js',
      "const a = '/api/vault/list';\nrouter.post('/exec', h);\nrouter.post('/proxy', h);",
    ).map((f) => f.rule);
    assert.ok(findings.includes('admin-plane-outside-admin-js'));
    assert.equal(findings.filter((r) => r.startsWith('negative-surface')).length, 2);
  });

  it('skills may not mention Ignis admin-plane URLs (contract §9.1)', () => {
    assert.deepEqual(scanSkillFile('skills/x/SKILL.md', 'call `folder_create` via MCP'), []);
    const found = scanSkillFile('skills/x/SKILL.md', 'curl /api/fs/tree and /api/exec').map((f) => f.rule);
    assert.equal(found.length, 2);
  });

  it('current repository scan has 0 findings', () => {
    const result = scanG1();
    assert.equal(result.findings.length, 0, JSON.stringify(result.findings, null, 2));
    assert.notEqual(result.status, 'fail');
  });
});

describe('S-G2-hardcoding', () => {
  it('detects acceptance canaries with identifier boundaries', () => {
    const hit = scanTextForCanaries('const VAULT = "ignis-qa-vault";', 'core.js');
    assert.equal(hit.length, 1);
    assert.equal(hit[0].kind, 'test-vault-name');
    assert.equal(scanTextForCanaries('const s = "ignis-qa-vaulting";', 'core.js').length, 0);
    assert.equal(scanTextForCanaries('const d = "QA-Acceptance/notes";', 'skill.md')[0].kind, 'test-directory-name');
    assert.equal(scanTextForCanaries('operator hualuo9700', 'skill.md').length, 1);
  });

  it('current repository scan has 0 findings', () => {
    const result = scanG2();
    assert.equal(result.findings.length, 0, JSON.stringify(result.findings, null, 2));
    assert.notEqual(result.status, 'fail');
  });
});

describe('S-G3-source-map', () => {
  const cell = (id, source) => ({ cell: id, source, isV2: false, isNegative: false });

  // Compact layout fixture (one row per cell, inline owner/repo @ ref).
  const legacyFixture = [
    '# Source map',
    '',
    '| cell | source | relation | license | evidence |',
    '|---|---|---|---|---|',
    '| O1-R | `Sxin0v0/obsidian-ignis-rest-api` @ `a0e793f` | 复用 | MIT | tests |',
    '| O2-W | `Nystik-gh/ignis` @ `10ad585` | 移植 | 仅语义借鉴（AGPL-3.0） | fs.js |',
    '| O9-R | `aaronsb/obsidian-mcp-plugin` @ `df5655b`; 检索 https://example.com/a https://example.com/b | 新建 | MIT | 检索记录 |',
  ].join('\n');
  const legacyCells = [cell('O1-R', ''), cell('O2-W', ''), cell('O9-R', '')];

  // Structured layout fixture mirroring docs/research/source-map.md §1/§4/§5/§6.
  const structuredFixture = [
    '# Source map',
    '',
    '## 1. Fixed refs',
    '',
    '| 代号 | 仓库 | 固定 ref | 完整 SHA | 许可证 | 关系 |',
    '|---|---|---|---|---|---|',
    '| **R1** | `a/one` | `aaaaaaa` | `aaaaaaa0000000000000000000000000000000` | MIT | x |',
    '| **A** | `b/two` | `bbbbbbb` | `bbbbbbb0000000000000000000000000000000` | MIT | x |',
    '| **C** | `c/three` | `ccccccc` | `ccccccc0000000000000000000000000000000` | Apache-2.0 | x |',
    '',
    '## 4. Per-cell rows',
    '',
    '| 格 | 来源 | 源仓库 @ ref | 关系 | 许可证 | 证据 | 检索证据 |',
    '|---|---|---|---|---|---|---|',
    '| O1-R | R1 | R1 @ `aaaaaaa` | 复用 | MIT | x | — |',
    '| O2-W | R1+新 | R1 @ `aaaaaaa` | 复用 + 新建 | MIT | x | N-01 |',
    '| O4-R | C | C @ `ccccccc` | 移植 | Apache-2.0 | x | — |',
    '| O1-Q | — | — | 不适用 | — | — | — |',
    '',
    '## 5. New evidence',
    '',
    '| 编号 | 覆盖的「新建」格 | 新建内容 | 检索链接 | 当日观察 | 结论与理由 |',
    '|---|---|---|---|---|---|',
    '| **N-01** | O2-W | thing | 1. [a](https://example.com/a)<br>2. [b](https://example.com/b) | 0 | no source available; built new module |',
    '',
    '## 6. v2',
    '',
    '| 行 | 格 | 处理 | 依据 |',
    '|---|---|---|---|',
    '| O5-M | x | v2 | y |',
    '',
    '## 7. other',
  ].join('\n');
  const structuredCells = [
    cell('O1-R', 'R1 复用（routes）'),
    cell('O2-W', 'R1 复用 + 新（校验）'),
    cell('O4-R', 'C 移植（pathPrefix）'),
    { cell: 'O5-M', source: 'v2', isV2: true, isNegative: false },
  ];

  it('accepts a compact source map that matches the expected cells', () => {
    const result = checkG3({ sourceMapText: legacyFixture, prdCells: legacyCells });
    assert.equal(result.status, 'pass', JSON.stringify(result.findings, null, 2));
    assert.equal(result.refs.length, 3);
  });

  it('accepts the structured source-map layout with §1/§4/§5/§6', () => {
    const result = checkG3({ sourceMapText: structuredFixture, prdCells: structuredCells });
    assert.equal(result.status, 'pass', JSON.stringify(result.findings, null, 2));
    assert.equal(result.layout, 'structured');
    assert.equal(result.refs.length, 3);
    assert.equal(result.newEvidence, 1);
  });

  it('fails on a missing cell row, missing ref, or under-evidenced 新建 cell (compact)', () => {
    const missing = checkG3({ sourceMapText: legacyFixture, prdCells: [...legacyCells, cell('O4-W', '')] });
    assert.equal(missing.status, 'fail');
    assert.ok(missing.findings.some((f) => f.rule === 'missing-cell-row' && f.cell === 'O4-W'));

    const noRef = '| O1-R | Sxin0v0/obsidian-ignis-rest-api | 复用 | MIT | x |\n| O2-R | a/b @ c000000 | 移植 | MIT | x |\n| O3-R | d/e @ f000000 | 移植 | MIT | x |';
    const r2 = checkG3({ sourceMapText: noRef, prdCells: [cell('O1-R', ''), cell('O2-R', ''), cell('O3-R', '')] });
    assert.ok(r2.findings.some((f) => f.rule === 'missing-ref' && f.cell === 'O1-R'));

    const weakNew = legacyFixture.replace('https://example.com/b', 'no-link');
    const r3 = checkG3({ sourceMapText: weakNew, prdCells: legacyCells });
    assert.ok(r3.findings.some((f) => f.rule === 'new-cell-needs-2-evidence' && f.cell === 'O9-R'));
  });

  it('fails on source-token drift, ref drift, or missing 新建 evidence (structured)', () => {
    const drift = structuredFixture.replace('| O2-W | R1+新 |', '| O2-W | R1 |');
    const r1 = checkG3({ sourceMapText: drift, prdCells: structuredCells });
    assert.ok(r1.findings.some((f) => f.rule === 'source-token-mismatch' && f.cell === 'O2-W'));

    const refDrift = structuredFixture.replace('| O4-R | C | C @ `ccccccc` |', '| O4-R | C | C @ `9999999` |');
    const r2 = checkG3({ sourceMapText: refDrift, prdCells: structuredCells });
    assert.ok(r2.findings.some((f) => f.rule === 'ref-mismatch' && f.cell === 'O4-R'));

    const noEvidence = structuredFixture.replace('| 复用 + 新建 | MIT | x | N-01 |', '| 复用 + 新建 | MIT | x | — |');
    const r3 = checkG3({ sourceMapText: noEvidence, prdCells: structuredCells });
    assert.ok(r3.findings.some((f) => f.rule === 'missing-new-evidence' && f.cell === 'O2-W'));
  });

  it('current repository check has 0 findings', () => {
    const result = checkG3();
    assert.equal(result.findings.length, 0, JSON.stringify(result.findings, null, 2));
    assert.ok(['blocked', 'pass'].includes(result.status), `unexpected status ${result.status}`);
  });
});

describe('S-G5-upstream-tests', () => {
  it('manifest pins the 8 upstream test files + 7 attribution files with sha256', () => {
    const manifest = readJson('tests/acceptance/data/upstream-tests-manifest.json');
    assert.equal(manifest.repo, 'Sxin0v0/obsidian-ignis-rest-api');
    assert.equal(manifest.ref, 'a0e793f');
    const names = Object.keys(manifest.files);
    const tests = names.filter((n) => n.startsWith('tests/'));
    assert.equal(tests.length, 8);
    assert.ok(names.includes('LICENSE'));
    assert.ok(names.includes('AUTHORS.md'));
    assert.ok(names.includes('UPSTREAM_LICENSE.md'));
    for (const [name, entry] of Object.entries(manifest.files)) {
      assert.match(entry.sha256, /^[0-9a-f]{64}$/, `${name} sha256`);
      assert.ok(entry.bytes > 0, `${name} bytes`);
    }
  });

  it('current repository check has 0 findings (blocked until DEV-152 lands)', () => {
    const result = checkG5({ run: false });
    assert.equal(result.findings.length, 0, JSON.stringify(result.findings, null, 2));
    assert.ok(['blocked', 'incomplete', 'pass'].includes(result.status), `unexpected status ${result.status}`);
  });
});
