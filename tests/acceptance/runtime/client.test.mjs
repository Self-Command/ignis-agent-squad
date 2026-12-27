// Harness unit tests: the REST + MCP client, the QA-vault safety guard and the
// environment preflight are exercised against an in-process mock server.
// This proves the harness mechanics without claiming any Ignis evidence.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { IgnisClient, McpError, parseToolResult } from './client.mjs';
import { loadRuntimeConfig, maskSecret, BASE_PATH } from './config.mjs';
import { runPreflight } from './preflight.mjs';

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
              result: { tools: [{ name: 'vault_list' }, { name: 'folder_create' }] },
            }),
          );
          return;
        }
        if (msg.method === 'tools/call') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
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
    assert.deepEqual(tools.map((t) => t.name), ['vault_list', 'folder_create']);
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

  const okFetch = async (url) => {
    if (url.endsWith('/')) {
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
    return new Response('{}', { status: 404 });
  };

  it('reports ready without leaking the API key when probes succeed', async () => {
    const report = await runPreflight({ env: fakeEnv, fetchImpl: okFetch, probeMultica: false });
    assert.equal(report.ready, true);
    assert.equal(report.status, 'pass');
    assert.equal(report.ignis.root.reachable, true);
    assert.equal(report.ignis.vaults.qaVaultPresent, true);
    assert.ok(!JSON.stringify(report).includes(KEY), 'preflight output must not contain the API key');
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
