// Independent QA probe for AC-O14X / AC-E8 (negative surface) and O13-E
// (capability self-description) that runs the plugin's real route table
// in-process through the fork's test harness — no Ignis instance required.
// Skips with an explicit reason when the fork (or its harness) is absent.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { REPO_ROOT, FORK_DIR, exists } from '../lib/repo.mjs';

const require = createRequire(import.meta.url);
const HARNESS = `${FORK_DIR}/tests-v1/helpers/harness.js`;
const hasHarness = exists(HARNESS);
const skip = hasHarness ? false : 'plugin fork test harness absent (DEV-152 / PR #10 pending)';

function loadHarness() {
  return require(path.join(REPO_ROOT, ...HARNESS.split('/')));
}

describe('AC-O14X / AC-E8 negative surface probe (in-process plugin router)', { skip }, () => {
  it('returns 404/40400 for /api/exec, /api/proxy, /exec, /proxy and {BASE} variants', async () => {
    const { makePlugin, makeTmp, withServer } = loadHarness();
    const dir = makeTmp('ignis-qa-probe-');
    const plugin = makePlugin({ vaults: { vault: dir } });
    const attempts = [
      ['GET', '/api/exec'],
      ['POST', '/api/exec'],
      ['POST', '/api/proxy'],
      ['POST', '/exec'],
      ['POST', '/proxy'],
      ['POST', '/api/ext/local-rest-api/exec'],
      ['POST', '/api/ext/local-rest-api/proxy'],
      ['POST', '/api/ext/local-rest-api/api/exec'],
      ['POST', '/api/ext/local-rest-api/api/proxy'],
    ];
    try {
      await withServer(plugin, async (req) => {
        for (const [method, url] of attempts) {
          const res = await req({ method, url, headers: { 'Content-Type': 'application/json', body: {} } });
          assert.equal(res.status, 404, `${method} ${url} must be 404, got ${res.status}`);
          assert.equal(res.body && res.body.errorCode, 40400, `${method} ${url} errorCode`);
        }
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.rmSync(plugin.ctx.dataDir, { recursive: true, force: true });
    }
  });

  it('capabilities self-describes 79 core ops and none of them is eval/exec/proxy', async () => {
    const { makePlugin, makeTmp, withServer } = loadHarness();
    const dir = makeTmp('ignis-qa-probe-');
    const plugin = makePlugin({ vaults: { vault: dir } });
    try {
      await withServer(plugin, async (req) => {
        const cap = await req({ url: '/capabilities' });
        assert.equal(cap.status, 200);
        assert.equal(cap.body.coreOps.length, 79);
        for (const op of cap.body.coreOps) {
          const surface = `${op.op} ${op.mcp || ''} ${op.rest ? `${op.rest.method} ${op.rest.path}` : ''}`;
          assert.equal(/eval|\bexec\b|\bproxy\b/i.test(surface), false, `forbidden capability surface: ${surface}`);
        }
        const audit = cap.body.coreOps.find((op) => op.op === 'audit.read');
        assert.ok(audit, 'audit.read present in capabilities');
        assert.deepEqual(audit.cells, []);
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.rmSync(plugin.ctx.dataDir, { recursive: true, force: true });
    }
  });

  it('MCP tools/list has 79 core tools and no eval/exec/proxy/script tool', async () => {
    const { makePlugin, makeTmp, makeReq, makeRes, withServer } = loadHarness();
    const dir = makeTmp('ignis-qa-probe-');
    const plugin = makePlugin({ vaults: { vault: dir } });
    try {
      await withServer(plugin, async () => {});
      const req = makeReq({
        method: 'POST',
        url: '/mcp/',
        headers: { 'Content-Type': 'application/json' },
        body: {},
      });
      const out = await plugin.mcp.rpc(
        { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
        req,
        makeRes(),
      );
      const names = out.result.tools.map((t) => t.name);
      assert.equal(names.length, 79);
      assert.equal(new Set(names).size, 79);
      for (const banned of ['exec', 'eval', 'proxy', 'api_exec', 'run_script', 'runScript']) {
        assert.equal(names.includes(banned), false, `banned tool ${banned}`);
      }
      for (const name of names) {
        // upstream 18 includes the legitimate command_execute (Obsidian command runner)
        if (name === 'command_execute') continue;
        assert.equal(/exec|eval|proxy|script/i.test(name), false, name);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.rmSync(plugin.ctx.dataDir, { recursive: true, force: true });
    }
  });
});
