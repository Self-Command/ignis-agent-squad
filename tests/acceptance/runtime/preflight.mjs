#!/usr/bin/env node
// S-ENV-preflight — establishes, with evidence, whether a real Ignis instance
// + dedicated QA vault + Multica MCP entry exist for the acceptance run.
// Read-only: never prints key values, never mutates anything.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ENV_NAMES, maskSecret, loadRuntimeConfig, BASE_PATH } from './config.mjs';

export const ID = 'S-ENV-preflight';

function tryMulticaJson(args, env) {
  const cli = env.MULTICA_CLI_PATH || 'multica';
  try {
    const out = execFileSync(cli, [...args, '--output', 'json'], {
      encoding: 'utf8',
      timeout: 20000,
      env,
    });
    return { ok: true, data: JSON.parse(out) };
  } catch (err) {
    const message = String(err.message || err).split(/\r?\n/)[0];
    return { ok: false, error: message };
  }
}

async function probeRoot(origin, fetchImpl, timeoutMs = 5000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${origin}/`, { signal: controller.signal });
    const text = await res.text();
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    return {
      reachable: true,
      httpStatus: res.status,
      service: body?.service ?? null,
      apiStatus: body?.status ?? null,
      authRequired: body?.authRequired ?? null,
    };
  } catch (err) {
    return {
      reachable: false,
      error: String(err.name === 'AbortError' ? 'timeout' : err.message || err).split(/\r?\n/)[0],
    };
  } finally {
    clearTimeout(timer);
  }
}

async function probeVaults(config, fetchImpl, timeoutMs = 5000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${config.origin}${BASE_PATH}/vaults`, {
      headers: { Authorization: `Bearer ${config.apiKey}` },
      signal: controller.signal,
    });
    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    const vaults = Array.isArray(body?.vaults) ? body.vaults : [];
    return {
      httpStatus: res.status,
      authenticated: res.status === 200,
      vaultCount: vaults.length,
      qaVaultPresent: vaults.includes(config.qaVault),
      defaultVaultIsQa: body?.defaultVault === config.qaVault,
      errorCode: body?.errorCode ?? null,
    };
  } catch (err) {
    return {
      error: String(err.name === 'AbortError' ? 'timeout' : err.message || err).split(/\r?\n/)[0],
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @returns {Promise<object>} preflight report; all secret values masked.
 */
export async function runPreflight({ env = process.env, fetchImpl = globalThis.fetch, probeMultica = true } = {}) {
  const checkedAt = new Date().toISOString();
  const loaded = loadRuntimeConfig(env);
  const blockers = [];
  const warnings = [];

  if (loaded.missing.length > 0) blockers.push(`missing env: ${loaded.missing.join(', ')}`);
  for (const e of loaded.errors) blockers.push(e);

  const envView = {
    [ENV_NAMES.origin]: env[ENV_NAMES.origin] ? env[ENV_NAMES.origin] : 'absent',
    [ENV_NAMES.apiKey]: maskSecret(env[ENV_NAMES.apiKey]),
    [ENV_NAMES.qaVault]: env[ENV_NAMES.qaVault] || 'absent',
  };

  const ignis = { root: null, vaults: null };
  const origin = (env[ENV_NAMES.origin] || '').trim().replace(/\/+$/, '');
  if (origin) {
    ignis.root = await probeRoot(origin, fetchImpl);
    if (!ignis.root.reachable) {
      blockers.push(`Ignis unreachable at ${origin}: ${ignis.root.error}`);
    } else if (ignis.root.service && !/ignis/i.test(ignis.root.service)) {
      warnings.push(`root probe service="${ignis.root.service}" does not look like Ignis`);
    }
  }
  if (loaded.ok) {
    ignis.vaults = await probeVaults(loaded.config, fetchImpl);
    if (!ignis.vaults.authenticated) {
      blockers.push(`GET ${BASE_PATH}/vaults returned HTTP ${ignis.vaults.httpStatus ?? 'error'} (API key rejected or plugin not mounted)`);
    } else if (!ignis.vaults.qaVaultPresent) {
      blockers.push(`QA vault "${loaded.config.qaVault}" is not in enabled vaults (count=${ignis.vaults.vaultCount})`);
    }
  }

  const multica = { workspaceMcp: null, agents: null };
  if (probeMultica) {
    const mcp = tryMulticaJson(['workspace', 'mcp', 'list'], env);
    if (mcp.ok) {
      const names = (mcp.data || []).map((m) => m.name);
      multica.workspaceMcp = {
        entries: (mcp.data || []).map((m) => ({ name: m.name, transport: m.transport })),
        ignisEntryPresent: names.some((n) => /^ignis$/i.test(n)),
      };
      if (!multica.workspaceMcp.ignisEntryPresent) {
        blockers.push('workspace MCP server "ignis" is not registered (AC-E5 prerequisite)');
      }
    } else {
      multica.workspaceMcp = { error: mcp.error };
      warnings.push(`could not list workspace MCP servers: ${mcp.error}`);
    }
    const agents = tryMulticaJson(['agent', 'list'], env);
    if (agents.ok) {
      const list = Array.isArray(agents.data) ? agents.data : [];
      const withEnv = list.filter((a) => a.has_custom_env && (a.custom_env_key_count || 0) > 0);
      multica.agents = {
        total: list.length,
        agentsWithCustomEnv: withEnv.map((a) => a.name),
        filterHasCustomEnv: list.some((a) => a.name === 'filter' && a.has_custom_env),
      };
      if (withEnv.length === 0) {
        blockers.push('no agent has custom_env (IGNIS_API_KEY not delivered to any runtime; AC-E5 prerequisite)');
      }
    } else {
      multica.agents = { error: agents.error };
      warnings.push(`could not list agents: ${agents.error}`);
    }
  }

  const ready = blockers.length === 0;
  return {
    id: ID,
    acs: ['AC-G6', 'AC-E5', 'AC-G4'],
    status: ready ? 'pass' : 'blocked',
    checkedAt,
    ready,
    env: envView,
    ignis,
    multica,
    blockers,
    warnings,
    summary: ready
      ? 'Ignis reachable, QA vault present, workspace MCP "ignis" and agent custom_env ready.'
      : `not ready (${blockers.length} blocker(s)): ${blockers.join(' | ')}`,
  };
}

async function main() {
  const json = process.argv.includes('--json');
  const report = await runPreflight();
  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`[${report.id}] ${report.status.toUpperCase()} — ${report.summary}`);
    console.log('  env:', JSON.stringify(report.env));
    console.log('  ignis:', JSON.stringify(report.ignis));
    console.log('  multica:', JSON.stringify(report.multica));
    for (const w of report.warnings) console.log(`  WARN ${w}`);
  }
  process.exit(0);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main();
}
