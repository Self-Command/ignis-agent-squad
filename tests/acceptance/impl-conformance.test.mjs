// S-IMPL-CONFORMANCE — the shipped Operation Catalog must match the API
// contract §5/§8 one-to-one: same 81 ops, same cells, same MCP names, same
// mutating/confirmGate declarations, same REST bindings. Runs only when the
// plugin fork is present (skips with an explicit reason before DEV-152 lands).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { loadProjectSpecs } from './lib/load.mjs';
import { REPO_ROOT, FORK_DIR, exists } from './lib/repo.mjs';

const require = createRequire(import.meta.url);
const OPS_ENTRY = `${FORK_DIR}/server-plugin/lib/operations/index.js`;
const hasFork = exists(OPS_ENTRY) && exists(`${FORK_DIR}/package.json`);
const skip = hasFork ? false : 'plugin fork absent (DEV-152 / PR #10 pending)';
const implMod = hasFork ? require(path.join(REPO_ROOT, ...OPS_ENTRY.split('/'))) : null;
const implOps = implMod ? implMod.all() : [];
const implByOp = new Map(implOps.map((op) => [op.op, op]));

const { contract, matrix } = loadProjectSpecs();
const contractByOp = new Map(contract.catalog.map((op) => [op.op, op]));

function parseContractRest(rest) {
  const cleaned = String(rest).replace(/`/g, '').trim();
  const m = /^(GET|POST|PUT|PATCH|DELETE|MOVE|COPY|HEAD)\s+(\S+)/.exec(cleaned);
  if (!m) return null;
  let p = m[2].replace(/（[^）]*）$/, '').split('?')[0];
  if (!/^\/[A-Za-z0-9_\-{}/.]*$/.test(p)) return null;
  return { method: m[1], path: p };
}

describe('implementation Operation Catalog ⇄ contract §5/§8 conformance', { skip }, () => {
  it('registers the same 81 ops as the contract (no extra, no missing)', () => {
    assert.equal(implOps.length, 81);
    assert.equal(contract.catalog.length, 81);
    const implIds = implOps.map((o) => o.op).sort();
    const conIds = contract.catalog.map((o) => o.op).sort();
    assert.deepEqual(implIds, conIds);
  });

  it('covers exactly the 73 v1 cells, with no v2 or negative cell registered', () => {
    const covered = new Set(implOps.flatMap((op) => op.cells));
    const v1 = matrix.v1Cells.map((c) => c.cell).sort();
    assert.deepEqual([...covered].sort(), v1);
    for (const cell of matrix.v2Cells.map((c) => c.cell)) assert.equal(covered.has(cell), false, `v2 cell ${cell}`);
    assert.equal(covered.has('O14-X'), false);
  });

  it('keeps op → cells, MCP name, mutating and confirmGate identical to the contract', () => {
    const problems = [];
    for (const [opId, con] of contractByOp) {
      const impl = implByOp.get(opId);
      if (!impl) {
        problems.push(`${opId}: missing in implementation`);
        continue;
      }
      if (JSON.stringify(impl.cells) !== JSON.stringify(con.cells)) {
        problems.push(`${opId}: cells impl=${JSON.stringify(impl.cells)} contract=${JSON.stringify(con.cells)}`);
      }
      if (con.mutating !== 'dynamic' && impl.mutating !== con.mutating) {
        problems.push(`${opId}: mutating impl=${impl.mutating} contract=${con.mutating}`);
      }
      if (con.confirmGate !== 'dynamic' && impl.confirmGate !== con.confirmGate) {
        problems.push(`${opId}: confirmGate impl=${impl.confirmGate} contract=${con.confirmGate}`);
      }
      if (con.mcp && !/^(?:—|动态)/.test(con.mcp) && impl.mcp !== con.mcp) {
        problems.push(`${opId}: mcp impl=${impl.mcp} contract=${con.mcp}`);
      }
    }
    assert.deepEqual(problems, []);
  });

  it('matches REST method/path for every op whose contract REST binding is a single endpoint', () => {
    const problems = [];
    let compared = 0;
    for (const [opId, con] of contractByOp) {
      const parsed = parseContractRest(con.rest);
      if (!parsed) continue;
      const impl = implByOp.get(opId);
      const implRest = impl && impl.rest ? impl.rest : null;
      compared += 1;
      if (!implRest || implRest.method !== parsed.method || implRest.path !== parsed.path) {
        problems.push(
          `${opId}: rest impl=${implRest ? `${implRest.method} ${implRest.path}` : 'none'} contract=${parsed.method} ${parsed.path}`,
        );
      }
    }
    assert.ok(compared >= 70, `expected ≥70 comparable REST bindings, compared ${compared}`);
    assert.deepEqual(problems, []);
  });

  it('exposes 79 fixed MCP tools: 18 upstream + 61 new, all unique', () => {
    const core = implMod.coreOps();
    assert.equal(core.length, 79);
    assert.equal(implMod.mcpTools().length, 61);
    const names = core.filter((o) => o.mcp).map((o) => o.mcp);
    assert.equal(new Set(names).size, 79);
    for (const upstream of [
      'vault_list', 'vault_read', 'vault_write', 'vault_patch', 'vault_move', 'vault_copy',
      'vault_delete', 'vault_get_document_map', 'search_query', 'search_simple', 'tag_list',
      'command_list', 'command_execute', 'open_file', 'active_file_get_path', 'vault_append',
      'vault_read_binary', 'vault_write_binary',
    ]) {
      assert.ok(names.includes(upstream), `upstream tool ${upstream} missing from catalog`);
    }
  });

  it('keeps audit.read as the only non-matrix op', () => {
    const empty = implOps.filter((op) => op.cells.length === 0).map((op) => op.op);
    assert.deepEqual(empty, ['audit.read']);
    const audit = implByOp.get('audit.read');
    assert.equal(audit.rest && audit.rest.method, 'GET');
    assert.equal(audit.rest && audit.rest.path, '/audit');
    assert.equal(audit.mcp, 'audit_list');
    assert.equal(audit.mutating, false);
  });
});
