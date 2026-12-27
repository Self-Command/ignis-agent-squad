#!/usr/bin/env node
// Generates docs/acceptance/v1-acceptance-report.md — the per-cell acceptance
// record read by the CI gate scripts/ci/acceptance-records.mjs (columns:
// Cell | AC | Result | Evidence; Result ∈ PASS / FAIL / BLOCKED).
// Source of truth for status/evidence: tests/acceptance/data/cell-results.json.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadProjectSpecs } from './lib/load.mjs';
import { readJson, abs, escapeCell } from './lib/repo.mjs';

export const RECORDS_DOC_PATH = 'docs/acceptance/v1-acceptance-report.md';
export const CELL_RESULTS_PATH = 'tests/acceptance/data/cell-results.json';
const RESULTS = new Set(['PASS', 'FAIL', 'BLOCKED']);

export function loadCellResults() {
  const data = readJson(CELL_RESULTS_PATH);
  const { prd } = loadProjectSpecs();
  // 74 cells in PRD §8.2 order: 73 v1 cells + negative O14-X. O6-D shares AC-O6W.
  const rows = prd.cells
    .filter((c) => !c.isV2)
    .map((cell) => {
      const entry = data.cells[cell.cell];
      if (!entry) throw new Error(`cell-results.json missing entry for ${cell.cell}`);
      if (!RESULTS.has(entry.result)) throw new Error(`cell-results.json ${cell.cell}: invalid result "${entry.result}"`);
      const evidence = String(entry.evidence || '').replace(/\r?\n/g, ' ').trim();
      if (evidence.length < 3) throw new Error(`cell-results.json ${cell.cell}: evidence is empty`);
      return { cell: cell.cell, ac: cell.acs[0], result: entry.result, evidence };
    });
  return { meta: data, rows };
}

export function renderRecordsDoc() {
  const { meta, rows } = loadCellResults();
  const counts = { PASS: 0, FAIL: 0, BLOCKED: 0 };
  for (const r of rows) counts[r.result] += 1;
  const lines = [];
  lines.push('# Ignis Agent Squad v1 — 逐格验收记录（AC-G6）');
  lines.push('');
  lines.push(
    '> 供 CI 门禁 `scripts/ci/acceptance-records.mjs` 读取（列：`Cell` · `AC` · `Result` · `Evidence`；Result 取值 `PASS` / `FAIL` / `BLOCKED`；release 要求全部 `PASS`）。',
  );
  lines.push(
    `> 本文件由 \`node tests/acceptance/generate-acceptance-records.mjs\` 从 \`${CELL_RESULTS_PATH}\` 与验收矩阵生成；\`tests/acceptance/report.test.mjs\` 断言与本生成结果一致并执行 CI 门禁。禁止手改。`,
  );
  lines.push(
    `> 最近更新：${meta.updatedAt} · 对照实现：${meta.implRef} · 逐 AC 说明与静态检查见 \`docs/qa/acceptance-report.md\`。`,
  );
  lines.push('');
  lines.push(
    `计数：${rows.length} 格（73 v1 + 1 负向 O14-X）—— PASS ${counts.PASS} · FAIL ${counts.FAIL} · BLOCKED ${counts.BLOCKED}。`,
  );
  lines.push('');
  lines.push('| Cell | AC | Result | Evidence |');
  lines.push('|---|---|---|---|');
  for (const r of rows) {
    lines.push(`| ${r.cell} | ${r.ac} | ${r.result} | ${escapeCell(r.evidence)} |`);
  }
  lines.push('');
  return lines.join('\n');
}

function main() {
  const checkOnly = process.argv.includes('--check');
  const rendered = renderRecordsDoc();
  const target = abs(RECORDS_DOC_PATH);
  if (checkOnly) {
    const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
    if (current !== rendered) {
      console.error(`DRIFT: ${RECORDS_DOC_PATH} does not match generated output. Run: node tests/acceptance/generate-acceptance-records.mjs`);
      process.exit(1);
    }
    console.log(`OK: ${RECORDS_DOC_PATH} matches generated output.`);
    return;
  }
  fs.mkdirSync(abs('docs/acceptance'), { recursive: true });
  fs.writeFileSync(target, rendered, 'utf8');
  console.log(`Wrote ${RECORDS_DOC_PATH} (${rendered.split('\n').filter((l) => /^\| O\d/.test(l)).length} cell rows).`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main();
}
