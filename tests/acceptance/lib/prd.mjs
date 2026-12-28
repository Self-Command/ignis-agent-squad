import { sliceLines, tableRows } from './repo.mjs';

const CELL_RE = /^(O\d+)-([A-Z])(?:\/([A-Z]))?$/;
const AC_RE = /AC-[A-Za-z0-9]+/g;

/**
 * Parse the PRD (§7.1, §8.2, §9, §10) into the normative sets used by the
 * acceptance matrix. Throws when a section cannot be found so a PRD wording
 * change fails loudly instead of silently shrinking coverage.
 */
export function parsePrd(text) {
  return {
    guardrails: parseGuardrailTable(text),
    cells: parseMatrixCells(text),
    extensions: parseExtensionEntries(text),
    acceptance: parseAcceptanceCriteria(text),
    summary: parseSection10(text),
  };
}

/** §8.2: every matrix row — v1 cells, v2 rows, and the negative O14-X cell. */
function parseMatrixCells(text) {
  const lines = sliceLines(text, /^### 8\.2\s/, /^## 9\./);
  const cells = [];
  let section = null;
  for (const line of lines) {
    if (/^####\s/.test(line)) {
      section = line.replace(/^####\s+/, '').trim();
      continue;
    }
    if (!line.trim().startsWith('|')) continue;
    for (const { cells: cols } of tableRows([line])) {
      const m = CELL_RE.exec(cols[0]);
      if (!m) continue;
      const acIds = [...cols[3].matchAll(/\*\*(AC-[A-Za-z0-9]+)\*\*/g)].map((x) => x[1]);
      const isNegative = acIds.includes('AC-O14X');
      const isV2 = acIds.length === 0;
      cells.push({
        cell: cols[0],
        object: `O${m[1]}`,
        family: m[2],
        section,
        ability: cols[1],
        source: cols[2],
        acceptanceRaw: cols[3],
        acs: acIds,
        isV2,
        isNegative,
        acceptance: cleanAcceptance(cols[3]),
      });
    }
  }
  return cells;
}

function cleanAcceptance(raw) {
  return raw
    .replace(/^\*\*AC-[A-Za-z0-9]+\*\*(?:（[^）]*）)?[:：]?\s*/, '')
    .trim();
}

/** §9: extension entry table rows E1–E8. */
function parseExtensionEntries(text) {
  const lines = sliceLines(text, /^## 9\./, /^## 10\./);
  const entries = [];
  for (const line of lines) {
    if (!line.trim().startsWith('|')) continue;
    for (const { cells: cols } of tableRows([line])) {
      if (!/^E\d+$/.test(cols[0])) continue;
      entries.push({
        id: cols[0],
        title: cols[1],
        responsibility: cols[2],
        access: cols[3],
        source: cols[4],
        v1: cols[5],
      });
    }
  }
  return entries;
}

/** §9 acceptance bullets: AC-E1…AC-E8 and AC-G1…AC-G7. */
function parseAcceptanceCriteria(text) {
  const lines = sliceLines(text, /^## 9\./, /^## 10\./);
  const criteria = {};
  for (const line of lines) {
    const m = /^-\s+\*\*(AC-(?:E|G)\d+)\*\*[:：]\s*(.+)$/.exec(line.trim());
    if (!m) continue;
    criteria[m[1]] = m[2].trim();
  }
  return criteria;
}

/** §7.1 generality constraints: G1–G7 rows and their AC ids. */
function parseGuardrailTable(text) {
  const lines = sliceLines(text, /^### 7\.1\s/, /^### 7\.2\s/);
  const rows = [];
  for (const line of lines) {
    if (!line.trim().startsWith('|')) continue;
    for (const { cells: cols } of tableRows([line])) {
      if (!/^G\d+$/.test(cols[0])) continue;
      rows.push({
        id: cols[0],
        constraint: cols[1],
        acceptance: cols[2],
        ac: (cols[2].match(/AC-G\d+/) || [null])[0],
      });
    }
  }
  return rows;
}

/** §10 summary table: area → AC list. */
function parseSection10(text) {
  const lines = sliceLines(text, /^## 10\./, /^## 11\./);
  const rows = [];
  for (const line of lines) {
    if (!line.trim().startsWith('|')) continue;
    for (const { cells: cols } of tableRows([line])) {
      if (cols[0] === '区域' || !cols[1]) continue;
      const explicit = cols[1].match(AC_RE) || [];
      const range = /AC-([A-Z])(\d+)\s*…\s*AC-\1(\d+)/.exec(cols[1]);
      rows.push({ area: cols[0], raw: cols[1], explicit, range });
    }
  }
  return rows;
}
