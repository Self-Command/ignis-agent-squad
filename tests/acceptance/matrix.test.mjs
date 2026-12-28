// S-MATRIX — AC 1:1 acceptance matrix: spec counts, PRD §10 cross-check,
// §5/§8 consistency, and generated-doc drift.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadProjectSpecs } from './lib/load.mjs';
import {
  EXPECTED_COUNTS,
  EXPECTED_V2_CELLS,
  renderMatrixDoc,
} from './lib/matrix.mjs';
import { MATRIX_DOC_PATH, abs } from './lib/repo.mjs';

const specs = loadProjectSpecs();
const { prd, contract, matrix, extraTests, staticChecks } = specs;

describe('PRD counts and AC inventory (PR #5 errata: 73 v1 cells / 72 v1 AC)', () => {
  it('has exactly 73 v1 cells, 7 v2 rows and 1 negative cell', () => {
    assert.equal(matrix.counts.v1Cells, EXPECTED_COUNTS.v1Cells);
    assert.equal(matrix.counts.v2Cells, EXPECTED_COUNTS.v2Cells);
    assert.equal(matrix.counts.negativeCells, EXPECTED_COUNTS.negativeCells);
    assert.equal(prd.cells.length, 81);
  });

  it('lists the 7 v2 cells from PRD §8.2', () => {
    assert.deepEqual(
      prd.cells.filter((c) => c.isV2).map((c) => c.cell),
      EXPECTED_V2_CELLS,
    );
  });

  it('has 72 distinct v1 ACs; O6-W and O6-D share AC-O6W', () => {
    const v1 = prd.cells.filter((c) => !c.isV2 && !c.isNegative);
    const acs = new Set(v1.flatMap((c) => c.acs));
    assert.equal(acs.size, 72);
    const o6w = v1.find((c) => c.cell === 'O6-W');
    const o6d = v1.find((c) => c.cell === 'O6-D');
    assert.deepEqual(o6w.acs, ['AC-O6W']);
    assert.deepEqual(o6d.acs, ['AC-O6W']);
    for (const cell of v1) {
      assert.equal(cell.acs.length, 1, `${cell.cell} must map to exactly one AC`);
      assert.match(cell.acs[0], /^AC-O\d+[A-Z]$/, `${cell.cell} AC id shape`);
    }
  });

  it('defines the negative cell O14-X → AC-O14X', () => {
    const neg = prd.cells.find((c) => c.cell === 'O14-X');
    assert.ok(neg, 'O14-X row present in PRD §8.2');
    assert.deepEqual(neg.acs, ['AC-O14X']);
    assert.equal(neg.isV2, false);
  });

  it('PRD §10 summary table agrees with §8.2, §9 and §7.1', () => {
    const areaRows = prd.summary.filter((r) => !r.range);
    assert.equal(areaRows.length, 16, '16 object areas in PRD §10');
    const summaryV1 = new Set(areaRows.flatMap((r) => r.explicit).filter((ac) => ac !== 'AC-O14X'));
    const v1FromCells = new Set(
      prd.cells.filter((c) => !c.isV2 && !c.isNegative).flatMap((c) => c.acs),
    );
    assert.deepEqual([...summaryV1].sort(), [...v1FromCells].sort());

    const negFromCells = prd.cells.filter((c) => c.isNegative).flatMap((c) => c.acs);
    for (const ac of negFromCells) {
      assert.ok(
        areaRows.some((r) => r.explicit.includes(ac)),
        `§10 must list negative AC ${ac}`,
      );
    }

    const expand = (range) => {
      const out = [];
      for (let i = Number(range[2]); i <= Number(range[3]); i += 1) out.push(`AC-${range[1]}${i}`);
      return out;
    };
    const eRow = prd.summary.find((r) => r.range && r.range[1] === 'E');
    const gRow = prd.summary.find((r) => r.range && r.range[1] === 'G');
    assert.ok(eRow, '§10 has AC-E1…AC-E8 range row');
    assert.ok(gRow, '§10 has AC-G1…AC-G7 range row');
    const eExpected = expand(eRow.range);
    const gExpected = expand(gRow.range);
    assert.equal(eExpected.length, 8);
    assert.equal(gExpected.length, 7);
    for (const ac of eExpected) assert.ok(prd.acceptance[ac], `§9 must define ${ac}`);
    for (const ac of gExpected) assert.ok(prd.acceptance[ac], `§9 must define ${ac}`);
  });

  it('PRD §9 defines E1–E8 entries and G1–G7 constraints', () => {
    assert.deepEqual(
      prd.extensions.map((e) => e.id),
      ['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8'],
    );
    assert.deepEqual(
      prd.guardrails.map((g) => g.id),
      ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7'],
    );
    for (const g of prd.guardrails) assert.equal(g.ac, `AC-${g.id}`);
  });
});

describe('acceptance matrix is 1:1 with every AC', () => {
  it('has 88 AC rows: 72 v1 + 1 negative + 8 extension + 7 guardrail', () => {
    assert.equal(matrix.allAcs.length, EXPECTED_COUNTS.totalAcs);
    assert.equal(matrix.cellAcs.filter((r) => r.kind === 'cell').length, 72);
    assert.equal(matrix.cellAcs.filter((r) => r.kind === 'negative').length, 1);
    assert.equal(matrix.extensionAcs.length, 8);
    assert.equal(matrix.guardrailAcs.length, 7);
    const acs = matrix.allAcs.map((r) => r.ac);
    assert.equal(new Set(acs).size, acs.length, 'AC ids unique in matrix');
  });

  it('maps every v1 cell to an AC and every AC row carries acceptance text', () => {
    const coveredCells = new Set(
      matrix.cellAcs.filter((r) => r.kind === 'cell').flatMap((r) => r.cells),
    );
    for (const cell of matrix.v1Cells) {
      assert.ok(coveredCells.has(cell.cell), `${cell.cell} missing from matrix`);
    }
    assert.equal(coveredCells.size, 73);
    for (const row of matrix.allAcs) {
      assert.ok(row.acceptance && row.acceptance.length > 0, `${row.ac} has no acceptance text`);
      assert.ok(row.tests.length > 0, `${row.ac} has no verification/test binding`);
    }
  });

  it('binds every non-negative cell AC to at least one catalog op', () => {
    for (const row of matrix.cellAcs) {
      if (row.kind === 'negative') {
        assert.equal(row.ops.length, 0, 'AC-O14X has no entry op');
        continue;
      }
      assert.ok(row.ops.length > 0, `${row.ac} has no entry op`);
      for (const op of row.ops) {
        assert.ok(op.known, `${row.ac} references unknown op ${op.op}`);
        assert.ok(op.rest.length > 0, `${op.op} has no REST mapping`);
      }
      assert.ok(row.tests.includes(`R-${row.ac}`), `${row.ac} has no runtime test id`);
    }
  });

  it('extra tests and static checks only reference existing ACs', () => {
    const acSet = new Set(matrix.allAcs.map((r) => r.ac));
    const ids = new Set();
    for (const t of extraTests) {
      assert.ok(!ids.has(t.id), `duplicate extra test id ${t.id}`);
      ids.add(t.id);
      assert.ok(acSet.has(t.ac), `extra test ${t.id} references unknown AC ${t.ac}`);
    }
    const checkIds = new Set();
    for (const s of staticChecks) {
      assert.ok(!checkIds.has(s.id), `duplicate static check id ${s.id}`);
      checkIds.add(s.id);
      for (const ac of s.acs) assert.ok(acSet.has(ac), `static check ${s.id} references unknown AC ${ac}`);
    }
    for (const row of matrix.allAcs) {
      for (const id of row.tests) {
        assert.ok(
          id.startsWith('R-') || ids.has(id) || checkIds.has(id),
          `${row.ac} references unknown test/check id ${id}`,
        );
      }
    }
  });

  it('carries the architecture §7 mandatory extra checks', () => {
    for (const id of [
      'X-E5-1', 'X-RO-1', 'X-PATH-1', 'X-CONFIRM-1', 'X-CONFIRM-2', 'X-CONFIRM-3',
      'X-AUDIT-1', 'X-NEG-1', 'X-SECRET-1', 'X-IFMATCH-1', 'X-OFFLINE-1', 'X-G2-1', 'X-G3-1', 'X-G5-1',
    ]) {
      assert.ok(extraTests.some((t) => t.id === id), `missing mandatory extra test ${id}`);
    }
  });
});

describe('generated matrix document', () => {
  it('docs/qa/acceptance-matrix.md matches the generated output', () => {
    assert.ok(fs.existsSync(abs(MATRIX_DOC_PATH)), `${MATRIX_DOC_PATH} is missing`);
    const current = fs.readFileSync(abs(MATRIX_DOC_PATH), 'utf8');
    assert.equal(
      current,
      renderMatrixDoc(matrix),
      'acceptance-matrix.md is stale — run: node tests/acceptance/generate-matrix.mjs',
    );
  });

  it('renders one table row per AC in each section', () => {
    const doc = renderMatrixDoc(matrix);
    for (const row of matrix.allAcs) {
      assert.ok(doc.includes(`| **${row.ac}** |`), `${row.ac} row missing from doc`);
    }
    assert.ok(contract.coverage.length === 74);
  });
});
