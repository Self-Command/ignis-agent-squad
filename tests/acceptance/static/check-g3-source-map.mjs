#!/usr/bin/env node
// S-G3-source-map — AC-G3: docs/research/source-map.md must match the PRD §8
// matrix cell-for-cell, pin resolvable source refs with licenses, and give
// every 新建 cell ≥2 search evidences.
//
// Supports the source map's real layout (PRD-migrated):
//   §1 fixed refs (code → repo, ref, full SHA, license)
//   §4 per-cell rows (格 | 来源 | 源仓库 @ ref | 关系 | 许可证 | 证据 | 检索证据)
//   §5 新建 evidence table (N-xx → covered cells, search links, reason)
//   §6 v2 / negative rows
// A compact legacy layout (one row per cell carrying `owner/repo @ ref` inline)
// is also accepted when it has no §1/§4 sections, so unit fixtures stay simple.
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import {
  SOURCE_MAP_PATH,
  PRD_PATH,
  exists,
  readText,
  sliceLines,
  tableRows,
  splitTableRow,
  isSeparatorRow,
} from '../lib/repo.mjs';
import { parsePrd } from '../lib/prd.mjs';

export const ID = 'S-G3-source-map';

const CELL_RE = /^O\d+-[A-Z](?:\/[A-Z])?$/;
const REF_PAIR_RE = /([A-Z]\d*)\s*@\s*`?([0-9a-f]{7,40})`?/g;
const INLINE_REF_RE = /`?([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)`?\s*@\s*`?([0-9a-f]{7,40})`?/g;

function parseRefTable(text) {
  const lines = sliceLines(text, /^## 1\./, /^## 2\./);
  const refs = new Map();
  for (const { cells } of tableRows(lines)) {
    const m = /^\*\*([A-Z]\d*)\*\*$/.exec(cells[0]);
    if (!m) continue;
    const repo = [...cells[1].matchAll(/`([^`]+)`/g)].map((x) => x[1]).find((t) => /^[\w.-]+\/[\w.-]+$/.test(t)) || null;
    const ref = ([...cells[2].matchAll(/`([0-9a-f]{7,40})`/g)].map((x) => x[1])[0]) || null;
    const fullSha = ([...cells[3].matchAll(/`([0-9a-f]{40})`/g)].map((x) => x[1])[0]) || null;
    refs.set(m[1], { code: m[1], repo, ref, fullSha, license: cells[4] || '' });
  }
  return refs;
}

function parseSection4Rows(text) {
  const lines = sliceLines(text, /^## 4\./, /^## 5\./);
  const rows = [];
  for (const line of lines) {
    if (!line.trim().startsWith('|')) continue;
    const cells = splitTableRow(line);
    if (isSeparatorRow(cells)) continue;
    const cell = (cells[0].match(CELL_RE) || [null])[0];
    if (!cell) continue;
    rows.push({
      cell,
      source: cells[1] || '',
      refsRaw: cells[2] || '',
      relation: cells[3] || '',
      license: cells[4] || '',
      evidence: cells[5] || '',
      searchEvidence: cells[6] || '',
    });
  }
  return rows;
}

function parseSection5(text) {
  const lines = sliceLines(text, /^## 5\./, /^## 6\./);
  const map = new Map();
  for (const line of lines) {
    if (!line.trim().startsWith('|')) continue;
    const cells = splitTableRow(line);
    if (isSeparatorRow(cells)) continue;
    const m = /^\*\*(N-\d+)\*\*$/.exec(cells[0]);
    if (!m) continue;
    map.set(m[1], {
      id: m[1],
      cells: [...cells[1].matchAll(/O\d+-[A-Z](?:\/[A-Z])?/g)].map((x) => x[0]),
      linkCount: (cells[3].match(/https?:\/\//g) || []).length,
      reason: cells[5] || '',
    });
  }
  return map;
}

function parseSection6(text) {
  const lines = sliceLines(text, /^## 6\./, /^## 7\./);
  const rows = [];
  for (const line of lines) {
    if (!line.trim().startsWith('|')) continue;
    const cells = splitTableRow(line);
    if (isSeparatorRow(cells)) continue;
    const cell = (cells[0].match(CELL_RE) || [null])[0];
    if (!cell) continue;
    rows.push({ cell, handling: cells[2] || '' });
  }
  return rows;
}

/** Cells covered by a 来源 cell like "R2+R1+新" / "C+R1" / "新" / "—" / "v2". */
function mapSourceTokens(sourceCell) {
  const tokens = new Set();
  for (const part of String(sourceCell).split(/[+＋,，、;；\s/]+/)) {
    const t = part.replace(/[{}*`]/g, '').trim();
    if (!t || t === '—' || t === '-') continue;
    if (/^R\d+$/.test(t) || t === 'A' || t === 'C' || t === '新' || t === 'v2' || t === '不纳入') tokens.add(t);
  }
  return [...tokens].sort();
}

/** Repo tokens a PRD §8.2 来源 cell declares, ignoring parenthetical detail. */
function prdSourceTokens(sourceCell) {
  const stripped = String(sourceCell)
    .replace(/（[^）]*）/g, ' ')
    .replace(/\([^)]*\)/g, ' ');
  const tokens = new Set();
  for (const m of stripped.matchAll(/\bR\d+\b|新|不纳入|\bv2\b|\bA\b|\bC\b/g)) tokens.add(m[0]);
  return [...tokens].sort();
}

function ghJson(args) {
  return JSON.parse(execFileSync('gh', ['api', ...args], { encoding: 'utf8' }));
}

export function checkG3({ sourceMapText = null, prdCells = null, checkRefs = false } = {}) {
  const findings = [];
  const warnings = [];
  const prd = prdCells ? null : parsePrd(readText(PRD_PATH));
  const cells = prdCells || prd.cells;

  if (sourceMapText === null) {
    if (!exists(SOURCE_MAP_PATH)) {
      return {
        id: ID,
        acs: ['AC-G3'],
        status: 'blocked',
        summary: `${SOURCE_MAP_PATH} absent — blocked on DEV-156.`,
        findings: [],
        refs: [],
      };
    }
    sourceMapText = readText(SOURCE_MAP_PATH);
  }

  const hasStructuredLayout = /^## 1\./m.test(sourceMapText) && /^## 4\./m.test(sourceMapText);
  return hasStructuredLayout
    ? checkStructured({ text: sourceMapText, cells, checkRefs, findings, warnings })
    : checkLegacy({ text: sourceMapText, cells, findings, warnings });
}

function checkStructured({ text, cells, checkRefs, findings, warnings }) {
  const refTable = parseRefTable(text);
  const rows = parseSection4Rows(text);
  const newEvidence = parseSection5(text);
  const v2Rows = parseSection6(text);
  const rowByCell = new Map();
  for (const row of rows) {
    if (rowByCell.has(row.cell)) {
      findings.push({ rule: 'duplicate-cell-row', cell: row.cell, detail: `duplicate §4 row for ${row.cell}` });
    } else {
      rowByCell.set(row.cell, row);
    }
  }

  const v1 = cells.filter((c) => !c.isV2 && !c.isNegative);
  const v2Cells = cells.filter((c) => c.isV2).map((c) => c.cell);
  const negative = cells.filter((c) => c.isNegative).map((c) => c.cell);
  const v1Set = new Set(v1.map((c) => c.cell));
  const allPrd = new Set(cells.map((c) => c.cell));

  for (const cell of v1) {
    const row = rowByCell.get(cell.cell);
    if (!row) {
      findings.push({ rule: 'missing-cell-row', cell: cell.cell, detail: `no §4 row for ${cell.cell}` });
      continue;
    }
    if (/^(?:—|-|不适用)$/.test(row.source.trim())) {
      findings.push({ rule: 'v1-cell-marked-na', cell: cell.cell, detail: `v1 cell ${cell.cell} has source "${row.source}"` });
    }
    // 来源 tokens must match PRD §8.2 来源 column (O6-D inherits O6-W's "同 O6-W").
    const prdTokens =
      cell.cell === 'O6-D' && /同\s*O6-W/.test(cell.source)
        ? prdSourceTokens(cells.find((c) => c.cell === 'O6-W').source)
        : prdSourceTokens(cell.source);
    const mapTokens = mapSourceTokens(row.source);
    if (JSON.stringify(prdTokens) !== JSON.stringify(mapTokens)) {
      findings.push({
        rule: 'source-token-mismatch',
        cell: cell.cell,
        detail: `PRD=[${prdTokens.join(',')}] source-map=[${mapTokens.join(',')}]`,
      });
    }
    if (!/复用|移植|新建|借鉴/.test(row.relation)) {
      findings.push({ rule: 'missing-relation', cell: cell.cell, detail: `relation="${row.relation}"` });
    }
    const tokens = new Set(mapTokens);
    const newOnly = tokens.size === 1 && tokens.has('新');
    if (!newOnly && (/^\s*—?\s*$/.test(row.license) || row.license === '—')) {
      findings.push({ rule: 'missing-license', cell: cell.cell, detail: `license="${row.license}"` });
    }
    // Validate every `CODE @ ref` against the §1 pin table.
    const refsInRow = [...row.refsRaw.matchAll(REF_PAIR_RE)].map((m) => ({ code: m[1], ref: m[2] }));
    for (const r of refsInRow) {
      const pin = refTable.get(r.code);
      if (!pin) {
        findings.push({ rule: 'unknown-source-code', cell: cell.cell, detail: `${r.code} not in §1 ref table` });
      } else if (pin.ref && pin.ref !== r.ref) {
        findings.push({
          rule: 'ref-mismatch',
          cell: cell.cell,
          detail: `${r.code} @ ${r.ref} != §1 pin ${pin.ref}`,
        });
      } else if (!pin.ref) {
        findings.push({ rule: 'unpinned-ref-used', cell: cell.cell, detail: `${r.code} has no pinned ref in §1` });
      }
    }
    const repoTokens = mapTokens.filter((t) => /^R\d+$|^[AC]$/.test(t));
    if (repoTokens.length > 0 && refsInRow.length === 0) {
      findings.push({
        rule: 'missing-ref',
        cell: cell.cell,
        detail: `source [${mapTokens.join(',')}] needs at least one \`code @ ref\` in §4 row`,
      });
    }
    // 新建 cells: N-xx evidence in §5 with ≥2 search links and a reason.
    const isNew = tokens.has('新') || /新建/.test(row.relation);
    if (isNew) {
      const ids = [...row.searchEvidence.matchAll(/N-\d+/g)].map((m) => m[0]);
      if (ids.length === 0) {
        findings.push({ rule: 'missing-new-evidence', cell: cell.cell, detail: '新建 cell has no N-xx in 检索证据' });
      }
      for (const id of new Set(ids)) {
        const ev = newEvidence.get(id);
        if (!ev) {
          findings.push({ rule: 'unknown-new-evidence', cell: cell.cell, detail: `${id} not found in §5` });
        } else if (!ev.cells.includes(cell.cell)) {
          findings.push({ rule: 'new-evidence-cell-mismatch', cell: cell.cell, detail: `${id} covers [${ev.cells.join(',')}]` });
        }
      }
    }
  }

  for (const [id, ev] of newEvidence) {
    if (ev.linkCount < 2) {
      findings.push({ rule: 'new-evidence-links', detail: `${id} has ${ev.linkCount} search link(s); need ≥2` });
    }
    if (!ev.reason || ev.reason.trim().length < 10) {
      findings.push({ rule: 'new-evidence-reason', detail: `${id} has no reason text` });
    }
  }

  // Non-v1 rows in §4 (— / v2 / 不纳入 / O11-M & O11-D split of v2 O11-M/D) must not claim a v1 source.
  const v2Aliases = new Set();
  if (v2Cells.includes('O11-M/D')) {
    v2Aliases.add('O11-M');
    v2Aliases.add('O11-D');
  }
  for (const row of rows) {
    if (v1Set.has(row.cell)) continue;
    if (allPrd.has(row.cell)) continue; // v2 / negative rows validated below
    if (v2Aliases.has(row.cell) && /^(?:—|-|不适用|v2)$/.test(row.source.trim())) continue;
    if (!/^(?:—|-|不适用)$/.test(row.source.trim())) {
      findings.push({
        rule: 'non-v1-cell-has-source',
        cell: row.cell,
        detail: `cell ${row.cell} is not in PRD §8.2 but source="${row.source}"`,
      });
    }
  }

  // §6 must list every v2 row and the negative cell.
  const v2Listed = new Set(v2Rows.map((r) => r.cell));
  for (const cell of [...v2Cells, ...negative]) {
    if (!v2Listed.has(cell)) {
      findings.push({ rule: 'missing-v2-negative-row', cell, detail: `${cell} missing from §6` });
    }
  }

  // Distinct pinned refs: ≥3 resolvable `repo @ ref` pairs declared in §1.
  const pinned = [...refTable.values()].filter((r) => r.repo && r.ref);
  if (pinned.length < 3) {
    findings.push({ rule: 'too-few-distinct-refs', detail: `only ${pinned.length} pinned ref(s) in §1` });
  }

  const refResults = [];
  if (checkRefs) {
    for (const pin of pinned) {
      const entry = { code: pin.code, repo: pin.repo, ref: pin.ref, resolved: false, sha: null, license: null };
      try {
        const commitRes = ghJson([`repos/${pin.repo}/commits/${pin.ref}`]);
        const commit = commitRes && commitRes.sha;
        entry.resolved = typeof commit === 'string' && commit.startsWith(pin.ref);
        entry.sha = commit || null;
        if (pin.fullSha && commit !== pin.fullSha) {
          findings.push({ rule: 'full-sha-mismatch', detail: `${pin.code}: ${commit} != ${pin.fullSha}` });
        }
        const repoRes = ghJson([`repos/${pin.repo}`]);
        const license = repoRes && repoRes.license ? repoRes.license.spdx_id : null;
        entry.license = license;
        const declared = pin.license.toUpperCase();
        const spdx = String(license || '').toUpperCase();
        const declaredSpdx = /MIT/.test(declared) ? 'MIT' : /APACHE-2\.0/.test(declared) ? 'APACHE-2.0' : /AGPL/.test(declared) ? 'AGPL-3.0' : null;
        if (spdx && spdx !== 'NOASSERTION' && declaredSpdx && spdx !== declaredSpdx) {
          findings.push({ rule: 'license-mismatch', detail: `${pin.code} ${pin.repo}: declared "${declaredSpdx}" != spdx "${spdx}"` });
        } else if (spdx === 'NOASSERTION') {
          warnings.push({ rule: 'license-noassertion', detail: `${pin.code} ${pin.repo}: GitHub spdx NOASSERTION; §1 uses LICENSE text (${pin.license.slice(0, 40)})` });
        }
      } catch (err) {
        entry.error = String(err.message || err).split('\n')[0];
      }
      if (!entry.resolved) {
        findings.push({ rule: 'ref-not-resolvable', detail: `${pin.code} ${pin.repo}@${pin.ref}: ${entry.error || 'commit not found'}` });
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
        ? `${rows.length} §4 rows cover ${v1.length} v1 cells (source tokens match PRD §8.2); ${newEvidence.size} 新建 evidence groups; ${pinned.length} pinned refs${checkRefs ? ', refs resolved' : ', ref check skipped (use --check-refs)'}.`
        : `${findings.length} finding(s) across ${rows.length} source-map rows.`,
    layout: 'structured',
    expectedCells: v1.length,
    rows: rows.length,
    newEvidence: newEvidence.size,
    refs: pinned.map((r) => `${r.repo}@${r.ref}`),
    refResults,
    warnings,
    findings,
  };
}

// Compact one-row-per-cell layout (kept for fixtures / legacy docs).
function checkLegacy({ text, cells, findings }) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim().startsWith('|')) continue;
    const cols = splitTableRow(line);
    if (isSeparatorRow(cols)) continue;
    const cell = (cols[0].match(/^O\d+-[A-Z](?:\/[A-Z])?$/) || [null])[0];
    if (!cell) continue;
    rows.push({ cell, cells: cols, line });
  }
  const seen = new Map();
  for (const row of rows) {
    if (seen.has(row.cell)) seen.get(row.cell).push(row);
    else seen.set(row.cell, [row]);
  }
  const expected = cells.filter((c) => !c.isV2 && !c.isNegative).map((c) => c.cell);
  for (const cell of expected) {
    if (!seen.has(cell)) findings.push({ rule: 'missing-cell-row', cell, detail: `no table row for ${cell}` });
  }
  const refs = new Map();
  for (const row of rows) {
    const text = row.cells.join(' | ');
    const rowRefs = [...text.matchAll(INLINE_REF_RE)].map((m) => ({ repo: m[1], ref: m[2] }));
    for (const r of rowRefs) refs.set(`${r.repo}@${r.ref}`, r);
    if (rowRefs.length === 0) findings.push({ rule: 'missing-ref', cell: row.cell, detail: 'no `owner/repo @ ref` found in row' });
    if (!/复用|移植|新建|借鉴|语义|消费|拒绝/.test(text)) findings.push({ rule: 'missing-relation', cell: row.cell, detail: 'no relation in row' });
    if (!/\b(?:MIT|Apache-2\.0|AGPL-3\.0)\b|仅语义|无许可证/.test(text)) findings.push({ rule: 'missing-license', cell: row.cell, detail: 'no license in row' });
    if (text.includes('新建')) {
      const links = (text.match(/https?:\/\//g) || []).length;
      const searchQueries = [...text.matchAll(/检索[^|]*/g)].flatMap((m) => [...m[0].matchAll(/`([^`]+)`/g)]).length;
      if (links + searchQueries < 2) findings.push({ rule: 'new-cell-needs-2-evidence', cell: row.cell, detail: `links=${links}, searchQueries=${searchQueries}` });
    }
  }
  if (refs.size < 3) findings.push({ rule: 'too-few-distinct-refs', detail: `found ${refs.size} distinct refs` });
  return {
    id: ID,
    acs: ['AC-G3'],
    status: findings.length > 0 ? 'fail' : 'pass',
    summary: findings.length === 0 ? `${rows.length} rows, ${refs.size} refs.` : `${findings.length} finding(s).`,
    layout: 'compact',
    rows: rows.length,
    refs: [...refs.values()].map((r) => `${r.repo}@${r.ref}`),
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
    for (const w of result.warnings || []) console.log(`  WARN ${w.rule} ${w.detail}`);
    for (const f of result.findings) console.log(`  ${f.rule} ${f.cell ?? ''} ${f.detail}`);
  }
  process.exit(result.status === 'fail' ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main();
}
