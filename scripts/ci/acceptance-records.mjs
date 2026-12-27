#!/usr/bin/env node
// AC-G6: every v1 matrix cell (73) plus the negative cell O14-X has an independent
// record in the acceptance report (result + evidence). The release workflow runs this
// with --require-report --require-pass so a release cannot ship with any non-PASS cell.
//
// Expected report format (docs/acceptance/v1-acceptance-report.md), any number of
// tables with a header row naming these columns:
//   | Cell | AC | Result | Evidence |
//   | O1-R | AC-O1R | PASS | <command output / audit line> |
// Result is PASS, FAIL or BLOCKED. Evidence must be non-empty, not a placeholder.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { error, notice, parseArgs, pass, repoRootFrom, toPosix, warn } from './lib.mjs';

export const EXPECTED_V1_COUNT = 73;
export const NEGATIVE_CELLS = Object.freeze(['O14-X']);

const STATUS_MAP = new Map([
  ['PASS', 'PASS'],
  ['通过', 'PASS'],
  ['FAIL', 'FAIL'],
  ['失败', 'FAIL'],
  ['BLOCKED', 'BLOCKED'],
  ['阻塞', 'BLOCKED'],
  ['未运行', 'BLOCKED'],
  ['NOT RUN', 'BLOCKED'],
  ['NOT_RUN', 'BLOCKED'],
  ['NOTRUN', 'BLOCKED'],
  ['PENDING', 'BLOCKED'],
]);

const EVIDENCE_PLACEHOLDER = /^(?:-|—|–|tbd|todo|n\/a|na|none|pending|待补|待定|待补充)$/i;

function clean(value) {
  return (value ?? '').replace(/[`*]/g, '').trim();
}

export function parseContractCells(markdown) {
  const lines = markdown.split(/\r?\n/);
  let inSection = false;
  const cells = [];
  for (const raw of lines) {
    if (/^##\s+8\.(?:\s|$)/.test(raw)) {
      inSection = true;
      continue;
    }
    if (inSection && /^##\s+/.test(raw)) break;
    if (!inSection || !raw.trim().startsWith('|')) continue;
    const first = clean(raw.split('|')[1]);
    if (/^O\d+-[A-Z]+$/.test(first)) cells.push(first);
  }
  return cells;
}

export function parseReportRows(markdown) {
  const lines = markdown.split(/\r?\n/);
  const rows = [];
  let header = null;
  let inTable = false;

  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (!line.startsWith('|')) {
      header = null;
      inTable = false;
      return;
    }
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    const separator = cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c.replace(/\s+/g, '')));
    if (separator) {
      if (header) inTable = true;
      return;
    }
    if (!inTable) {
      const normalized = cells.map((c) => c.toLowerCase().replace(/[`*]/g, '').trim());
      const cellIdx = normalized.findIndex((h) => ['cell', 'cell id', '格', '矩阵格'].includes(h));
      const statusIdx = normalized.findIndex((h) => ['result', 'status', '结果', '状态', '验收结果'].includes(h));
      const evidenceIdx = normalized.findIndex((h) => ['evidence', '证据', '验收证据'].includes(h));
      header = cellIdx >= 0 && statusIdx >= 0 && evidenceIdx >= 0 ? { cellIdx, statusIdx, evidenceIdx } : null;
      return;
    }
    if (!header) return;
    rows.push({
      line: index + 1,
      cell: clean(cells[header.cellIdx]),
      statusRaw: clean(cells[header.statusIdx]),
      evidence: clean(cells[header.evidenceIdx]),
    });
  });

  return rows;
}

function main() {
  const args = parseArgs();
  const repoRoot = repoRootFrom(args);
  const contractFile = path.resolve(repoRoot, args.contract || 'docs/api/plugin-api-contract.md');
  const reportFile = path.resolve(repoRoot, args.report || 'docs/acceptance/v1-acceptance-report.md');
  const requireReport = Boolean(args['require-report']);
  const requirePass = Boolean(args['require-pass']);

  if (!fs.existsSync(contractFile)) {
    error(`Acceptance records: contract not found at ${toPosix(path.relative(repoRoot, contractFile))}.`);
    process.exit(1);
  }

  const contractCells = parseContractCells(fs.readFileSync(contractFile, 'utf8'));
  const contractUnique = new Set(contractCells);
  const contractErrors = [];
  if (contractUnique.size !== contractCells.length) contractErrors.push('contract §8 lists duplicate matrix-cell rows');
  const v1Cells = [...contractUnique].filter((c) => !NEGATIVE_CELLS.includes(c)).sort();
  const missingNegative = NEGATIVE_CELLS.filter((c) => !contractUnique.has(c));
  if (v1Cells.length !== EXPECTED_V1_COUNT) {
    contractErrors.push(
      `contract §8 lists ${v1Cells.length} v1 cells; expected ${EXPECTED_V1_COUNT} (PRD §8.2). ` +
        'If the PRD/contract matrix changed on purpose, update EXPECTED_V1_COUNT in scripts/ci/acceptance-records.mjs.',
    );
  }
  if (missingNegative.length > 0) contractErrors.push(`contract §8 is missing negative cell(s): ${missingNegative.join(', ')}`);
  if (contractErrors.length > 0) {
    for (const message of contractErrors) error(`Acceptance records: ${message}`);
    process.exit(1);
  }

  const expected = [...v1Cells, ...NEGATIVE_CELLS].sort();
  const reportRel = toPosix(path.relative(repoRoot, reportFile));

  if (!fs.existsSync(reportFile)) {
    if (requireReport) {
      error(`Acceptance records: report ${reportRel} not found (required for release).`);
      process.exit(1);
    }
    notice(`Acceptance records: report ${reportRel} is not present yet — gate skipped until the report exists.`);
    process.exit(0);
  }

  const rows = parseReportRows(fs.readFileSync(reportFile, 'utf8'));
  const recordErrors = [];
  const records = new Map();
  const seen = new Set();

  for (const row of rows) {
    const cell = row.cell.replace(/\s+/g, '');
    if (!cell || /^(?:合计|小计|总计|subtotal|total)$/i.test(cell)) continue;
    if (!/^O\d/i.test(cell)) continue; // AC-E* / AC-G* rows are outside the matrix-cell gate.
    if (!expected.includes(cell)) {
      recordErrors.push(`line ${row.line}: unexpected cell "${row.cell}" (only the ${EXPECTED_V1_COUNT} v1 cells + ${NEGATIVE_CELLS.join('/')} may be recorded as matrix cells; v2 cells are not v1 coverage)`);
      continue;
    }
    if (seen.has(cell)) {
      recordErrors.push(`line ${row.line}: duplicate record for ${cell}`);
      continue;
    }
    seen.add(cell);

    const status = STATUS_MAP.get(row.statusRaw.trim().toUpperCase());
    if (!status) {
      recordErrors.push(`line ${row.line} (${cell}): unknown result "${row.statusRaw}" (use PASS / FAIL / BLOCKED)`);
      continue;
    }
    if (row.evidence.length < 3 || EVIDENCE_PLACEHOLDER.test(row.evidence)) {
      recordErrors.push(`line ${row.line} (${cell}): evidence is empty or a placeholder`);
      continue;
    }
    records.set(cell, { status, evidence: row.evidence, line: row.line });
  }

  const missing = expected.filter((cell) => !seen.has(cell));
  if (missing.length > 0) recordErrors.push(`missing record(s) for ${missing.length} cell(s): ${missing.join(', ')}`);

  if (recordErrors.length > 0) {
    console.error(`Acceptance records FAILED (AC-G6): ${recordErrors.length} problem(s) in ${reportRel}:`);
    for (const message of recordErrors) console.error(`- ${message}`);
    error(`Acceptance records: ${recordErrors.length} problem(s) — AC-G6 requires one valid record per v1 cell.`);
    process.exit(1);
  }

  const byStatus = { PASS: [], FAIL: [], BLOCKED: [] };
  for (const cell of expected) byStatus[records.get(cell).status].push(cell);

  if (requirePass && (byStatus.FAIL.length > 0 || byStatus.BLOCKED.length > 0)) {
    error(
      `Acceptance records: release requires every cell PASS; FAIL/BLOCKED: ${[...byStatus.FAIL, ...byStatus.BLOCKED].join(', ')}.`,
    );
    process.exit(1);
  }

  if (byStatus.FAIL.length > 0 || byStatus.BLOCKED.length > 0) {
    warn(
      `Acceptance records complete but not all PASS (${byStatus.FAIL.length} FAIL, ${byStatus.BLOCKED.length} BLOCKED: ` +
        `${[...byStatus.FAIL, ...byStatus.BLOCKED].join(', ')}). Release stays blocked until all cells PASS.`,
    );
  }

  pass(
    `Acceptance records: ${expected.length}/${expected.length} cells recorded ` +
      `(${EXPECTED_V1_COUNT} v1 + ${NEGATIVE_CELLS.join('/')}) — PASS ${byStatus.PASS.length}, FAIL ${byStatus.FAIL.length}, BLOCKED ${byStatus.BLOCKED.length}.`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
