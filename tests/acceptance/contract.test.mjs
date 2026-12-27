// S-CONTRACT — invariants the plugin API contract (PR #4) must keep for the
// acceptance matrix to mean anything: 73/73 v1 cells covered, no v2/negative
// cells registered as ops, catalog §5 ⇄ coverage §8 agree, upstream 18 tool
// annotations preserved, negative surface explicit.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loadProjectSpecs } from './lib/load.mjs';

const { prd, contract, matrix } = loadProjectSpecs();
const v1CellSet = new Set(matrix.v1Cells.map((c) => c.cell));
const v2CellSet = new Set(matrix.v2Cells.map((c) => c.cell));
const catalogByOp = new Map(contract.catalog.map((op) => [op.op, op]));

describe('contract §5 operation catalog', () => {
  it('registers exactly the 73 v1 cells and nothing from v2 / negative / horizontal ACs', () => {
    const catalogCells = new Set(contract.catalog.flatMap((op) => op.cells));
    assert.equal(catalogCells.size, 73);
    for (const cell of catalogCells) {
      assert.ok(v1CellSet.has(cell), `catalog cell ${cell} is not a v1 matrix cell`);
      assert.ok(!v2CellSet.has(cell), `v2 cell ${cell} must not register an op`);
      assert.notEqual(cell, 'O14-X');
    }
    for (const cell of v1CellSet) {
      assert.ok(catalogCells.has(cell), `v1 cell ${cell} has no catalog op`);
    }
  });

  it('keeps audit.read as the only non-matrix op (cells: [], ac: AC-G4)', () => {
    const nonMatrix = contract.catalog.filter((op) => op.cells.length === 0);
    assert.deepEqual(nonMatrix.map((op) => op.op), ['audit.read']);
    const audit = nonMatrix[0];
    assert.match(audit.rest, /GET \/audit/);
    assert.equal(audit.mcp, 'audit_list');
    assert.equal(audit.mutating, false);
  });

  it('has unique op ids and unique MCP tool names for non-dynamic ops', () => {
    const opIds = contract.catalog.map((op) => op.op);
    assert.equal(new Set(opIds).size, opIds.length, 'duplicate op id');
    const dynamic = new Set(['extension.route', 'extension.tool']);
    const toolNames = contract.catalog.filter((op) => !dynamic.has(op.op)).map((op) => op.mcp);
    for (const name of toolNames) {
      assert.match(name, /^[a-z][a-z0-9_]*$/, `invalid MCP tool name: ${name}`);
    }
    assert.equal(new Set(toolNames).size, toolNames.length, 'duplicate MCP tool name');
  });

  it('gives every op an id, cell binding, REST and MCP entry', () => {
    for (const op of contract.catalog) {
      assert.ok(op.op.length > 0);
      assert.ok(op.rest.length > 0, `${op.op} has no REST entry`);
      assert.ok(op.mcp.length > 0, `${op.op} has no MCP entry`);
      assert.ok(['true', 'false', 'dynamic'].includes(String(op.mutating)) || typeof op.mutating === 'boolean');
    }
  });

  it('catalog §5 and coverage §8 agree on op ⇄ cell in both directions', () => {
    const reverse = new Map();
    for (const op of contract.catalog) {
      for (const cell of op.cells) {
        if (!reverse.has(cell)) reverse.set(cell, []);
        reverse.get(cell).push(op.op);
      }
    }
    for (const row of contract.coverage) {
      if (row.cell === 'O14-X') {
        assert.deepEqual(row.ops, [], 'O14-X must have no entry op');
        continue;
      }
      const fromCatalog = [...(reverse.get(row.cell) || [])].sort();
      const fromCoverage = [...row.ops].sort();
      assert.deepEqual(
        fromCoverage,
        fromCatalog,
        `§5/§8 mismatch for ${row.cell}: coverage=[${fromCoverage}] catalog=[${fromCatalog}]`,
      );
    }
  });
});

describe('contract §8 coverage matrix', () => {
  it('lists 73 v1 cells + the negative O14-X row with the same ACs as PRD §8.2', () => {
    const covV1 = contract.coverage.filter((r) => r.cell !== 'O14-X');
    assert.equal(covV1.length, 73);
    const covAcs = new Set();
    for (const row of covV1) {
      assert.equal(row.acs.length, 1, `${row.cell} must map to one AC`);
      covAcs.add(row.acs[0]);
      const prdCell = prd.cells.find((c) => c.cell === row.cell);
      assert.ok(prdCell, `contract cell ${row.cell} missing in PRD §8.2`);
      assert.deepEqual(row.acs, prdCell.acs, `${row.cell} AC differs between PRD and contract`);
    }
    assert.equal(covAcs.size, 72);
    const neg = contract.coverage.find((r) => r.cell === 'O14-X');
    assert.ok(neg, 'O14-X negative row present in contract §8');
    assert.deepEqual(neg.acs, ['AC-O14X']);
    assert.deepEqual(neg.errors, [40400]);
  });

  it('every catalog op with cells appears in §8 and vice versa', () => {
    const coverageOps = new Set(contract.coverage.flatMap((r) => r.ops));
    const catalogOps = new Set(
      contract.catalog.filter((op) => op.cells.length > 0).map((op) => op.op),
    );
    for (const op of catalogOps) {
      assert.ok(coverageOps.has(op), `catalog op ${op} missing from §8 coverage matrix`);
    }
    for (const op of coverageOps) {
      assert.ok(catalogOps.has(op), `§8 op ${op} missing from §5 catalog`);
    }
  });

  it('lists actionable error codes for every cell', () => {
    for (const row of contract.coverage) {
      if (row.cell === 'O14-X') continue;
      assert.ok(row.errors.length > 0, `${row.cell} has no error codes`);
      for (const code of row.errors) assert.match(String(code), /^\d{5}$/);
    }
  });
});

describe('contract §1.10 + §11 invariants', () => {
  it('preserves all 18 upstream MCP tools with their annotations', () => {
    assert.equal(contract.upstreamTools.length, 18);
    const names = contract.upstreamTools.map((t) => t.tool);
    assert.equal(new Set(names).size, 18);
    const required = [
      'vault_list', 'vault_read', 'vault_read_binary', 'vault_get_document_map',
      'vault_write', 'vault_write_binary', 'vault_append', 'vault_patch',
      'vault_delete', 'vault_move', 'vault_copy', 'active_file_get_path',
      'search_query', 'search_simple', 'tag_list', 'command_list',
      'command_execute', 'open_file',
    ];
    assert.deepEqual([...names].sort(), [...required].sort());
    const catalogMcp = new Set(contract.catalog.map((op) => op.mcp));
    for (const name of names) assert.ok(catalogMcp.has(name), `upstream tool ${name} missing from catalog`);
    for (const t of contract.upstreamTools) {
      assert.ok(['true', 'false'].includes(t.readOnlyHint), `${t.tool} readOnlyHint`);
      assert.ok(['true', 'false'].includes(t.destructiveHint), `${t.tool} destructiveHint`);
      assert.ok(['true', 'false'].includes(t.idempotentHint), `${t.tool} idempotentHint`);
      assert.equal(t.openWorldHint, 'false', `${t.tool} openWorldHint`);
    }
  });

  it('negative surface §11 excludes /api/exec, /api/proxy and arbitrary eval', () => {
    assert.equal(contract.negative.mentionsExec, true);
    assert.equal(contract.negative.mentionsProxy, true);
    assert.equal(contract.negative.mentionsEval, true);
    assert.equal(contract.negative.mentionsLoopbackWhitelist, true);
    for (const op of contract.catalog) {
      if (['extension.route', 'extension.tool'].includes(op.op)) continue;
      assert.ok(
        !/\/exec\b|\/proxy\b|\beval\b/i.test(op.rest),
        `op ${op.op} exposes a forbidden admin surface in REST mapping`,
      );
      assert.ok(!/\bexec\b|\beval\b|\bproxy\b/i.test(op.mcp), `op ${op.op} exposes a forbidden MCP tool name`);
    }
    const audit = catalogByOp.get('audit.read');
    assert.ok(audit, 'audit.read present');
  });
});
