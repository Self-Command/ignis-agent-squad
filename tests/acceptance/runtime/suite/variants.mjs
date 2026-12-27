// Offline configuration-variant pass (no browser tab needed):
//  - O1-D: main instance default allowVaultDelete=false → 40303; policy
//    variant allowVaultDelete=true → confirm gates (40092/40093) + delete + audit.
//  - Extras: X-CONFIRM-2 (vault.delete confirm gate, REST + MCP), X-RO-1 /
//    X-RO-3 (read-only variant), X-PATH-4 (policy variant pathPolicy).
//
// Variant instances are only touched when their local QA env file paths are
// provided through IGNIS_QA_VARIANT_RO_ENV_FILE / IGNIS_QA_VARIANT_POLICY_ENV_FILE;
// otherwise the dependent checks stay BLOCKED with the reason.
import assert from 'node:assert/strict';
import { loadRuntimeConfig } from '../config.mjs';
import { createCtx } from './harness.mjs';

export const cells = ['O1-D'];

function openVariant(env, envVar) {
  const file = (env[envVar] || '').trim();
  if (!file) return { reason: `未设置 ${envVar}` };
  const loaded = loadRuntimeConfig({ IGNIS_QA_ENV_FILE: file });
  if (!loaded.ok) return { reason: `${envVar} 无效：${[...loaded.missing, ...loaded.errors].join('; ')}` };
  return { ctx: createCtx({ config: loaded.config }), config: loaded.config };
}

export async function run(ctx, state = {}) {
  const extras = (state.extras = state.extras || []);
  const env = state.env || process.env;

  const extraCell = async (id, fn) => {
    const entry = { id, result: 'FAIL', evidence: '' };
    try {
      const out = await fn();
      entry.result = out?.result || 'PASS';
      entry.evidence = out?.evidence || '';
    } catch (err) {
      entry.result = 'FAIL';
      entry.evidence = `FAIL: ${String(err.message || err).split('\n')[0]}`;
    }
    extras.push(entry);
    return entry;
  };

  // ---------- O1-D ----------
  await ctx.cell('O1-D', async () => {
    const vault = ctx.config.qaVault;
    const del = await ctx.rest('DELETE', `/vaults/${vault}`);
    ctx.assertError(del, 403, 40303, 'vault.delete default (no confirm)');
    const delConfirm = await ctx.rest('DELETE', `/vaults/${vault}?confirm=${encodeURIComponent(vault)}`);
    ctx.assertError(delConfirm, 403, 40303, 'vault.delete default with correct confirm');
    const exists = await ctx.rest('GET', `/vaults/${vault}`);
    ctx.assertOk(exists, 'vault still exists after default rejection');

    const pv = openVariant(env, 'IGNIS_QA_VARIANT_POLICY_ENV_FILE');
    if (!pv.ctx) {
      return {
        result: 'BLOCKED',
        evidence: `默认 allowVaultDelete=false：DELETE /vaults/${vault}（无/带正确 confirm）→ 403/40303（req=${del.requestId}/${delConfirm.requestId}）且 vault 仍在；allowVaultDelete=true 成功路径未执行（${pv.reason}）`,
      };
    }
    const pctx = pv.ctx;
    try {
      const cap = await pctx.rest('GET', '/capabilities');
      pctx.assertOk(cap, 'policy capabilities');
      assert.equal(cap.json.policy.allowVaultDelete, true, `policy.allowVaultDelete=${cap.json.policy.allowVaultDelete}`);
      const tmp = `ignis-qa-tmp-del-${Date.now().toString(36).slice(-4)}`;
      const created = await pctx.rest('POST', '/vaults', { body: { name: tmp } });
      pctx.assertStatus(created, 201, 'policy POST /vaults');
      assert.equal(created.json.id, tmp);
      const noConfirm = await pctx.rest('DELETE', `/vaults/${tmp}`);
      pctx.assertError(noConfirm, 400, 40092, 'policy vault.delete missing confirm');
      const wrongConfirm = await pctx.rest('DELETE', `/vaults/${tmp}?confirm=wrong`);
      pctx.assertError(wrongConfirm, 400, 40093, 'policy vault.delete wrong confirm');
      const mcpWrong = await pctx.mcp('vault_remove', { vault: tmp, confirm: 'wrong' });
      assert.equal(mcpWrong.isError, true, 'MCP vault_remove wrong confirm');
      assert.equal(mcpWrong.body.errorCode, 40093, `MCP vault_remove errorCode=${mcpWrong.body && mcpWrong.body.errorCode}`);
      const still = await pctx.rest('GET', `/vaults/${tmp}`);
      pctx.assertOk(still, 'vault still exists after rejected deletes');
      const deleted = await pctx.rest('DELETE', `/vaults/${tmp}?confirm=${encodeURIComponent(tmp)}`);
      pctx.assertOk(deleted, 'policy vault.delete confirmed');
      assert.equal(deleted.json.ok, true);
      const gone = await pctx.rest('GET', `/vaults/${tmp}`);
      pctx.assertError(gone, 404, 40401, 'deleted vault info 404');
      const list = await pctx.rest('GET', '/vaults');
      assert.ok(!list.json.vaults.includes(tmp), `GET /vaults after delete: [${list.json.vaults.join(', ')}]`);
      const audit = await pctx.rest('GET', `/audit?op=vault.delete&vault=${encodeURIComponent(tmp)}&limit=20`);
      pctx.assertOk(audit, 'audit.read');
      const items = audit.json.items || [];
      const okRow = items.find((i) => i.phase === 'result' && i.outcome === 'ok' && i.op === 'vault.delete' && i.confirmUsed === true);
      assert.ok(okRow, `audit vault.delete ok row missing: ${JSON.stringify(items.slice(0, 3)).slice(0, 300)}`);
      extras.push({
        id: 'X-CONFIRM-2',
        result: 'PASS',
        evidence: `主实例默认 allowVaultDelete=false：DELETE /vaults/${vault}（无/带正确 confirm）→ 403/40303 且仍在（req=${del.requestId}/${delConfirm.requestId}）；policy 变体：缺 confirm → 400/40092、错 confirm REST → 400/40093 与 MCP vault_remove → isError 40093、正确 confirm → 200 ok 且 GET /vaults 移除、vault info 404/40401、audit result ok confirmUsed=true（req=${audit.requestId}）`,
      });
      return {
        evidence: `默认 allowVaultDelete=false：DELETE /vaults/${vault}（无/带正确 confirm）→ 403/40303（req=${del.requestId}/${delConfirm.requestId}）且 vault 仍在；policy 变体 allowVaultDelete=true：临时 vault ${tmp} 缺 confirm → 400/40092、错 → 400/40093（REST + MCP）且仍在、正确 → 200 ok（req=${deleted.requestId}）、GET /vaults 移除、info 404/40401、audit result ok confirmUsed=true（req=${audit.requestId}）`,
      };
    } finally {
      await pctx.close();
    }
  });

  // ---------- X-RO-1 ----------
  await extraCell('X-RO-1', async () => {
    const rv = openVariant(env, 'IGNIS_QA_VARIANT_RO_ENV_FILE');
    if (!rv.ctx) return { result: 'BLOCKED', evidence: `只读变体未配置（${rv.reason}）` };
    const rctx = rv.ctx;
    try {
      const cap = await rctx.rest('GET', '/capabilities');
      rctx.assertOk(cap, 'ro capabilities');
      assert.equal(cap.json.policy.readOnly, true);
      const put = await rctx.rest('PUT', '/vault/ro-probe.md', { body: 'nope\n', headers: { 'Content-Type': 'text/markdown' } });
      rctx.assertError(put, 403, 40301, 'ro PUT /vault');
      const folder = await rctx.rest('POST', '/folders', { body: { path: 'QA-Acceptance/ro-probe' } });
      rctx.assertError(folder, 403, 40301, 'ro POST /folders');
      const del = await rctx.rest('DELETE', `/vaults/${rctx.config.qaVault}`);
      rctx.assertError(del, 403, 40301, 'ro DELETE /vaults');
      const mcpWrite = await rctx.mcp('vault_write', { path: 'ro-probe.md', content: 'nope' });
      assert.equal(mcpWrite.isError, true, 'ro MCP vault_write');
      assert.equal(mcpWrite.body.errorCode, 40301);
      const probe = await rctx.rest('GET', '/vault/ro-probe.md');
      rctx.assertError(probe, 404, 40400, 'ro-probe.md absent on disk');
      return {
        evidence: `readOnly=true：PUT /vault/ro-probe.md → 403/40301（req=${put.requestId}）、POST /folders → 403/40301（req=${folder.requestId}）、DELETE /vaults/${rctx.config.qaVault} → 403/40301（req=${del.requestId}）、MCP vault_write → isError 40301；磁盘无 ro-probe.md（GET → 404/40400）`,
      };
    } finally {
      await rctx.close();
    }
  });

  // ---------- X-RO-3 ----------
  await extraCell('X-RO-3', async () => {
    const rv = openVariant(env, 'IGNIS_QA_VARIANT_RO_ENV_FILE');
    if (!rv.ctx) return { result: 'BLOCKED', evidence: `只读变体未配置（${rv.reason}）` };
    const rctx = rv.ctx;
    try {
      const vaults = await rctx.rest('GET', '/vaults');
      rctx.assertOk(vaults, 'ro GET /vaults');
      assert.ok(vaults.json.vaults.includes(rctx.config.qaVault));
      const read = await rctx.rest('GET', '/vault/README.md');
      rctx.assertOk(read, 'ro GET /vault/README.md');
      const cap = await rctx.rest('GET', '/capabilities');
      rctx.assertOk(cap, 'ro GET /capabilities');
      assert.equal(cap.json.policy.readOnly, true);
      const trash = await rctx.rest('GET', '/trash');
      rctx.assertOk(trash, 'ro GET /trash');
      const audit = await rctx.rest('GET', '/audit?limit=5');
      rctx.assertOk(audit, 'ro GET /audit');
      const search = await rctx.rest('POST', '/search', { body: { '==': [1, 1] } });
      rctx.assertOk(search, 'ro POST /search');
      const mcpList = await rctx.mcp('vault_list', {});
      assert.equal(mcpList.isError, false);
      return {
        evidence: `readOnly=true 下读路径正常：GET /vaults 200（req=${vaults.requestId}）、GET /vault/README.md 200（req=${read.requestId}）、GET /capabilities 200、GET /trash 200、GET /audit 200（req=${audit.requestId}）、POST /search 200（req=${search.requestId}）、MCP vault_list ok`,
      };
    } finally {
      await rctx.close();
    }
  });

  // ---------- X-PATH-4 ----------
  await extraCell('X-PATH-4', async () => {
    const pv = openVariant(env, 'IGNIS_QA_VARIANT_POLICY_ENV_FILE');
    if (!pv.ctx) return { result: 'BLOCKED', evidence: `policy 变体未配置（${pv.reason}）` };
    const pctx = pv.ctx;
    try {
      const cap = await pctx.rest('GET', '/capabilities');
      pctx.assertOk(cap, 'policy capabilities');
      const allowed = await pctx.rest('PUT', '/vault/QA-Acceptance/allowed.md', { body: 'allowed\n', headers: { 'Content-Type': 'text/markdown' } });
      pctx.assertStatus(allowed, 204, 'policy PUT allowed path');
      const outside = await pctx.rest('PUT', '/vault/Other/not-allowed.md', { body: 'no\n', headers: { 'Content-Type': 'text/markdown' } });
      pctx.assertError(outside, 403, 40302, 'policy PUT outside allowlist');
      assert.equal(outside.json.details && outside.json.details.reason, 'not_in_allowlist');
      const denyDir = await pctx.rest('PUT', '/vault/QA-Acceptance/Deny/blocked.md', { body: 'no\n', headers: { 'Content-Type': 'text/markdown' } });
      pctx.assertError(denyDir, 403, 40302, 'policy PUT deny dir');
      assert.equal(denyDir.json.details && denyDir.json.details.reason, 'deny_list');
      const denyFile = await pctx.rest('PUT', '/vault/QA-Acceptance/Deny.md', { body: 'no\n', headers: { 'Content-Type': 'text/markdown' } });
      pctx.assertError(denyFile, 403, 40302, 'policy PUT deny file');
      assert.equal(denyFile.json.details && denyFile.json.details.reason, 'deny_list');
      const mvOut = await pctx.rest('MOVE', '/vault/QA-Acceptance/allowed.md', { headers: { Destination: 'Other/moved.md' } });
      pctx.assertError(mvOut, 403, 40302, 'policy MOVE dest not_in_allowlist');
      assert.equal(mvOut.json.details && mvOut.json.details.reason, 'not_in_allowlist');
      const mvDeny = await pctx.rest('MOVE', '/vault/QA-Acceptance/allowed.md', { headers: { Destination: 'QA-Acceptance/Deny/moved.md' } });
      pctx.assertError(mvDeny, 403, 40302, 'policy MOVE dest deny_list');
      assert.equal(mvDeny.json.details && mvDeny.json.details.reason, 'deny_list');
      const copyOut = await pctx.rest('POST', '/folders/copy', { body: { path: 'QA-Acceptance', destination: 'Other/copied' } });
      pctx.assertError(copyOut, 403, 40302, 'policy folder.copy dest not_in_allowlist');
      assert.equal(copyOut.json.details && copyOut.json.details.reason, 'not_in_allowlist');
      const cleanup = await pctx.rest('DELETE', '/vault/QA-Acceptance/allowed.md');
      pctx.assertStatus(cleanup, 204, 'policy cleanup allowed.md');
      return {
        evidence: `pathPolicy allow=[QA-Acceptance/**] deny=[QA-Acceptance/Deny/**,QA-Acceptance/Deny.md]：PUT QA-Acceptance/allowed.md → 204（req=${allowed.requestId}）；PUT Other/not-allowed.md → 403/40302 not_in_allowlist；PUT QA-Acceptance/Deny/blocked.md 与 Deny.md → 403/40302 deny_list；MOVE 目的 Other/moved.md → not_in_allowlist、目的 QA-Acceptance/Deny/moved.md → deny_list；folder.copy 目的 Other/copied → not_in_allowlist`,
      };
    } finally {
      await pctx.close();
    }
  });
}
