'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const catalog = require('../server-plugin/lib/operations');
const { TOOLS } = require('../server-plugin/lib/mcp');
const engine = require('../server-plugin/lib/policy/engine');
const { makePlugin, makeTmp } = require('./helpers/harness');

const V1_CELLS = [];
for (const [o, families] of Object.entries({
  O1: 'RWMDXE', O2: 'RQWMDE', O3: 'RQWMDE', O4: 'RQWMDE', O5: 'RQWDXE', O6: 'RQWDE',
  O7: 'RQWMDE', O8: 'RWMDE', O9: 'RQWMDE', O10: 'RQE', O11: 'RWE', O12: 'RX', O13: 'RQXE', O14: 'RWE', O15: 'RQDE', O16: 'RX',
})) {
  for (const f of families) V1_CELLS.push(`${o}-${f}`);
}
const V2_CELLS = ['O5-M', 'O6-M', 'O8-Q', 'O9-X', 'O11-X', 'O11-M/D', 'O16-M', 'O14-X'];

test('catalog registers 81 ops / 79 fixed MCP tools and covers all 73 v1 cells', () => {
  const ops = catalog.all();
  assert.equal(ops.length, 81);
  assert.equal(ops.filter((o) => o.mcp && !o.dynamic).length, 79);
  assert.equal(catalog.coreOps().length, 79);
  assert.equal(V1_CELLS.length, 73);
  const covered = new Set();
  for (const op of ops) for (const cell of op.cells) covered.add(cell);
  for (const cell of V1_CELLS) assert.ok(covered.has(cell), `missing cell ${cell}`);
  for (const cell of covered) assert.ok(V1_CELLS.includes(cell), `non-v1 cell in catalog: ${cell}`);
  for (const cell of V2_CELLS) assert.equal(covered.has(cell), false);
  assert.deepEqual([...covered].sort(), [...V1_CELLS].sort());
});

test('every catalog op has a unique MCP name; fixed tools = 18 upstream + 61 new', () => {
  const names = catalog.coreOps().filter((o) => o.mcp).map((o) => o.mcp);
  assert.equal(new Set(names).size, 79);
  const derived = catalog.mcpTools();
  assert.equal(derived.length, 61);
  const upstream = new Set(TOOLS.map((t) => t.name));
  assert.equal(upstream.size, 18);
  for (const tool of derived) assert.equal(upstream.has(tool.name), false, `new tool duplicates upstream ${tool.name}`);
  const all = new Set([...names, ...upstream]);
  assert.equal(all.size, 79);
});

test('upstream 18 MCP tool annotations are preserved verbatim (§1.10)', () => {
  const byName = Object.fromEntries(TOOLS.map((t) => [t.name, t.annotations]));
  const destructive = ['vault_write', 'vault_write_binary', 'vault_patch', 'vault_delete', 'vault_move', 'vault_copy', 'command_execute'];
  for (const name of destructive) assert.equal(byName[name].destructiveHint, true, name);
  assert.equal(byName.open_file.idempotentHint, false);
  assert.equal(byName.vault_append.destructiveHint, false);
  assert.equal(byName.vault_list.readOnlyHint, true);
});

test('capability.list self-describes core ops, adapters, and policy', async () => {
  const dir = makeTmp();
  const plugin = makePlugin({ vaults: { vault: dir } });
  const cap = await engine.runOp(plugin, 'capability.list', { transport: 'rest', params: {} });
  assert.equal(cap.apiVersion, '1');
  assert.equal(cap.plugin.id, 'local-rest-api');
  assert.equal(cap.vault, 'vault');
  assert.equal(cap.coreOps.length, 79);
  assert.equal(cap.coreOps.some((o) => o.op === 'extension.route'), false);
  assert.ok(cap.coreOps.some((o) => o.op === 'folder.create' && o.mcp === 'folder_create' && o.rest.method === 'POST'));
  const auditOp = cap.coreOps.find((o) => o.op === 'audit.read');
  assert.deepEqual(auditOp.cells, []);
  assert.equal(auditOp.ac, 'AC-G4');
  assert.equal(cap.adapters.length, 1);
  assert.equal(cap.adapters[0].id, 'dataview');
  assert.equal(cap.adapters[0].sourcePlugin, 'dataview');
  assert.equal(cap.adapters[0].available, false);
  assert.equal(cap.adapters[0].unavailableReason, 'bridge_offline');
  assert.deepEqual(cap.adapters[0].operations.map((o) => o.op), ['dataview.detect', 'dataview.query']);
  assert.deepEqual(cap.policy, { readOnly: false, allowVaultDelete: false, confirmDestructive: true, adminEnabled: true, allowPublicRoutes: false });
});

test('negative surface: no eval/exec/proxy op exists in the catalog', () => {
  const ops = catalog.all();
  for (const op of ops) {
    assert.equal(/eval|\/api\/exec|\/api\/proxy|\bexec\b/.test(op.op), false, op.op);
  }
  const restPaths = ops.map((o) => (o.rest && o.rest.path) || '').join(' ');
  assert.equal(/exec|\/proxy/.test(restPaths), false);
});
