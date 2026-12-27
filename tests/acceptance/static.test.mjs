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
  const fixture = [
    '# Source map',
    '',
    '| cell | source | relation | license | evidence |',
    '|---|---|---|---|---|',
    '| O1-R | `Sxin0v0/obsidian-ignis-rest-api` @ `a0e793f` | 复用 | MIT | tests |',
    '| O2-W | `Nystik-gh/ignis` @ `10ad585` | 移植 | 仅语义借鉴（AGPL-3.0） | fs.js |',
    '| O9-R | `aaronsb/obsidian-mcp-plugin` @ `df5655b`; 检索 https://example.com/a https://example.com/b | 新建 | MIT | 检索记录 |',
  ].join('\n');

  it('accepts a source map that matches the expected cells', () => {
    const result = checkG3({ sourceMapText: fixture, v1Cells: ['O1-R', 'O2-W', 'O9-R'] });
    assert.equal(result.status, 'pass', JSON.stringify(result.findings, null, 2));
    assert.equal(result.refs.length, 3);
  });

  it('fails on a missing cell row, missing ref, or under-evidenced 新建 cell', () => {
    const missing = checkG3({ sourceMapText: fixture, v1Cells: ['O1-R', 'O2-W', 'O9-R', 'O4-W'] });
    assert.equal(missing.status, 'fail');
    assert.ok(missing.findings.some((f) => f.rule === 'missing-cell-row' && f.cell === 'O4-W'));

    const noRef = '| O1-R | Sxin0v0/obsidian-ignis-rest-api | 复用 | MIT | x |\n| O2-R | a/b @ c000000 | 移植 | MIT | x |\n| O3-R | d/e @ f000000 | 移植 | MIT | x |';
    const r2 = checkG3({ sourceMapText: noRef, v1Cells: ['O1-R', 'O2-R', 'O3-R'] });
    assert.ok(r2.findings.some((f) => f.rule === 'missing-ref' && f.cell === 'O1-R'));

    const weakNew = fixture.replace('https://example.com/b', 'no-link');
    const r3 = checkG3({ sourceMapText: weakNew, v1Cells: ['O1-R', 'O2-W', 'O9-R'] });
    assert.ok(r3.findings.some((f) => f.rule === 'new-cell-needs-2-evidence' && f.cell === 'O9-R'));
  });

  it('current repository check has 0 findings (blocked until DEV-156 lands)', () => {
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
