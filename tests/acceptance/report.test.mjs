// S-REPORT-integrity — AC-G6 guard: the acceptance report must cover every
// matrix AC 1:1, use a fixed status vocabulary, and never claim pass/fail
// without evidence (no date, no artifact ⇒ no claim).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadProjectSpecs } from './lib/load.mjs';
import { REPORT_DOC_PATH, abs, splitTableRow, isSeparatorRow } from './lib/repo.mjs';

const { matrix, extraTests, staticChecks } = loadProjectSpecs();
const reportPath = abs(REPORT_DOC_PATH);
const report = fs.existsSync(reportPath) ? fs.readFileSync(reportPath, 'utf8') : '';
const lines = report.split(/\r?\n/);

const STATUSES = new Set(['pass', 'fail', 'blocked', 'pending', 'na', 'incomplete']);

function sectionTables(headingRe) {
  const start = lines.findIndex((l) => headingRe.test(l));
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  if (end < 0) end = lines.length;
  const rows = [];
  for (const line of lines.slice(start + 1, end)) {
    if (!line.trim().startsWith('|')) continue;
    const cells = splitTableRow(line);
    if (isSeparatorRow(cells)) continue;
    rows.push(cells);
  }
  return rows;
}

function normalizeId(cell) {
  return cell.replace(/`/g, '').trim();
}

function hasEvidence(cell) {
  const v = (cell || '').trim();
  if (!v || v === '—' || v === '-') return false;
  return /`/.test(v) && /\d{4}-\d{2}-\d{2}/.test(v);
}

function assertStatusRow(kind, row, { requireBlocker = false } = {}) {
  const [id, status, evidence, blocker] = row;
  assert.ok(STATUSES.has(status), `${kind} ${id}: invalid status "${status}"`);
  if (status === 'pass' || status === 'fail') {
    assert.ok(
      hasEvidence(evidence),
      `${kind} ${id}: status=${status} requires dated evidence with an artifact/command`,
    );
  }
  if (requireBlocker && status === 'blocked') {
    assert.ok(blocker && blocker.trim() && blocker.trim() !== '—', `${kind} ${id}: blocked row needs a blocker`);
  }
}

describe('acceptance report integrity (AC-G6)', () => {
  it('exists and states its matrix binding + last update date', () => {
    assert.ok(report.length > 0, `${REPORT_DOC_PATH} missing`);
    assert.match(report, /acceptance-matrix\.md/);
    assert.match(report, /\d{4}-\d{2}-\d{2}/);
  });

  it('AC table covers all 88 matrix ACs exactly once', () => {
    const rows = sectionTables(/^## .*AC 逐格状态/);
    assert.ok(rows, 'missing AC status section');
    const body = rows.filter((r) => /^AC-/.test(normalizeId(r[0])));
    const ids = body.map((r) => normalizeId(r[0]));
    assert.equal(ids.length, matrix.allAcs.length, 'AC row count');
    assert.deepEqual([...ids].sort(), matrix.allAcs.map((r) => r.ac).sort());
    for (const row of body) assertStatusRow('AC', row, { requireBlocker: true });
  });

  it('extra-tests table covers all extra tests exactly once', () => {
    const rows = sectionTables(/^## .*额外必测/);
    assert.ok(rows, 'missing extra tests section');
    const body = rows.filter((r) => /^X-/.test(normalizeId(r[0])));
    const ids = body.map((r) => normalizeId(r[0]));
    assert.deepEqual([...ids].sort(), extraTests.map((t) => t.id).sort());
    const acSet = new Set(matrix.allAcs.map((r) => r.ac));
    for (const row of body) {
      assert.ok(acSet.has(normalizeId(row[1])), `extra test ${row[0]} references unknown AC ${row[1]}`);
      // columns: test id | AC | status | evidence | blocker
      assertStatusRow('extra', [row[0], row[2], row[3], row[4]], { requireBlocker: true });
    }
  });

  it('static-check table covers all declared static checks exactly once', () => {
    const rows = sectionTables(/^## .*静态.*检查现状/);
    assert.ok(rows, 'missing static checks section');
    const body = rows.filter((r) => /^S-/.test(normalizeId(r[0])));
    const ids = body.map((r) => normalizeId(r[0]));
    assert.deepEqual([...ids].sort(), staticChecks.map((s) => s.id).sort());
    for (const row of body) assertStatusRow('static', row);
  });

  it('summary counts match the AC table', () => {
    const rows = sectionTables(/^## .*AC 逐格状态/);
    const body = rows.filter((r) => /^AC-/.test(normalizeId(r[0])));
    const counts = {};
    for (const row of body) counts[row[1]] = (counts[row[1]] || 0) + 1;
    const summaryRows = sectionTables(/^## .*结论摘要/) || [];
    for (const row of summaryRows) {
      const label = normalizeId(row[0]);
      if (STATUSES.has(label)) {
        assert.equal(Number(row[1]), counts[label] || 0, `summary count for "${label}" out of sync`);
      }
      if (label === '总 AC' || label === 'total') {
        assert.equal(Number(row[1]), body.length, 'summary total out of sync');
      }
    }
  });
});
