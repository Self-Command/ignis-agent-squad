#!/usr/bin/env node
// R-AC-* per-cell runtime acceptance runner (real Ignis QA environment).
// Loads QA config from env or IGNIS_QA_ENV_FILE, cleans the QA workspace
// (QA-Acceptance/), runs each object suite against the dedicated QA vault,
// and emits per-cell PASS / FAIL / BLOCKED + evidence.
//
// Never prints the API key. Usage:
//   IGNIS_QA_ENV_FILE=<path> node tests/acceptance/runtime/v1-cells.mjs [--json] [--out <file>]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadRuntimeConfig } from './config.mjs';
import { createCtx, WORKSPACE } from './suite/harness.mjs';

function cleanupTempVaults(vaultsDir) {
  // Remove only vault directories created by this suite (ignis-qa-tmp-*); never touch others.
  if (!vaultsDir || !fs.existsSync(vaultsDir)) return;
  for (const name of fs.readdirSync(vaultsDir)) {
    if (/^ignis-qa-tmp-/.test(name)) {
      fs.rmSync(path.join(vaultsDir, name), { recursive: true, force: true });
    }
  }
}

const SUITES = [
  ['vault-folder', './suite/vault-folder.mjs'],
  ['note-attachment', './suite/note-attachment.mjs'],
  ['property-tag', './suite/property-tag.mjs'],
  ['link-canvas-base', './suite/link-canvas-base.mjs'],
  ['plugin-server', './suite/plugin-server.mjs'],
  ['bridge-extension-ui', './suite/bridge-extension-ui.mjs'],
];
// Online-only pass (run separately with an Ignis browser tab open); its
// results override the offline BLOCKED entries for these cells.
const ONLINE_SUITES = [['bridge-online', './suite/bridge-online.mjs']];

async function cleanWorkspace(ctx) {
  const stat = await ctx.rest('GET', `/folders/stat?path=${encodeURIComponent(WORKSPACE)}`);
  if (stat.status === 200) {
    const del = await ctx.rest(
      'DELETE',
      `/folders?path=${encodeURIComponent(WORKSPACE)}&recursive=true&permanent=true&confirm=${encodeURIComponent(WORKSPACE)}`,
    );
    if (del.status >= 300) {
      throw new Error(`cleanup failed: HTTP ${del.status} ${String(del.text).slice(0, 120)}`);
    }
  }
}

export async function runCells({ env = process.env, only = null } = {}) {
  const loaded = loadRuntimeConfig(env);
  if (!loaded.ok) {
    return {
      status: 'blocked',
      blockers: [...loaded.missing.map((m) => `missing env: ${m}`), ...loaded.errors],
      cells: [],
    };
  }
  const config = loaded.config;
  const ctx = createCtx({ config });
  const state = { vaultsDir: env.IGNIS_QA_VAULTS_DIR || null, cleanup: [] };
  try {
    await cleanWorkspace(ctx);
    const pool = only ? [...SUITES, ...ONLINE_SUITES] : SUITES;
    for (const [name, modPath] of pool) {
      if (only && !only.includes(name)) continue;
      let mod;
      try {
        mod = await import(modPath);
      } catch (err) {
        if (err.code === 'ERR_MODULE_NOT_FOUND') continue;
        throw err;
      }
      await mod.run(ctx, state);
    }
  } finally {
    cleanupTempVaults(state.vaultsDir);
    await ctx.close();
  }
  const counts = { PASS: 0, FAIL: 0, BLOCKED: 0 };
  for (const c of ctx.results) counts[c.result] += 1;
  return {
    status: counts.FAIL > 0 ? 'fail' : 'ok',
    checkedAt: new Date().toISOString(),
    origin: config.origin,
    vault: config.qaVault,
    counts,
    requestCount: ctx.requestIds.length,
    cells: ctx.results,
    requestIds: ctx.requestIds,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const outIdx = args.indexOf('--out');
  const outFile = outIdx >= 0 ? args[outIdx + 1] : null;
  const onlyIdx = args.indexOf('--only');
  const only = onlyIdx >= 0 ? args[onlyIdx + 1].split(',') : null;
  const report = await runCells({ only });
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(report, null, 2) + '\n', 'utf8');
  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    if (report.status === 'blocked') {
      console.log(`[R-AC] BLOCKED — ${report.blockers.join(' | ')}`);
    } else {
      for (const c of report.cells) console.log(`${c.result.padEnd(7)} ${c.cell}  ${c.evidence}`);
      console.log(`summary: ${JSON.stringify(report.counts)} (requests=${report.requestCount})`);
    }
  }
  process.exit(report.status === 'fail' ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main();
}
