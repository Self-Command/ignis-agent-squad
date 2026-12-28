import { sliceLines, tableRows } from './repo.mjs';

const CELL_RE = /^(O\d+)-([A-Z])(?:\/[A-Z])?$/;
const CELL_TOKEN_RE = /\bO\d+-[A-Z](?:\/[A-Z])?\b/g;
const OP_TOKEN_RE = /^[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+$/;

/**
 * Parse the plugin API contract: §1.10 upstream tool annotations, §5 operation
 * catalog, §8 coverage matrix (cell → AC → op → REST/MCP → errors), §11
 * negative surface.
 */
export function parseContract(text) {
  return {
    upstreamTools: parseUpstreamTools(text),
    catalog: parseCatalog(text),
    coverage: parseCoverage(text),
    negative: parseNegativeSurface(text),
  };
}

function backtickTokens(cell) {
  return [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim());
}

function cleanCell(cell) {
  return cell.replace(/`/g, '').trim();
}

/**
 * §8 uses shorthand such as `plugin.settings.get/set` for paired ops.
 * Expand to full op ids (`plugin.settings.get`, `plugin.settings.set`).
 */
function expandOpTokens(cell) {
  const out = [];
  for (const token of backtickTokens(cell)) {
    if (OP_TOKEN_RE.test(token)) {
      out.push(token);
      continue;
    }
    const pair = /^([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)*)\.([a-z0-9_]+)\/([a-z0-9_]+)$/.exec(token);
    if (pair) {
      out.push(`${pair[1]}.${pair[2]}`, `${pair[1]}.${pair[3]}`);
    }
  }
  return out;
}

function parseUpstreamTools(text) {
  const lines = sliceLines(text, /^### 1\.10\s/, /^## 2\./);
  const tools = [];
  for (const line of lines) {
    if (!line.trim().startsWith('|')) continue;
    for (const { cells } of tableRows([line])) {
      if (cells[0] === '工具') continue;
      const names = backtickTokens(cells[0]);
      if (names.length === 0) continue;
      const [readOnlyHint, destructiveHint, idempotentHint, openWorldHint] = cells.slice(1, 5);
      for (const tool of names) {
        tools.push({ tool, readOnlyHint, destructiveHint, idempotentHint, openWorldHint });
      }
    }
  }
  return tools;
}

/** §5: op → { cells, rest, mcp, mutating, confirmGate, idem, limits, section }. */
function parseCatalog(text) {
  const lines = sliceLines(text, /^## 5\. Operation Catalog/, /^## 6\./);
  const ops = [];
  let section = null;
  for (const line of lines) {
    if (/^### /.test(line)) {
      section = line.replace(/^###\s+/, '').trim();
      continue;
    }
    if (!line.trim().startsWith('|')) continue;
    for (const { cells } of tableRows([line])) {
      const opTokens = backtickTokens(cells[0]);
      if (opTokens.length !== 1 || !OP_TOKEN_RE.test(opTokens[0])) continue;
      const op = opTokens[0];
      const cellsRaw = cells[1];
      const cellsList = [...cellsRaw.matchAll(CELL_TOKEN_RE)].map((m) => m[0]);
      const mutatingRaw = cleanCell(cells[4]);
      const confirmRaw = cleanCell(cells[5]);
      ops.push({
        op,
        section,
        cells: cellsList,
        cellsRaw,
        rest: cleanCell(cells[2]),
        mcp: cleanCell(cells[3]),
        mutating: parseFlag(mutatingRaw),
        confirmGate: parseFlag(confirmRaw),
        mutatingRaw,
        confirmRaw,
        idem: cleanCell(cells[6]),
        limits: cleanCell(cells[7]),
      });
    }
  }
  return ops;
}

function parseFlag(raw) {
  if (raw === '✓') return true;
  if (raw === '–' || raw === '—' || raw === '-') return false;
  return 'dynamic';
}

/** §8: cell → { acs, ops, restRaw, mcpRaw, errors, section }. */
function parseCoverage(text) {
  const lines = sliceLines(text, /^## 8\. 覆盖矩阵/, /^## 9\./);
  const rows = [];
  let section = null;
  for (const line of lines) {
    if (/^### /.test(line)) {
      section = line.replace(/^###\s+/, '').trim();
      continue;
    }
    if (!line.trim().startsWith('|')) continue;
    for (const { cells } of tableRows([line])) {
      if (!CELL_RE.test(cells[0])) continue;
      const acs = (cells[1].match(/AC-[A-Za-z0-9]+/g) || []);
      const ops = [...new Set(expandOpTokens(cells[2]).filter((t) => OP_TOKEN_RE.test(t)))];
      const errors = [...new Set((cells[5].match(/\b\d{5}\b/g) || []).map(Number))];
      rows.push({
        cell: cells[0],
        section,
        acs,
        ops,
        opsRaw: cells[2],
        restRaw: cells[3],
        mcpRaw: cells[4],
        errors,
      });
    }
  }
  return rows;
}

/** §11: negative surface statements (AC-O14X / AC-E8). */
function parseNegativeSurface(text) {
  const lines = sliceLines(text, /^## 11\./, /^## 12\./);
  const body = lines.join('\n');
  return {
    text: body,
    mentionsExec: body.includes('/api/exec'),
    mentionsProxy: body.includes('/api/proxy'),
    mentionsEval: /eval/.test(body),
    mentionsLoopbackWhitelist: /admin\.js/.test(body),
  };
}
