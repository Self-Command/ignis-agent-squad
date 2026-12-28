import { escapeCell } from './repo.mjs';

/** Expected v2 cells per PRD §8.2 / §15 errata (PR #5). A drift fails matrix.test.mjs. */
export const EXPECTED_V2_CELLS = [
  'O5-M',
  'O6-M',
  'O8-Q',
  'O9-X',
  'O11-X',
  'O11-M/D',
  'O16-M',
];

export const EXPECTED_COUNTS = {
  v1Cells: 73,
  v1Acs: 72,
  negativeCells: 1,
  extensions: 8,
  guardrails: 7,
  totalAcs: 88,
  v2Cells: 7,
};

function acTestId(ac) {
  return `R-${ac}`;
}

function unique(values) {
  return [...new Set(values)];
}

function orderAcsByFirstCell(cells) {
  // One AC per group; O6-W and O6-D share AC-O6W (first occurrence wins order).
  const byAc = new Map();
  for (const cell of cells) {
    for (const ac of cell.acs) {
      if (!byAc.has(ac)) byAc.set(ac, []);
      byAc.get(ac).push(cell);
    }
  }
  return byAc;
}

/**
 * Build the 1:1 acceptance matrix from PRD + contract + curated bindings.
 * Pure function: no I/O, so tests can re-derive it and compare with the doc.
 */
export function buildMatrix({ prd, contract, extraAcs, extraTests, staticChecks }) {
  const catalogByOp = new Map(contract.catalog.map((op) => [op.op, op]));
  const coverageByCell = new Map(contract.coverage.map((row) => [row.cell, row]));

  const v1Cells = prd.cells.filter((c) => !c.isV2 && !c.isNegative);
  const v2Cells = prd.cells.filter((c) => c.isV2);
  const negativeCells = prd.cells.filter((c) => c.isNegative);

  const extraById = new Map(extraTests.map((t) => [t.id, t]));
  const staticChecksByAc = new Map();
  for (const check of staticChecks) {
    for (const ac of check.acs) {
      if (!staticChecksByAc.has(ac)) staticChecksByAc.set(ac, []);
      staticChecksByAc.get(ac).push(check.id);
    }
  }
  const extraTestsByAc = new Map();
  for (const test of extraTests) {
    if (!extraTestsByAc.has(test.ac)) extraTestsByAc.set(test.ac, []);
    extraTestsByAc.get(test.ac).push(test.id);
  }

  const cellAcs = [];
  // Keep PRD §8.2 document order (O14-X stays inside the O14 block).
  const grouped = orderAcsByFirstCell(prd.cells.filter((c) => !c.isV2));
  for (const [ac, cells] of grouped) {
    const isNegative = cells.some((c) => c.isNegative);
    const coverageRows = cells.map((c) => coverageByCell.get(c.cell)).filter(Boolean);
    const cellNames = cells.map((c) => c.cell);
    const ops = unique(coverageRows.flatMap((r) => r.ops || []));
    const opEntries = ops.map((op) => {
      const cat = catalogByOp.get(op);
      return {
        op,
        known: Boolean(cat),
        rest: cat ? cat.rest : '',
        mcp: cat ? cat.mcp : '',
        mutating: cat ? cat.mutating : null,
        confirmGate: cat ? cat.confirmGate : null,
      };
    });
    const errors = unique(coverageRows.flatMap((r) => r.errors || [])).sort((a, b) => a - b);
    const acceptance =
      cells.map((c) => c.acceptance).find((t) => t && t.length > 0) || '';
    const tests = unique([
      ...(isNegative ? [] : [acTestId(ac)]),
      ...(staticChecksByAc.get(ac) || []),
      ...(extraTestsByAc.get(ac) || []),
    ]);
    cellAcs.push({
      ac,
      kind: isNegative ? 'negative' : 'cell',
      cells: cellNames,
      object: cells[0].object,
      family: cells.map((c) => c.family).join('/'),
      v2: false,
      acceptance,
      ops: opEntries,
      errors,
      tests,
      rawCoverage: coverageRows,
    });
  }

  const buildExtraKind = (kind, source) => {
    const ids = Object.keys(source).sort((a, b) => {
      const na = Number(a.replace(/\D/g, ''));
      const nb = Number(b.replace(/\D/g, ''));
      return na - nb;
    });
    return ids.map((ac) => {
      const meta = source[ac];
      const acceptance = prd.acceptance[ac] || '';
      const tests = unique([
        ...(meta.checks || []),
        ...(staticChecksByAc.get(ac) || []),
        ...(extraTestsByAc.get(ac) || []),
      ]);
      const ops = (meta.ops || []).map((op) => {
        const cat = catalogByOp.get(op);
        return {
          op,
          known: Boolean(cat),
          rest: cat ? cat.rest : '',
          mcp: cat ? cat.mcp : '',
          mutating: cat ? cat.mutating : null,
          confirmGate: cat ? cat.confirmGate : null,
        };
      });
      return {
        ac,
        kind,
        cells: meta.cells || [],
        mechanism: meta.mechanism || '',
        acceptance,
        ops,
        errors: [],
        tests,
      };
    });
  };

  const extensionAcs = buildExtraKind('extension', extraAcs.extensions);
  const guardrailAcs = buildExtraKind('guardrail', extraAcs.guardrails);
  const allAcs = [...cellAcs, ...extensionAcs, ...guardrailAcs];

  return {
    counts: {
      v1Cells: v1Cells.length,
      v1Acs: cellAcs.filter((r) => r.kind === 'cell').map((r) => r.ac).length,
      negativeCells: negativeCells.length,
      negativeAcs: cellAcs.filter((r) => r.kind === 'negative').length,
      extensions: extensionAcs.length,
      guardrails: guardrailAcs.length,
      totalAcs: allAcs.length,
      v2Cells: v2Cells.length,
    },
    v1Cells,
    v2Cells,
    negativeCells,
    cellAcs,
    extensionAcs,
    guardrailAcs,
    allAcs,
    extraTests,
    staticChecks,
    extraById,
  };
}

function renderOps(ops) {
  if (ops.length === 0) return '—';
  return ops
    .map((o) => {
      if (!o.known) return `\`${o.op}\`（契约 §5 缺失）`;
      const rest = o.rest ? `\`${escapeCell(o.rest)}\`` : '—';
      const mcp = o.mcp ? `\`${escapeCell(o.mcp)}\`` : '—';
      return `\`${o.op}\` → REST ${rest} · MCP ${mcp}`;
    })
    .join('<br>');
}

function renderTests(tests) {
  return tests.length ? tests.map((t) => `\`${t}\``).join(', ') : '—';
}

/** Render docs/qa/acceptance-matrix.md deterministically from the built matrix. */
export function renderMatrixDoc(matrix) {
  const c = matrix.counts;
  const lines = [];
  lines.push('# Ignis Agent Squad v1 — AC 1:1 验收矩阵');
  lines.push('');
  lines.push(
    '> **来源**：`docs/product/0001-ignis-agent-squad.md`（`main`，PR #5 勘误后：73 个 v1 矩阵格 / 72 个 v1 AC + 负向 `AC-O14X`）· `docs/api/plugin-api-contract.md`（`main`，PR #4：§5 Operation Catalog、§8 覆盖矩阵）· PRD §7.1（G1–G7）、§9（E1–E8）。',
  );
  lines.push(
    '> **生成**：本文件由 `node tests/acceptance/generate-matrix.mjs` 从上述规格派生；`tests/acceptance/matrix.test.mjs` 断言本文件与生成结果逐字节一致，禁止手改。',
  );
  lines.push(
    '> **状态与证据**：每格运行结果记录在 `docs/qa/acceptance-report.md`；本矩阵只定义 AC ↔ 格 ↔ 入口 ↔ 测试 ID 的 1:1 绑定。',
  );
  lines.push('');
  lines.push('## 计数核对');
  lines.push('');
  lines.push('| 项 | 数量 | 期望 |');
  lines.push('|---|---|---|');
  lines.push(`| v1 矩阵格 | ${c.v1Cells} | ${EXPECTED_COUNTS.v1Cells} |`);
  lines.push(
    `| v1 AC（\`O6-W\` 与 \`O6-D\` 共用 \`AC-O6W\`） | ${c.v1Acs} | ${EXPECTED_COUNTS.v1Acs} |`,
  );
  lines.push(
    `| 负向格 / 负向 AC（\`O14-X\` / \`AC-O14X\`） | ${c.negativeCells} / ${c.negativeAcs} | ${EXPECTED_COUNTS.negativeCells} |`,
  );
  lines.push(`| 扩展入口 AC（AC-E1–AC-E8） | ${c.extensions} | ${EXPECTED_COUNTS.extensions} |`);
  lines.push(`| 横切 AC（AC-G1–AC-G7） | ${c.guardrails} | ${EXPECTED_COUNTS.guardrails} |`);
  lines.push(`| 本矩阵 AC 总行数 | ${c.totalAcs} | ${EXPECTED_COUNTS.totalAcs} |`);
  lines.push(`| v2 格（不要求 v1 验收） | ${c.v2Cells} | ${EXPECTED_COUNTS.v2Cells} |`);
  lines.push('');
  lines.push('## 1. 对象 × 操作（AC-O*）');
  lines.push('');
  lines.push('| AC | 格 | PRD §8.2 验收标准 | 入口 op → REST · MCP | 关键错误码 | 验证 / 测试 ID |');
  lines.push('|---|---|---|---|---|---|');
  for (const row of matrix.cellAcs) {
    const cellsLabel = row.kind === 'negative' ? `${row.cells.join(', ')}（负向）` : row.cells.join(', ');
    const ops = row.kind === 'negative' ? '无入口（负向，见契约 §11）' : renderOps(row.ops);
    const errors = row.errors.length ? row.errors.join(', ') : '—';
    lines.push(
      `| **${row.ac}** | ${cellsLabel} | ${escapeCell(row.acceptance)} | ${ops} | ${errors} | ${renderTests(row.tests)} |`,
    );
  }
  lines.push('');
  lines.push('## 2. 扩展入口（AC-E1–AC-E8）');
  lines.push('');
  lines.push('| AC | PRD §9 验收标准 | 接入机制 | 入口 op | 验证 / 测试 ID |');
  lines.push('|---|---|---|---|---|');
  for (const row of matrix.extensionAcs) {
    const ops = row.ops.map((o) => `\`${o.op}\``).join(', ') || '—';
    lines.push(
      `| **${row.ac}** | ${escapeCell(row.acceptance)} | ${escapeCell(row.mechanism)} | ${ops} | ${renderTests(row.tests)} |`,
    );
  }
  lines.push('');
  lines.push('## 3. 横切约束（AC-G1–AC-G7）');
  lines.push('');
  lines.push('| AC | PRD 验收标准 | 落点 | 验证 / 测试 ID |');
  lines.push('|---|---|---|---|');
  for (const row of matrix.guardrailAcs) {
    lines.push(
      `| **${row.ac}** | ${escapeCell(row.acceptance)} | ${escapeCell(row.mechanism)} | ${renderTests(row.tests)} |`,
    );
  }
  lines.push('');
  lines.push('## 4. v2 格（不要求 v1 验收）');
  lines.push('');
  lines.push('| 格 | PRD §8.2 v1 能力 | 来源 / 理由 |');
  lines.push('|---|---|---|');
  for (const cell of matrix.v2Cells) {
    lines.push(`| ${cell.cell} | ${escapeCell(cell.ability)} | ${escapeCell(cell.source)} |`);
  }
  lines.push('');
  lines.push('## 5. 额外必测（架构 §7 hand-off + 契约横切）');
  lines.push('');
  lines.push(
    '来源：`docs/architecture/0001-ignis-agent-squad-v1.md` §6/§7（DEV-153 行：只读/路径/确认拒绝用例、AC-E5 `${IGNIS_API_KEY}` 真实 Multica MCP 会话展开、AC-O14X 负向、审计无正文/密钥、secret scan）。逐项状态见报告 §5。',
  );
  lines.push('');
  lines.push('| 测试 ID | 关联 AC | 用例 | 方式 |');
  lines.push('|---|---|---|---|');
  for (const t of matrix.extraTests) {
    lines.push(`| \`${t.id}\` | ${t.ac} | ${escapeCell(t.title)} | ${escapeCell(t.method)} |`);
  }
  lines.push('');
  lines.push('## 6. 静态 / 契约检查');
  lines.push('');
  lines.push('| 检查 ID | 检查项 | 关联 AC | 入口 |');
  lines.push('|---|---|---|---|');
  for (const s of matrix.staticChecks) {
    lines.push(
      `| \`${s.id}\` | ${escapeCell(s.title)} | ${s.acs.join(', ')} | \`${s.script}\` |`,
    );
  }
  lines.push('');
  lines.push('## 7. 运行方式');
  lines.push('');
  lines.push('```bash');
  lines.push('# 规格 ↔ 契约 ↔ 矩阵 一致性 + 静态检查（无需 Ignis）');
  lines.push('node --test tests/acceptance/');
  lines.push('');
  lines.push('# 静态检查汇总（JSON 输出，可入报告/CI）');
  lines.push('node tests/acceptance/run-static.mjs --json');
  lines.push('');
  lines.push('# 验收环境预检（只读，不打印密钥）');
  lines.push('node tests/acceptance/runtime/preflight.mjs');
  lines.push('```');
  lines.push('');
  return lines.join('\n');
}
