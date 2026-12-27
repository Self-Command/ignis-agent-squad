'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const engine = require('../server-plugin/lib/policy/engine');
const { CODES } = require('../server-plugin/lib/api-error');
const { makePlugin, makeTmp, makeFakeAdmin, makeRpc } = require('./helpers/harness');

function expectCode(fn, code) {
  return assert.rejects(fn, (e) => {
    assert.equal(e.errorCode, code, `expected ${code}, got ${e.errorCode} (${e.message})`);
    return true;
  });
}

test('read-only mode rejects mutating ops with 40301 before parameter validation', async () => {
  const dir = makeTmp();
  const plugin = makePlugin({ vaults: { vault: dir }, config: { readOnly: true } });
  await expectCode(() => engine.runOp(plugin, 'folder.create', { transport: 'rest', params: { path: '' } }), CODES.READ_ONLY_MODE);
  await expectCode(() => engine.runOp(plugin, 'note.write', { transport: 'rest', params: { path: '', body: 'x' } }), CODES.READ_ONLY_MODE);
  await expectCode(() => engine.runOp(plugin, 'vault.delete', { transport: 'rest', params: {} }), CODES.READ_ONLY_MODE);
  // read ops still work
  const listed = await engine.runOp(plugin, 'folder.list', { transport: 'rest', params: { path: '' } });
  assert.deepEqual(listed.value.files, []);
  // extension.route fails closed; extension.tool needs readOnlyHint=true
  await expectCode(() => engine.runExtension(plugin, 'extension.route', { transport: 'rest', vaultId: 'vault', mutating: true, execute: async () => ({}) }), CODES.READ_ONLY_MODE);
  await expectCode(() => engine.runExtension(plugin, 'extension.tool', { transport: 'mcp', vaultId: 'vault', mutating: true, execute: async () => ({}) }), CODES.READ_ONLY_MODE);
  const ok = await engine.runExtension(plugin, 'extension.tool', { transport: 'mcp', vaultId: 'vault', mutating: false, execute: async () => ({ ok: true }) });
  assert.deepEqual(ok, { ok: true });
});

test('path gate enforces structural, reserved, whitelist, and allow/deny policies', async () => {
  const dir = makeTmp();
  const plugin = makePlugin({ vaults: { vault: dir } });
  const run = (op, params) => engine.runOp(plugin, op, { transport: 'rest', params });
  await expectCode(() => run('note.write', { path: '../escape.md', content: 'x' }), CODES.PATH_TRAVERSAL_NOT_ALLOWED);
  await expectCode(() => run('note.write', { path: '/abs.md', content: 'x' }), CODES.PATH_TRAVERSAL_NOT_ALLOWED);
  await expectCode(() => run('note.write', { path: '.git/config', content: 'x' }), CODES.PATH_FORBIDDEN);
  await expectCode(() => run('note.read', { path: '.trash/foo.md' }), CODES.PATH_FORBIDDEN);
  await expectCode(() => run('note.write', { path: '.obsidian/workspace.json', content: '{}' }), CODES.PATH_FORBIDDEN);
  await expectCode(() => run('note.read', { path: '.obsidian/workspace.json' }), CODES.PATH_FORBIDDEN);
  // whitelist config path is allowed for its dedicated op
  const res = await run('property.types.set', { types: { status: 'text' } });
  assert.equal(res.ok, true);
  assert.equal(res.needsReload, true);
  assert.equal(fs.readFileSync(path.join(dir, '.obsidian', 'types.json'), 'utf8').includes('"status": "text"'), true);

  const denied = makePlugin({ vaults: { vault: dir }, config: { pathPolicy: { deny: ['secret/**'] } } });
  await expectCode(() => engine.runOp(denied, 'note.write', { transport: 'rest', params: { path: 'secret/a.md', content: 'x' } }), CODES.PATH_FORBIDDEN);
  const allowed = makePlugin({ vaults: { vault: dir }, config: { pathPolicy: { allow: ['notes/**'] } } });
  await expectCode(() => engine.runOp(allowed, 'note.write', { transport: 'rest', params: { path: 'other/a.md', content: 'x' } }), CODES.PATH_FORBIDDEN);
  const ok = await engine.runOp(allowed, 'note.write', { transport: 'rest', params: { path: 'notes/a.md', content: 'x' } });
  assert.equal(ok.message, 'OK');
});

test('confirm gate: vault delete disabled by default, confirm must equal target exactly', async () => {
  const dir = makeTmp();
  const admin = makeFakeAdmin();
  const plugin = makePlugin({ vaults: { vault: dir }, admin });
  await expectCode(() => engine.runOp(plugin, 'vault.delete', { transport: 'rest', params: { confirm: 'vault' } }), CODES.VAULT_DELETE_DISABLED);
  assert.equal(admin.calls.length, 0);

  const enabled = makePlugin({ vaults: { vault: dir }, admin, config: { allowVaultDelete: true } });
  await expectCode(() => engine.runOp(enabled, 'vault.delete', { transport: 'rest', params: {} }), CODES.CONFIRM_REQUIRED);
  await expectCode(() => engine.runOp(enabled, 'vault.delete', { transport: 'rest', params: { confirm: 'Vault' } }), CODES.CONFIRM_MISMATCH);
  const ok = await engine.runOp(enabled, 'vault.delete', { transport: 'rest', params: { confirm: 'vault' } });
  assert.equal(ok.ok, true);
  assert.equal(admin.calls.some((c) => c[0] === 'vaultRemove' && c[1] === 'vault'), true);

  await engine.runOp(plugin, 'note.write', { transport: 'rest', params: { path: 'a.md', content: 'hi' } });
  await expectCode(() => engine.runOp(plugin, 'file.delete', { transport: 'rest', params: { path: 'a.md', permanent: true } }), CODES.CONFIRM_REQUIRED);
  await expectCode(() => engine.runOp(plugin, 'file.delete', { transport: 'rest', params: { path: 'a.md', permanent: true, confirm: 'other.md' } }), CODES.CONFIRM_MISMATCH);
  assert.equal(fs.existsSync(path.join(dir, 'a.md')), true);
  const del = await engine.runOp(plugin, 'file.delete', { transport: 'rest', params: { path: 'a.md', permanent: true, confirm: 'a.md' } });
  assert.equal(del.message, 'OK');
  assert.equal(del.permanent, true);
  assert.equal(fs.existsSync(path.join(dir, 'a.md')), false);
  // non-permanent delete is recoverable and needs no confirm
  await engine.runOp(plugin, 'note.write', { transport: 'rest', params: { path: 'b.md', content: 'hi' } });
  const trashed = await engine.runOp(plugin, 'file.delete', { transport: 'rest', params: { path: 'b.md' } });
  assert.match(trashed.trashedTo, /^\.trash\/b\.md$/);
  // trash purge requires confirm = vault id for all=true
  await expectCode(() => engine.runOp(plugin, 'trash.purge', { transport: 'rest', params: { all: true } }), CODES.CONFIRM_REQUIRED);
  await expectCode(() => engine.runOp(plugin, 'trash.purge', { transport: 'rest', params: { all: true, confirm: 'nope' } }), CODES.CONFIRM_MISMATCH);
  const purged = await engine.runOp(plugin, 'trash.purge', { transport: 'rest', params: { all: true, confirm: 'vault' } });
  assert.equal(purged.count, 1);
});

test('audit records intent/result for writes, result-only for rejections, and never records bodies', async () => {
  const dir = makeTmp();
  const plugin = makePlugin({ vaults: { vault: dir } });
  await engine.runOp(plugin, 'note.write', { transport: 'rest', params: { path: 'log.md', content: 'top-secret-body' }, requestId: 'req-write-1' });
  const lines = fs.readFileSync(path.join(plugin.ctx.dataDir, 'audit.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const intent = lines.find((r) => r.requestId === 'req-write-1' && r.phase === 'intent');
  const result = lines.find((r) => r.requestId === 'req-write-1' && r.phase === 'result');
  assert.ok(intent && result);
  assert.equal(intent.outcome, 'attempt');
  assert.equal(result.outcome, 'ok');
  assert.deepEqual(intent.cells, ['O3-W', 'O3-E', 'O5-E', 'O9-W']);
  assert.equal(intent.op, 'note.write');
  assert.equal(intent.transport, 'rest');
  assert.equal(JSON.stringify(lines).includes('top-secret-body'), false);

  // rejection: no intent, one result error record
  const before = lines.length;
  await expectCode(() => engine.runOp(plugin, 'note.write', { transport: 'rest', params: { path: '../x', content: 'nope' }, requestId: 'req-reject-1' }), CODES.PATH_TRAVERSAL_NOT_ALLOWED);
  const after = fs.readFileSync(path.join(plugin.ctx.dataDir, 'audit.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const mine = after.slice(before);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].phase, 'result');
  assert.equal(mine[0].outcome, 'error');
  assert.equal(mine[0].errorCode, CODES.PATH_TRAVERSAL_NOT_ALLOWED);

  // audit.read returns newest first and does not itself write read audit
  const read = await engine.runOp(plugin, 'audit.read', { transport: 'rest', params: { op: 'note.write', limit: 10, offset: 0 } });
  assert.ok(read.total >= 3);
  assert.equal(read.items[0].ts >= read.items[read.items.length - 1].ts, true);
});

test('audit fail-closed: write refused with 50305 when intent cannot be written', async () => {
  const dir = makeTmp();
  const plugin = makePlugin({ vaults: { vault: dir } });
  const fileAsDir = path.join(dir, 'not-a-dir');
  fs.writeFileSync(fileAsDir, 'x');
  plugin.audit.dataDir = fileAsDir;
  await expectCode(() => engine.runOp(plugin, 'note.write', { transport: 'rest', params: { path: 'a.md', content: 'x' } }), CODES.AUDIT_UNAVAILABLE);
  assert.equal(fs.existsSync(path.join(dir, 'a.md')), false);
});

test('vault resolution: not enabled -> 40401, ambiguous -> 40097, invalid vault name -> 40096', async () => {
  const a = makeTmp();
  const b = makeTmp();
  const one = makePlugin({ vaults: { vault: a } });
  await expectCode(() => engine.runOp(one, 'folder.list', { transport: 'rest', vaultArg: 'missing', params: { path: '' } }), CODES.VAULT_NOT_FOUND);
  const two = makePlugin({ vaults: { a, b } });
  await expectCode(() => engine.runOp(two, 'folder.list', { transport: 'rest', params: { path: '' } }), CODES.VAULT_AMBIGUOUS);
  const noVault = makePlugin({ vaults: {} });
  await expectCode(() => engine.runOp(noVault, 'folder.list', { transport: 'rest', params: { path: '' } }), CODES.NO_VAULT_ENABLED);
  await expectCode(() => engine.runOp(one, 'vault.info', { transport: 'rest', vaultName: '../x', params: {} }), CODES.INVALID_NAME);
});

test('admin.enabled=false blocks loopback ops (O1 lifecycle/export, O14) with 40306 but not vault.list', async () => {
  const dir = makeTmp();
  const plugin = makePlugin({ vaults: { vault: dir }, config: { admin: { enabled: false }, allowVaultDelete: true } });
  for (const op of ['vault.info', 'vault.create', 'vault.rename', 'vault.delete', 'vault.refresh', 'vault.export', 'folder.export', 'server.settings.get', 'server.plugins.list', 'server.settings.update', 'server.plugins.enable', 'server.plugins.disable']) {
    const params = op === 'vault.create' ? { name: 'demo' } : op === 'vault.delete' ? { confirm: 'vault' } : op === 'server.settings.update' ? { settings: {} } : op.startsWith('server.plugins.e') || op.startsWith('server.plugins.d') ? { id: 'local-rest-api' } : {};
    await expectCode(() => engine.runOp(plugin, op, { transport: 'rest', params }), CODES.ADMIN_DISABLED);
  }
  const listed = await engine.runOp(plugin, 'vault.list', { transport: 'rest', params: {} });
  assert.deepEqual(listed.vaults, ['vault']);
});

test('audit false: reads are not recorded unless audit.reads=true', async () => {
  const dir = makeTmp();
  const plugin = makePlugin({ vaults: { vault: dir } });
  await engine.runOp(plugin, 'folder.list', { transport: 'rest', params: { path: '' } });
  assert.equal(fs.existsSync(path.join(plugin.ctx.dataDir, 'audit.jsonl')), false);
  const plugin2 = makePlugin({ vaults: { vault: dir }, config: { audit: { reads: true } } });
  await engine.runOp(plugin2, 'folder.list', { transport: 'rest', params: { path: '' } });
  const lines = fs.readFileSync(path.join(plugin2.ctx.dataDir, 'audit.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.length, 1);
  assert.equal(lines[0].phase, 'result');
  assert.equal(lines[0].op, 'folder.list');
});
