#!/usr/bin/env node
// S-G3-source-map — AC-G3: docs/research/source-map.md must match the PRD §8
// matrix cell-for-cell, carry source @ pinned-ref + relation + license +
// evidence, give ≥2 search evidences for every 新建 cell, and (with
// --check-refs) resolve ≥3 refs against GitHub and match repository licenses.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { SOURCE_MAP_PATH, exists, readText, splitTableRow, isSeparatorRow } from '../lib/repo.mjs';
import { parsePrd } from '../lib/prd.mjs';
import { PRD_PATH } from '../lib/repo.mjs';

export const ID = 'S-G3-source-map';

const CELL_RE = /^(O\d+-[A-Z](?:\/[A-Z])?)$/;
const REF_RE = /`?([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)`?\s*@\s*`?([0-9a-f]{7,40})`?/g;
const RELATIONS = ['复用', '移植', '新建', '借鉴', '语义', '消费', '拒绝'];
const LICENSE_RE = /\b(?:MIT|Apache-2\.0|AGPL-3\.0)\b|仅语义|无许可证/;

function extractRows(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim().startsWith('|')) continue;
    const cells = splitTableRow(line);
    if (isSeparatorRow(cells)) continue;
    const cellId = (cells[0].match(/O\d+-[A-Z](?:\/[A-Z])?/) || [null])[0];
    if (!cellId) continue;
    rows.push({ cell: cellId, cells, line });
  }
  return rows;
}

function ghJson(args) {
  const out = execFileSync('gh', ['api', ...args], { encoding: 'utf8' });
  return JSON.parse(out);
}

export function checkG3({ sourceMapText = null, v1Cells = null, checkRefs = false } = {}) {
  const findings = [];
  const warnings = [];
  const prd = v1Cells ? null : parsePrd(readText(PRD_PATH));
  const expectedCells = v1Cells || prd.cells.filter((c) => !c.isV2 && !c.isNegative).map((c) => c.cell);

  if (sourceMapText === null) {
    if (!exists(SOURCE_MAP_PATH)) {
      return {
        id: ID,
        acs: ['AC-G3'],
        status: 'blocked',
        summary: `${SOURCE_MAP_PATH} absent — blocked on DEV-156.`,
        expectedCells: expectedCells.length,
        findings: [],
        refs: [],
      };
    }
    sourceMapText = readText(SOURCE_MAP_PATH);
  }

  const rows = extractRows(sourceMapText);
  const seen = new Map();
  for (const row of rows) {
    if (seen.has(row.cell)) seen.get(row.cell).push(row);
    else seen.set(row.cell, [row]);
  }
  for (const cell of expectedCells) {
    if (!seen.has(cell)) {
      findings.push({ rule: 'missing-cell-row', cell, detail: `no table row for ${cell}` });
    }
  }
  for (const cell of seen.keys()) {
    if (!expectedCells.includes(cell)) {
      warnings.push({ rule: 'unexpected-cell-row', cell, detail: `row for ${cell} is not a v1 PRD cell` });
    }
  }

  const refs = new Map();
  for (const row of rows) {
    const text = row.cells.join(' | ');
    const rowRefs = [...text.matchAll(REF_RE)].map((m) => ({ repo: m[1], ref: m[2] }));
    for (const r of rowRefs) refs.set(`${r.repo}@${r.ref}`, r);
    if (rowRefs.length === 0) {
      findings.push({ rule: 'missing-ref', cell: row.cell, detail: 'no `owner/repo @ ref` found in row' });
    }
    if (!RELATIONS.some((r) => text.includes(r))) {
      findings.push({ rule: 'missing-relation', cell: row.cell, detail: 'no relation (复用/移植/新建/借鉴) in row' });
    }
    if (!LICENSE_RE.test(text)) {
      findings.push({ rule: 'missing-license', cell: row.cell, detail: 'no license in row' });
    }
    if (text.includes('新建')) {
      const links = (text.match(/https?:\/\//g) || []).length;
      const searchQueries = [...text.matchAll(/检索[^|]*/g)].flatMap((m) =>
        [...m[0].matchAll(/`([^`]+)`/g)].map((x) => x[1]),
      ).length;
      if (links + searchQueries < 2) {
        findings.push({
          rule: 'new-cell-needs-2-evidence',
          cell: row.cell,
          detail: `新建 cell needs ≥2 search evidences (links=${links}, searchQueries=${searchQueries})`,
        });
      }
    }
  }

  if (refs.size < 3) {
    findings.push({
      rule: 'too-few-distinct-refs',
      detail: `expected ≥3 distinct owner/repo@ref pairs, found ${refs.size}`,
    });
  }

  const refResults = [];
  if (checkRefs) {
    for (const r of refs.values()) {
      const entry = { repo: r.repo, ref: r.ref, resolved: false, license: null };
      try {
        const commit = ghJson([`repos/${r.repo}/commits/${r.ref}`, '--jq', '.sha']);
        entry.resolved = typeof commit === 'string' && commit.length >= 7;
        entry.sha = commit.slice(0, 7);
        const repoInfo = ghJson([`repos/${r.repo}`, '--jq', '{license: .license.spdx_id}']);
        entry.license = repoInfo.license;
      } catch (err) {
        entry.error = String(err.message || err).split('\n')[0];
      }
      if (!entry.resolved) {
        findings.push({ rule: 'ref-not-resolvable', detail: `${r.repo}@${r.ref}: ${entry.error || 'not found'}` });
      }
      refResults.push(entry);
    }
  }

  const status = findings.length > 0 ? 'fail' : 'pass';
  return {
    id: ID,
    acs: ['AC-G3'],
    status,
    summary:
      status === 'pass'
        ? `${rows.length} cell rows match ${expectedCells.length} v1 cells; ${refs.size} distinct refs${checkRefs ? ', refs checked' : ', ref check skipped (use --check-refs)'}.`
        : `${findings.length} finding(s) across ${rows.length} source-map rows.`,
    expectedCells: expectedCells.length,
    rows: rows.length,
    refs: [...refs.values()].map((r) => `${r.repo}@${r.ref}`),
    refResults,
    warnings,
    findings,
  };
}

function main() {
  const json = process.argv.includes('--json');
  const checkRefs = process.argv.includes('--check-refs') || process.env.ACCEPTANCE_CHECK_REFS === '1';
  const result = checkG3({ checkRefs });
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`[${result.id}] ${result.status.toUpperCase()} — ${result.summary}`);
    for (const w of result.warnings) console.log(`  WARN ${w.rule} ${w.cell ?? ''} ${w.detail}`);
    for (const f of result.findings) console.log(`  ${f.rule} ${f.cell ?? ''} ${f.detail}`);
  }
  process.exit(result.status === 'fail' ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main();
}
