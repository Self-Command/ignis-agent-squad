#!/usr/bin/env node
// AC-E5 — real MCP session against the plugin's `/api/ext/local-rest-api/mcp/`
// endpoint (initialize → tools/list → tools/call, Bearer auth), self-hosted
// from the local QA env (process env or IGNIS_QA_ENV_FILE; never printed).
//
// Optional `--agent-mcp`: attach the `ignis` entry to this agent via
// `multica agent update <self> --mcp-config-file <tmp>` (literal QA key in
// Multica storage only), verify a real agent runtime call, then ALWAYS clear
// with `--mcp-config null`. If the platform rejects the update (403 etc.),
// that is recorded as platform-permission evidence — not an Operator todo.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { loadRuntimeConfig, maskSecret, BASE_PATH, ENV_NAMES } from './config.mjs';
import { IgnisClient, parseToolResult } from './client.mjs';

export const ID = 'AC-E5';
const DEFAULT_AGENT_ID = '822a259e-0e5b-4ea0-bc33-01251ba628bb';
const REQUIRED_TOOLS = ['vault_list', 'vault_read', 'folder_create', 'capabilities_list', 'trash_list'];
const BANNED_TOOLS = ['exec', 'eval', 'proxy', 'api_exec', 'run_script', 'runScript'];

export function scrub(text, secret) {
  if (!secret) return String(text ?? '');
  return String(text ?? '').split(secret).join('«redacted-key»');
}

function excerpt(text, secret, max = 300) {
  return scrub(text, secret).replace(/\s+/g, ' ').trim().slice(0, max);
}

function runCli(cli, args, { env, timeoutMs = 30000 } = {}) {
  const proc = spawnSync(cli, args, { encoding: 'utf8', timeout: timeoutMs, env, shell: process.platform === 'win32' && /\.cmd$/i.test(cli) });
  return {
    exitCode: proc.status,
    signal: proc.signal ?? null,
    stdout: proc.stdout || '',
    stderr: proc.stderr || '',
    error: proc.error ? String(proc.error.message || proc.error) : null,
  };
}

async function directMcpSession(config, { fetchImpl = globalThis.fetch } = {}) {
  const client = new IgnisClient({
    origin: config.origin,
    apiKey: config.apiKey,
    vault: config.qaVault,
    fetchImpl,
    timeoutMs: 15000,
  });
  const out = {
    ok: false,
    mcpEndpoint: `${config.origin}${BASE_PATH}/mcp/`,
    protocolVersion: null,
    serverInfo: null,
    sessionIdReturned: false,
    toolCount: null,
    requiredToolsPresent: null,
    bannedToolsPresent: null,
    toolsCall: [],
    error: null,
  };
  try {
    await client.initialize();
    out.protocolVersion = client.protocolVersion;
    out.serverInfo = client.serverInfo;
    out.sessionIdReturned = Boolean(client.sessionId);

    const tools = await client.listTools();
    const names = tools.map((t) => t.name);
    out.toolCount = names.length;
    out.requiredToolsPresent = Object.fromEntries(REQUIRED_TOOLS.map((n) => [n, names.includes(n)]));
    out.bannedToolsPresent = BANNED_TOOLS.filter((b) => names.includes(b));
    if (!Object.values(out.requiredToolsPresent).every(Boolean)) {
      throw new Error(`tools/list missing required tools: ${JSON.stringify(out.requiredToolsPresent)}`);
    }
    if (out.bannedToolsPresent.length > 0) {
      throw new Error(`tools/list exposes banned tools: ${out.bannedToolsPresent.join(', ')}`);
    }

    const capRaw = await client.callTool('capabilities_list', {});
    const cap = parseToolResult(capRaw);
    const capOk =
      !cap.isError &&
      cap.body &&
      cap.body.vault === config.qaVault &&
      Array.isArray(cap.body.coreOps) &&
      cap.body.coreOps.length === 79;
    out.toolsCall.push({
      name: 'capabilities_list',
      ok: Boolean(capOk),
      isError: cap.isError,
      requestId: cap.requestId,
      coreOps: cap.body && Array.isArray(cap.body.coreOps) ? cap.body.coreOps.length : null,
      vault: cap.body?.vault ?? null,
      policy: cap.body?.policy ?? null,
    });
    if (!capOk) throw new Error(`capabilities_list returned unexpected payload (requestId=${cap.requestId})`);

    const listRaw = await client.callTool('vault_list', { path: '' });
    const list = parseToolResult(listRaw);
    const listOk = !list.isError && list.body && Array.isArray(list.body.files);
    out.toolsCall.push({
      name: 'vault_list',
      ok: Boolean(listOk),
      isError: list.isError,
      requestId: list.requestId,
      entryCount: list.body && Array.isArray(list.body.files) ? list.body.files.length : null,
    });
    if (!listOk) throw new Error(`vault_list returned unexpected payload (requestId=${list.requestId})`);

    out.ok = true;
  } catch (err) {
    out.error = excerpt(err.message || err, config.apiKey);
  } finally {
    await client.close().catch(() => {});
  }
  return out;
}

export function buildMcpConfig(config) {
  return {
    mcpServers: {
      ignis: {
        type: 'http',
        url: `${config.origin}${BASE_PATH}/mcp/`,
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          'X-Ignis-Vault': config.qaVault,
        },
      },
    },
  };
}

function defaultClaudeRunner(claudeBin, args, opts) {
  const proc = spawnSync(claudeBin, args, opts);
  return {
    exitCode: proc.status,
    stdout: proc.stdout || '',
    stderr: proc.stderr || '',
    error: proc.error ? String(proc.error.message || proc.error) : null,
  };
}

export function agentMcpSelfTest(config, { env = process.env, claudeBin = 'claude', cliRunner = null, claudeRunner = null } = {}) {
  const cli = env.MULTICA_CLI_PATH || 'multica';
  const agentId = env.MULTICA_AGENT_ID || DEFAULT_AGENT_ID;
  const runCliFn = cliRunner || ((args, opts) => runCli(cli, args, opts));
  const runClaudeFn = claudeRunner || ((args, opts) => defaultClaudeRunner(claudeBin, args, opts));
  const out = {
    attempted: false,
    agentId,
    attached: false,
    storedConfigVisible: false,
    realAgentRun: { attempted: false, ok: false },
    cleared: false,
    status: 'skipped',
    error: null,
  };
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ignis-e5-'));
  const cfgFile = path.join(tmpDir, 'ignis-mcp.json');
  try {
    out.attempted = true;
    fs.writeFileSync(cfgFile, JSON.stringify(buildMcpConfig(config)), { encoding: 'utf8', mode: 0o600 });

    const update = runCliFn(['agent', 'update', agentId, '--mcp-config-file', cfgFile, '--output', 'json'], { env });
    if (update.exitCode !== 0) {
      out.status = 'blocked-platform';
      out.error = excerpt(update.error || update.stderr || update.stdout || `exit ${update.exitCode}`, config.apiKey);
      return out;
    }
    out.attached = true;

    const stored = runCliFn(['agent', 'get', agentId, '--output', 'json'], { env });
    if (stored.exitCode === 0) {
      try {
        const agent = JSON.parse(stored.stdout);
        out.storedConfigVisible = agent.mcp_config_redacted === true || agent.mcp_config !== null;
      } catch {
        out.error = 'agent get returned non-JSON';
      }
    }

    // Real agent runtime check: a fresh Claude Code session with ONLY this MCP
    // config (--strict-mcp-config) must see and call the ignis tool.
    out.realAgentRun = {
      attempted: true,
      ok: false,
      runtime: 'claude -p (Claude Code CLI, --strict-mcp-config)',
      prompt: 'Call the MCP tool vault_list with arguments {"path": ""} from the ignis server, then reply with only the JSON result.',
      exitCode: null,
      toolName: 'mcp__ignis__vault_list',
      resultExcerpt: null,
      error: null,
    };
    const claude = runClaudeFn(
      [
        '-p',
        out.realAgentRun.prompt,
        '--mcp-config',
        cfgFile,
        '--strict-mcp-config',
        '--allowedTools',
        'mcp__ignis__vault_list',
        '--output-format',
        'json',
      ],
      { encoding: 'utf8', timeout: 180000, cwd: tmpDir, env },
    );
    out.realAgentRun.exitCode = claude.exitCode ?? claude.status ?? null;
    if (claude.error) {
      out.realAgentRun.error = excerpt(claude.error, config.apiKey);
    } else {
      const combined = `${claude.stdout || ''}\n${claude.stderr || ''}`;
      out.realAgentRun.resultExcerpt = excerpt(claude.stdout || claude.stderr, config.apiKey, 600);
      out.realAgentRun.ok =
        out.realAgentRun.exitCode === 0 &&
        /mcp__ignis__vault_list|vault_list/.test(combined) &&
        /files/i.test(combined);
      if (!out.realAgentRun.ok && !out.realAgentRun.error) {
        out.realAgentRun.error = excerpt(claude.stderr || claude.stdout, config.apiKey);
      }
    }
    out.status = out.realAgentRun.ok ? 'pass' : 'partial';
    return out;
  } catch (err) {
    out.error = excerpt(err.message || err, config.apiKey);
    out.status = 'error';
    return out;
  } finally {
    if (out.attached) {
      const clear = runCliFn(['agent', 'update', agentId, '--mcp-config', 'null', '--output', 'json'], { env });
      out.cleared = clear.exitCode === 0;
      if (!out.cleared) {
        out.clearError = excerpt(clear.error || clear.stderr || clear.stdout, config.apiKey);
      } else {
        const after = runCliFn(['agent', 'get', agentId, '--output', 'json'], { env });
        try {
          const agent = JSON.parse(after.stdout);
          out.verifiedCleared = agent.mcp_config === null;
        } catch {
          out.verifiedCleared = false;
        }
      }
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export async function runE5({
  env = process.env,
  fetchImpl = globalThis.fetch,
  agentMcp = false,
  claudeBin = 'claude',
  cliRunner = null,
  claudeRunner = null,
} = {}) {
  const loaded = loadRuntimeConfig(env);
  const checkedAt = new Date().toISOString();
  if (!loaded.ok) {
    return {
      id: ID,
      checkedAt,
      status: 'blocked',
      directMcp: { ok: false, skipped: true },
      agentConfig: { attempted: false, status: 'skipped' },
      env: { sources: loaded.sources, envFile: loaded.envFile || 'absent', apiKey: maskSecret(loaded.resolved?.apiKey) },
      blockers: [...loaded.missing.map((m) => `missing env: ${m}`), ...loaded.errors],
    };
  }
  const config = loaded.config;
  const directMcp = await directMcpSession(config, { fetchImpl });
  const report = {
    id: ID,
    checkedAt,
    status: directMcp.ok ? 'pass' : 'fail',
    env: {
      origin: config.origin,
      qaVault: config.qaVault,
      apiKey: maskSecret(config.apiKey),
      [ENV_NAMES.envFile]: loaded.envFile || 'absent',
      sources: loaded.sources,
    },
    directMcp,
    agentConfig: { attempted: false, status: 'skipped' },
    blockers: [],
  };
  if (agentMcp && directMcp.ok) {
    report.agentConfig = agentMcpSelfTest(config, { env: { ...env }, claudeBin, cliRunner, claudeRunner });
  }
  const serialized = JSON.stringify(report);
  if (serialized.includes(config.apiKey)) {
    throw new Error('AC-E5 report would leak the API key — refusing to print');
  }
  return report;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const json = args.has('--json');
  const report = await runE5({ agentMcp: args.has('--agent-mcp') });
  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`[${report.id}] ${report.status.toUpperCase()} — directMcp=${report.directMcp.ok} agentConfig=${report.agentConfig.status}`);
    for (const b of report.blockers || []) console.log(`  BLOCKER ${b}`);
    if (report.directMcp.error) console.log(`  directMcp.error: ${report.directMcp.error}`);
    if (report.agentConfig.error) console.log(`  agentConfig.error: ${report.agentConfig.error}`);
  }
  process.exit(report.status === 'fail' ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main();
}
