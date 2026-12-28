#!/usr/bin/env node
// Regenerates docs/qa/acceptance-matrix.md from the PRD, the API contract and
// tests/acceptance/data/*.json. `--check` fails when the committed file drifts.
import fs from 'node:fs';
import { loadProjectSpecs } from './lib/load.mjs';
import { renderMatrixDoc } from './lib/matrix.mjs';
import { MATRIX_DOC_PATH, abs } from './lib/repo.mjs';

const args = new Set(process.argv.slice(2));
const checkOnly = args.has('--check');

const { matrix } = loadProjectSpecs();
const rendered = renderMatrixDoc(matrix);
const target = abs(MATRIX_DOC_PATH);

if (checkOnly) {
  const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
  if (current !== rendered) {
    console.error(`DRIFT: ${MATRIX_DOC_PATH} does not match generated output. Run: node tests/acceptance/generate-matrix.mjs`);
    process.exit(1);
  }
  console.log(`OK: ${MATRIX_DOC_PATH} matches generated output (${matrix.counts.totalAcs} AC rows).`);
  process.exit(0);
}

fs.mkdirSync(abs('docs/qa'), { recursive: true });
fs.writeFileSync(target, rendered, 'utf8');
console.log(
  `Wrote ${MATRIX_DOC_PATH}: ${matrix.counts.v1Cells} v1 cells, ${matrix.counts.v1Acs} v1 ACs, ` +
    `${matrix.counts.negativeAcs} negative AC, ${matrix.counts.extensions} extension ACs, ` +
    `${matrix.counts.guardrails} guardrail ACs, ${matrix.counts.totalAcs} total rows.`,
);
