// Harness unit tests: the REST + MCP client, the QA-vault safety guard and the
// environment preflight are exercised against an in-process mock server.
// This proves the harness mechanics without claiming any Ignis evidence.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { IgnisClient, McpError, parseToolResult } from './client.mjs';
import { loadRuntimeConfig, parseQaEnvText, maskSecret, BASE_PATH, ENV_NAMES } from './config.mjs';
import { runPreflight } from './preflight.mjs';
import { runE5, agentMcpSelfTest, buildMcpConfig } from './e5-mcp.mjs';
import { REPO_ROOT } from '../lib/repo.mjs';

const KEY = 'test-key-not-a-real-secret';

function startMock() {
  const state = { requests: [] };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => {
      body += c;
    });
    req.on('end', () => {
      state.requests.push({ method: req.method, url: req.url, headers: req.headers, body });
      if (req.url === `${BASE_PATH}/vaults`) {
        if (req.headers.authorization !== `Bearer ${KEY}`) {
          res.writeHead(401, { 'Content-Type': 'application/json', 'X-Request-Id': 'req-401' });
          res.end(JSON.stringify({ message: 'unauthorized', errorCode: 40101, requestId: 'req-401' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json', 'X-Request-Id': 'req-vaults' });
        res.end(JSON.stringify({ vaults: ['ignis-qa-vault'], defaultVault: 'ignis-qa-vault' }));
        return;
      }
      if (req.url === `${BASE_PATH}/vaults/ignis-qa-vault` && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'X-Request-Id': 'req-info' });
        res.end(JSON.stringify({ id: 'ignis-qa-vault', name: 'ignis-qa-vault', enabled: true }));
        return;
      }
      if (req.url === `${BASE_PATH}/mcp/` && req.method === 'POST') {
        const msg = JSON.parse(body);
        if (!msg.id) {
          res.writeHead(202);
          res.end();
          return;
        }
        if (msg.method === 'initialize') {
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Mcp-Session-Id': 'sess-1' });
          res.write(
            `event: message\ndata: ${JSON.stringify({
              jsonrpc: '2.0',
              id: msg.id,
              result: {
                protocolVersion: '2025-06-18',
                serverInfo: { name: 'mock-ignis', version: '0.0.0' },
                capabilities: { tools: {} },
              },
            })}\n\n`,
          );
          res.end();
          return;
        }
        if (msg.method === 'tools/list') {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Mcp-Session-Id': 'sess-1' });
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: msg.id,
              result: {
                tools: [
                  { name: 'vault_list' },
                  { name: 'vault_read' },
                  { name: 'folder_create' },
                  { name: 'capabilities_list' },
                  { name: 'trash_list' },
                ],
              },
            }),
          );
          return;
        }
        if (msg.method === 'tools/call') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          if (msg.params.name === 'capabilities_list') {
            res.end(
              JSON.stringify({
                jsonrpc: '2.0',
                id: msg.id,
                result: {
                  isError: false,
                  content: [{ type: 'text', text: '{}' }],
                  structuredContent: {
                    apiVersion: '1',
                    vault: 'ignis-qa-vault',
                    coreOps: Array.from({ length: 79 }, (_, i) => ({ op: `op.${i}` })),
                    policy: { readOnly: false },
                  },
                  _meta: { requestId: 'req-cap-1' },
                },
              }),
            );
            return;
          }
          if (msg.params.name === 'vault_list') {
            res.end(
              JSON.stringify({
                jsonrpc: '2.0',
                id: msg.id,
                result: {
                  isError: false,
                  content: [{ type: 'text', text: '{"files":["a.md"]}' }],
                  structuredContent: { files: ['a.md'] },
                  _meta: { requestId: 'req-tool-1' },
                },
              }),
            );
            return;
          }
          if (msg.params.name === 'denied_tool') {
            res.end(
              JSON.stringify({
                jsonrpc: '2.0',
                id: msg.id,
                result: {
                  isError: true,
                  content: [{ type: 'text', text: '{"errorCode":40301,"message":"read only"}' }],
                  _meta: { requestId: 'req-tool-2' },
                },
              }),
            );
            return;
          }
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: msg.id,
              error: { code: -32601, message: 'Method not found' },
            }),
          );
          return;
        }
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32600, message: 'bad' } }));
        return;
      }
      if (req.url === `${BASE_PATH}/mcp/` && req.method === 'DELETE') {
        res.writeHead(204);
        res.end();
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'not found', errorCode: 40400 }));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, origin: `http://127.0.0.1:${port}`, state });
    });
  });
}

describe('runtime config safety guard', () => {
  it('reports missing environment variables without echoing values', () => {
    const res = loadRuntimeConfig({});
    assert.equal(res.ok, false);
    assert.deepEqual(res.missing.sort(), ['IGNIS_API_KEY', 'IGNIS_ORIGIN', 'IGNIS_QA_VAULT']);
  });

  it('refuses a vault that does not carry the QA prefix unless explicitly confirmed', () => {
    const env = {
      IGNIS_ORIGIN: 'https://ignis.example.test',
      IGNIS_API_KEY: KEY,
      IGNIS_QA_VAULT: 'PersonalVault',
    };
    const refused = loadRuntimeConfig(env);
    assert.equal(refused.ok, false);
    assert.ok(refused.errors.some((e) => e.includes('dedicated QA vault')));
    const confirmed = loadRuntimeConfig({ ...env, IGNIS_QA_ALLOW_VAULT_OVERRIDE: 'confirmed' });
    assert.equal(confirmed.ok, true);
  });

  it('refuses to target the production vault', () => {
    const res = loadRuntimeConfig({
      IGNIS_ORIGIN: 'https://ignis.example.test',
      IGNIS_API_KEY: KEY,
      IGNIS_QA_VAULT: 'ignis-qa-vault',
      IGNIS_VAULT: 'ignis-qa-vault',
    });
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes('production vault')));
  });

  it('masks the API key', () => {
    assert.equal(maskSecret(''), 'absent');
    assert.ok(!maskSecret(KEY).includes(KEY));
    assert.equal(maskSecret(KEY), `**** (len=${KEY.length})`);
  });
});

describe('IgnisClient against a local mock server', () => {
  let mock;
  let client;

  before(async () => {
    mock = await startMock();
    client = new IgnisClient({ origin: mock.origin, apiKey: KEY, vault: 'ignis-qa-vault' });
  });

  after(async () => {
    await client.close();
    await new Promise((resolve) => mock.server.close(resolve));
  });

  it('sends Bearer auth + X-Ignis-Vault and returns status, json and requestId', async () => {
    const res = await client.rest('GET', '/vaults');
    assert.equal(res.status, 200);
    assert.deepEqual(res.json, { vaults: ['ignis-qa-vault'], defaultVault: 'ignis-qa-vault' });
    assert.equal(res.requestId, 'req-vaults');
    const sent = mock.state.requests.at(-1);
    assert.equal(sent.headers.authorization, `Bearer ${KEY}`);
    assert.equal(sent.headers['x-ignis-vault'], 'ignis-qa-vault');
  });

  it('returns 401 errors as data, not exceptions', async () => {
    const bad = new IgnisClient({ origin: mock.origin, apiKey: 'wrong-key' });
    const res = await bad.rest('GET', '/vaults');
    assert.equal(res.status, 401);
    assert.equal(res.json.errorCode, 40101);
    assert.equal(res.requestId, 'req-401');
  });

  it('performs the MCP initialize handshake over SSE and reuses the session id', async () => {
    const tools = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name), ['vault_list', 'vault_read', 'folder_create', 'capabilities_list', 'trash_list']);
    assert.equal(client.sessionId, 'sess-1');
    assert.equal(client.protocolVersion, '2025-06-18');
    const listReq = mock.state.requests.find((r) => r.body.includes('"tools/list"'));
    assert.equal(listReq.headers['mcp-session-id'], 'sess-1');
    assert.equal(listReq.headers['mcp-protocol-version'], '2025-06-18');
    assert.equal(listReq.headers.authorization, `Bearer ${KEY}`);
  });

  it('normalizes successful and error tool results', async () => {
    const ok = parseToolResult(await client.callTool('vault_list', { path: '' }));
    assert.equal(ok.isError, false);
    assert.deepEqual(ok.body, { files: ['a.md'] });
    assert.equal(ok.requestId, 'req-tool-1');

    const denied = parseToolResult(await client.callTool('denied_tool', {}));
    assert.equal(denied.isError, true);
    assert.equal(denied.body.errorCode, 40301);
    assert.equal(denied.requestId, 'req-tool-2');
  });

  it('throws McpError on JSON-RPC protocol errors', async () => {
    await assert.rejects(() => client.callTool('unknown', {}), (err) => {
      assert.ok(err instanceof McpError);
      assert.equal(err.code, -32601);
      return true;
    });
  });
});

describe('environment preflight', () => {
  const fakeEnv = {
    IGNIS_ORIGIN: 'https://ignis.example.test',
    IGNIS_API_KEY: KEY,
    IGNIS_QA_VAULT: 'ignis-qa-vault',
  };

  const okFetch = async (url, init = {}) => {
    if (/^https?:\/\/[^/]+\/$/.test(url)) {
      return new Response(JSON.stringify({ status: 'OK', service: 'ignis', authRequired: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes(`${BASE_PATH}/vaults`)) {
      return new Response(JSON.stringify({ vaults: ['ignis-qa-vault'], defaultVault: 'ignis-qa-vault' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.endsWith(`${BASE_PATH}/mcp/`)) {
      const msg = JSON.parse(init.body || '{}');
      if (!msg.id) return new Response('', { status: 202 });
      if (msg.method === 'initialize') {
        return new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: { protocolVersion: '2025-06-18', serverInfo: { name: 'mock' }, capabilities: { tools: {} } },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': 'sess-ok' } },
        );
      }
      if (msg.method === 'tools/list') {
        return new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: { tools: [{ name: 'vault_list' }, { name: 'folder_create' }, { name: 'capabilities_list' }] },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
    }
    return new Response('{}', { status: 404 });
  };

  it('reports ready without leaking the API key when probes succeed', async () => {
    const report = await runPreflight({ env: fakeEnv, fetchImpl: okFetch, probeMultica: false });
    assert.equal(report.ready, true);
    assert.equal(report.status, 'pass');
    assert.equal(report.ignis.root.reachable, true);
    assert.equal(report.ignis.vaults.qaVaultPresent, true);
    assert.equal(report.ignis.mcp.ok, true);
    assert.equal(report.ignis.mcp.toolCount, 3);
    assert.equal(report.ignis.mcp.sessionIdReturned, true);
    assert.ok(!JSON.stringify(report).includes(KEY), 'preflight output must not contain the API key');
  });

  it('blocks when the MCP endpoint fails after Ignis itself is reachable', async () => {
    const report = await runPreflight({
      env: fakeEnv,
      fetchImpl: async (url, init = {}) => {
        if (url.endsWith(`${BASE_PATH}/mcp/`)) return new Response('nope', { status: 404 });
        return okFetch(url, init);
      },
      probeMultica: false,
    });
    assert.equal(report.ready, false);
    assert.equal(report.ignis.mcp.ok, false);
    assert.ok(report.blockers.some((b) => b.includes('MCP endpoint failed')));
  });

  it('blocks when Ignis is unreachable', async () => {
    const report = await runPreflight({
      env: fakeEnv,
      fetchImpl: async () => {
        throw new Error('ECONNREFUSED');
      },
      probeMultica: false,
    });
    assert.equal(report.ready, false);
    assert.ok(report.blockers.some((b) => b.includes('unreachable')));
  });

  it('blocks when the QA vault is missing from the enabled vaults', async () => {
    const report = await runPreflight({
      env: fakeEnv,
      fetchImpl: async (url) => {
        if (url.endsWith('/')) {
          return new Response(JSON.stringify({ status: 'OK', service: 'ignis' }), { status: 200 });
        }
        return new Response(JSON.stringify({ vaults: ['Personal'], defaultVault: 'Personal' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
      probeMultica: false,
    });
    assert.equal(report.ready, false);
    assert.ok(report.blockers.some((b) => b.includes('not in enabled vaults')));
  });

  it('blocks when the environment is empty', async () => {
    const report = await runPreflight({ env: {}, fetchImpl: okFetch, probeMultica: false });
    assert.equal(report.ready, false);
    assert.ok(report.blockers.some((b) => b.includes('missing env')));
  });
});

describe('local QA env file (IGNIS_QA_ENV_FILE)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ignis-qa-env-test-'));
  const jsonFile = path.join(tmpDir, 'qa-env.json');
  const dotenvFile = path.join(tmpDir, 'qa-env.env');
  fs.writeFileSync(
    jsonFile,
    JSON.stringify({ IGNIS_ORIGIN: 'http://localhost:8099/', IGNIS_API_KEY: KEY, IGNIS_QA_VAULT: 'ignis-qa-vault' }),
  );
  fs.writeFileSync(
    dotenvFile,
    [
      '# QA env',
      'IGNIS_ORIGIN=' + 'http://127.0.0.1:8099',
      'export IGNIS_API_KEY="' + KEY + '"',
      "IGNIS_QA_VAULT='ignis-qa-vault'",
      'UNRELATED=ignored',
    ].join('\n'),
  );

  it('parses JSON and dotenv QA env files', () => {
    assert.deepEqual(parseQaEnvText(fs.readFileSync(jsonFile, 'utf8')), {
      IGNIS_ORIGIN: 'http://localhost:8099/',
      IGNIS_API_KEY: KEY,
      IGNIS_QA_VAULT: 'ignis-qa-vault',
    });
    assert.deepEqual(parseQaEnvText(fs.readFileSync(dotenvFile, 'utf8')), {
      IGNIS_ORIGIN: 'http://127.0.0.1:8099',
      IGNIS_API_KEY: KEY,
      IGNIS_QA_VAULT: 'ignis-qa-vault',
    });
    assert.throws(() => parseQaEnvText('{oops', 'x'), /not valid JSON/);
  });

  it('loads all three values from the QA env file and records sources', () => {
    const loaded = loadRuntimeConfig({ [ENV_NAMES.envFile]: jsonFile });
    assert.equal(loaded.ok, true);
    assert.equal(loaded.config.origin, 'http://localhost:8099');
    assert.equal(loaded.config.qaVault, 'ignis-qa-vault');
    assert.deepEqual(loaded.sources, { origin: 'env-file', apiKey: 'env-file', qaVault: 'env-file' });
    const loaded2 = loadRuntimeConfig({ [ENV_NAMES.envFile]: dotenvFile });
    assert.equal(loaded2.ok, true);
    assert.equal(loaded2.config.origin, 'http://127.0.0.1:8099');
  });

  it('lets explicit process env override the file', () => {
    const loaded = loadRuntimeConfig({
      [ENV_NAMES.envFile]: jsonFile,
      IGNIS_QA_VAULT: 'ignis-qa-vault-2',
    });
    assert.equal(loaded.ok, true);
    assert.equal(loaded.config.qaVault, 'ignis-qa-vault-2');
    assert.equal(loaded.sources.qaVault, 'process-env');
    assert.equal(loaded.sources.origin, 'env-file');
  });

  it('refuses a QA env file inside the repository and a missing file', () => {
    const inside = loadRuntimeConfig({ [ENV_NAMES.envFile]: 'tests/acceptance/README.md' }, { repoRoot: REPO_ROOT, cwd: REPO_ROOT });
    assert.equal(inside.ok, false);
    assert.ok(inside.errors.some((e) => e.includes('must live outside the repository')));
    const missing = loadRuntimeConfig({ [ENV_NAMES.envFile]: path.join(tmpDir, 'nope.env') });
    assert.equal(missing.ok, false);
    assert.ok(missing.errors.some((e) => e.includes('not found')));
  });

  it('never echoes the API key in errors', () => {
    const badFile = path.join(tmpDir, 'bad-vault.json');
    fs.writeFileSync(badFile, JSON.stringify({ IGNIS_ORIGIN: 'http://localhost:1', IGNIS_API_KEY: KEY, IGNIS_QA_VAULT: 'Personal' }));
    const loaded = loadRuntimeConfig({ [ENV_NAMES.envFile]: badFile });
    assert.equal(loaded.ok, false);
    assert.equal(loaded.config, null);
    assert.ok(!JSON.stringify(loaded.errors).includes(KEY));
    assert.ok(!JSON.stringify(loaded.missing).includes(KEY));
  });
});

describe('AC-E5 direct MCP session (runE5)', () => {
  let mock;
  before(async () => {
    mock = await startMock();
  });
  after(async () => {
    await new Promise((resolve) => mock.server.close(resolve));
  });

  it('blocks with a reason when no QA env is configured', async () => {
    const report = await runE5({ env: {} });
    assert.equal(report.status, 'blocked');
    assert.ok(report.blockers.some((b) => b.includes('IGNIS_ORIGIN')));
    assert.equal(report.directMcp.ok, false);
  });

  it('initializes, lists tools, and calls tools over the real MCP endpoint shape', async () => {
    const env = { IGNIS_ORIGIN: mock.origin, IGNIS_API_KEY: KEY, IGNIS_QA_VAULT: 'ignis-qa-vault' };
    const report = await runE5({ env });
    assert.equal(report.status, 'pass', JSON.stringify(report, null, 2));
    assert.equal(report.directMcp.ok, true);
    assert.equal(report.directMcp.protocolVersion, '2025-06-18');
    assert.equal(report.directMcp.sessionIdReturned, true);
    assert.equal(report.directMcp.toolCount, 5);
    assert.deepEqual(report.directMcp.bannedToolsPresent, []);
    assert.deepEqual(
      report.directMcp.toolsCall.map((c) => [c.name, c.ok, c.requestId]),
      [
        ['capabilities_list', true, 'req-cap-1'],
        ['vault_list', true, 'req-tool-1'],
      ],
    );
  });

  it('never leaks the API key into the report', async () => {
    const env = { IGNIS_ORIGIN: mock.origin, IGNIS_API_KEY: KEY, IGNIS_QA_VAULT: 'ignis-qa-vault' };
    const report = await runE5({ env });
    assert.ok(!JSON.stringify(report).includes(KEY));
    assert.equal(report.env.apiKey, maskSecret(KEY));
  });
});

describe('AC-E5 agent self-attach (agentMcpSelfTest)', () => {
  const config = { origin: 'http://127.0.0.1:9', apiKey: KEY, qaVault: 'ignis-qa-vault' };
  const env = { MULTICA_AGENT_ID: 'agent-self', MULTICA_CLI_PATH: 'multica' };

  it('builds the literal-key MCP entry shape', () => {
    const cfg = buildMcpConfig(config);
    assert.deepEqual(cfg.mcpServers.ignis, {
      type: 'http',
      url: 'http://127.0.0.1:9/api/ext/local-rest-api/mcp/',
      headers: { Authorization: `Bearer ${KEY}`, 'X-Ignis-Vault': 'ignis-qa-vault' },
    });
  });

  it('records platform permission denial (403) without throwing or leaking the key', () => {
    const calls = [];
    const out = agentMcpSelfTest(config, {
      env,
      cliRunner: (args) => {
        calls.push(args.slice(0, 3).join(' '));
        return { exitCode: 1, stdout: '', stderr: `Error: 403 forbidden for ${KEY}` };
      },
    });
    assert.equal(out.status, 'blocked-platform');
    assert.equal(out.attached, false);
    assert.equal(out.cleared, false);
    assert.match(out.error, /403/);
    assert.ok(!JSON.stringify(out).includes(KEY));
    assert.equal(calls.length, 1);
  });

  it('attaches, verifies a real runtime call, and always clears the config', () => {
    let storedConfig = null;
    let attachFileContent = null;
    let attachFilePath = null;
    const calls = [];
    const cliRunner = (args) => {
      calls.push(args.join(' '));
      if (args[1] === 'update' && args.includes('--mcp-config-file')) {
        attachFilePath = args[args.indexOf('--mcp-config-file') + 1];
        attachFileContent = fs.readFileSync(attachFilePath, 'utf8');
        storedConfig = { redacted: true };
        return { exitCode: 0, stdout: '{"ok":true}', stderr: '' };
      }
      if (args[1] === 'update' && args.includes('--mcp-config')) {
        assert.equal(args[args.indexOf('--mcp-config') + 1], 'null');
        storedConfig = null;
        return { exitCode: 0, stdout: '{"ok":true}', stderr: '' };
      }
      if (args[1] === 'get') {
        return {
          exitCode: 0,
          stdout: JSON.stringify(storedConfig ? { mcp_config_redacted: true, mcp_config: '****' } : { mcp_config: null }),
          stderr: '',
        };
      }
      return { exitCode: 1, stdout: '', stderr: 'unexpected' };
    };
    const claudeRunner = (args) => {
      assert.ok(args.includes('--strict-mcp-config'));
      assert.equal(args[args.indexOf('--mcp-config') + 1], attachFilePath);
      return { exitCode: 0, stdout: 'called mcp__ignis__vault_list -> {"files": []}', stderr: '' };
    };
    const out = agentMcpSelfTest(config, { env, cliRunner, claudeRunner });
    assert.equal(out.status, 'pass', JSON.stringify(out, null, 2));
    assert.equal(out.attached, true);
    assert.equal(out.storedConfigVisible, true);
    assert.equal(out.realAgentRun.ok, true);
    assert.equal(out.cleared, true);
    assert.equal(out.verifiedCleared, true);
    assert.ok(attachFileContent.includes(KEY), 'attach file carries the literal QA key for Multica storage');
    assert.ok(!attachFileContent.includes('${IGNIS_API_KEY}'), 'no template placeholder in the attach file');
    assert.equal(fs.existsSync(attachFilePath), false, 'temp MCP config removed after the test');
    assert.equal(calls.filter((c) => c.includes('--mcp-config null')).length, 1);
  });

  it('marks the run partial when the real agent runtime call fails, and still clears', () => {
    let cleared = false;
    const cliRunner = (args) => {
      if (args[1] === 'update' && args.includes('--mcp-config-file')) return { exitCode: 0, stdout: '{}', stderr: '' };
      if (args[1] === 'update' && args.includes('--mcp-config')) {
        cleared = true;
        return { exitCode: 0, stdout: '{}', stderr: '' };
      }
      if (args[1] === 'get') return { exitCode: 0, stdout: '{"mcp_config":null}', stderr: '' };
      return { exitCode: 1, stdout: '', stderr: 'unexpected' };
    };
    const out = agentMcpSelfTest(config, {
      env,
      cliRunner,
      claudeRunner: () => ({ exitCode: 1, stdout: '', stderr: 'tool not permitted' }),
    });
    assert.equal(out.status, 'partial');
    assert.equal(out.realAgentRun.ok, false);
    assert.equal(cleared, true);
    assert.equal(out.cleared, true);
  });
});
