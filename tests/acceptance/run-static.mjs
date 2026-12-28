#!/usr/bin/env node
// Aggregates the standalone static guards (G1/G2/G3/G4-secret/G5) into one
// JSON or table report. Exit code 1 when any guard fails; --strict also fails
// on blocked/incomplete (use in CI once DEV-152/154/156 have landed).
import { pathToFileURL } from 'node:url';
import { scanRepo } from './static/secret-scan.mjs';
import { scanG1 } from './static/scan-g1-admin-plane.mjs';
import { scanG2 } from './static/scan-g2-hardcoding.mjs';
import { checkG3 } from './static/check-g3-source-map.mjs';
import { checkG5 } from './static/check-g5-upstream-tests.mjs';

export function runStaticChecks({ checkRefs = false, runUpstream = false } = {}) {
  const checks = [
    scanRepo(),
    scanG1(),
    scanG2(),
    checkG3({ checkRefs }),
    checkG5({ run: runUpstream }),
  ];
  const summary = { pass: 0, fail: 0, blocked: 0, incomplete: 0 };
  for (const c of checks) summary[c.status] = (summary[c.status] || 0) + 1;
  return {
    schema: 'acceptance-static-report/v1',
    generatedAt: new Date().toISOString(),
    checks,
    summary,
  };
}

function main() {
  const args = new Set(process.argv.slice(2));
  const report = runStaticChecks({
    checkRefs: args.has('--check-refs') || process.env.ACCEPTANCE_CHECK_REFS === '1',
    runUpstream: args.has('--run-upstream') || process.env.ACCEPTANCE_RUN_UPSTREAM_TESTS === '1',
  });
  if (args.has('--json')) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    for (const c of report.checks) {
      console.log(`[${c.id}] ${c.status.toUpperCase()} — ${c.summary}`);
      for (const f of c.findings || []) {
        console.log(`  ${f.rule} ${f.file ?? f.cell ?? ''} ${f.detail ?? ''}`);
      }
      if (c.parts) console.log(`  parts: ${JSON.stringify(c.parts)}`);
    }
    console.log('summary:', JSON.stringify(report.summary));
  }
  const failed = report.summary.fail > 0 || (args.has('--strict') && (report.summary.blocked + report.summary.incomplete) > 0);
  process.exit(failed ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main();
}
