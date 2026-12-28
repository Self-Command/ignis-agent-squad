// Shared implementations for cells that only fully verify while the Ignis
// companion bridge (browser tab) is online: O9-Q/O9-E (Bases runtime),
// O10-R/Q/E (Dataview adapter), O13-R/Q/X (extension registry/routes),
// O12-X (command allowlist + awaitingUserInteraction).
//
// The offline suites call these too: with the bridge closed they return
// BLOCKED on 50301/50303/50304; bridge-online.mjs calls them explicitly during
// the online pass. Tests never hard-code a blocked result.
import assert from 'node:assert/strict';
import { loadRuntimeConfig } from '../config.mjs';
import { createCtx, WORKSPACE } from './harness.mjs';

const ROWS_BASE_PATH = `${WORKSPACE}/Base/rows.base`;
const ROWS_YAML = [
  'filters:',
  '  and:',
  '    - file.hasTag("qa-base")',
  'views:',
  '  - type: table',
  '    name: Table',
  '    order:',
  '      - file.name',
  '      - status',
  '',
].join('\n');
const VALIDATE_YAML = [
  'filters:',
  '  and:',
  '    - file.hasTag("qa-base")',
  'views:',
  '  - type: table',
  '    name: Table',
  '    order:',
  '      - file.name',
  '      - ghost_prop',
  '',
].join('\n');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isOffline(res) {
  return res.status === 503 && res.json && res.json.errorCode === 50301;
}

function bridgeCode(res) {
  return res && res.status === 503 && res.json && [50301, 50303, 50304].includes(res.json.errorCode) ? res.json.errorCode : null;
}

function bridgeWhy(code) {
  return code === 50301 ? 'BRIDGE_OFFLINE' : code === 50303 ? 'PLUGIN_NOT_ENABLED' : 'PLUGIN_NOT_INSTALLED';
}

async function putNote(ctx, rel, content) {
  const res = await ctx.rest('PUT', `/vault/${rel}`, { body: content, headers: { 'Content-Type': 'text/markdown' } });
  ctx.assertStatus(res, 204, `PUT ${rel}`);
  return res;
}

// ---------- O9-Q / O9-E (Bases runtime, bridge-dependent) ----------

export async function o9Q(ctx) {
  // 3-row fixture (tagged notes + rows.base), written through the REST API.
  for (const [name, status] of [['rec1', 'open'], ['rec2', 'moot'], ['rec3', 'open']]) {
    await putNote(ctx, `${WORKSPACE}/Base/Rows/${name}.md`, `---\ntags: [qa-base]\nstatus: ${status}\n---\n# ${name}\n`);
  }
  await ctx.rest('PUT', `/vault/${ROWS_BASE_PATH}`, { body: ROWS_YAML, headers: { 'Content-Type': 'text/markdown' } }).then((r) => ctx.assertStatus(r, 204, 'seed rows.base'));
  // Online, Obsidian indexes REST-written files asynchronously (~0.5s): poll the
  // query until the Base and its 3 notes are visible, bounded (offline → 50301 at once).
  let res;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    res = await ctx.rest('POST', `/base/query?path=${encodeURIComponent(ROWS_BASE_PATH)}`, { body: { view: 'Table' } });
    const code = bridgeCode(res);
    if (code) {
      return {
        result: 'BLOCKED',
        evidence: `POST /base/query → 503/${code} ${bridgeWhy(code)}（req=${res.requestId}）；需在线浏览器标签页（在线轮由 bridge-online 执行）`,
      };
    }
    if (res.status === 200 && Array.isArray(res.json.rows) && res.json.rows.length === 3) break;
    await sleep(400);
  }
  ctx.assertOk(res, 'base.query');
  assert.ok(Array.isArray(res.json.rows) && Array.isArray(res.json.columns), `base.query shape: ${JSON.stringify(res.json).slice(0, 200)}`);
  assert.equal(res.json.rows.length, 3, `rows=${res.json.rows.length} (expected 3 fixture notes): ${JSON.stringify(res.json).slice(0, 240)}`);
  assert.equal(res.json.columns.length, 2, `columns=${JSON.stringify(res.json.columns)}`);
  const nameCol = res.json.columns.find((c) => c.key === '名称' || c.key === 'file.name' || String(c.label || '').toLowerCase() === 'file.name');
  assert.ok(nameCol, `name column key missing (columns=${JSON.stringify(res.json.columns)})`);
  const names = res.json.rows.map((r) => String(r[nameCol.key])).sort();
  assert.deepEqual(names, ['rec1', 'rec2', 'rec3'], `rows names=${JSON.stringify(names)}`);
  const statusCol = res.json.columns.find((c) => c.key !== nameCol.key);
  const statuses = res.json.rows.map((r) => r[statusCol.key]).sort();
  assert.deepEqual(statuses, ['moot', 'open', 'open'], `rows statuses=${JSON.stringify(statuses)}`);
  return {
    evidence: `POST /base/query → 200 rows=${res.json.rows.length}（rec1/rec2/rec3，status=open,open,moot）columns=${JSON.stringify(res.json.columns.map((c) => c.key))} total=${res.json.total} hasMore=${res.json.hasMore}（req=${res.requestId}）`,
  };
}

export async function o9E(ctx) {
  const exp = await ctx.rest('GET', `/base/export?path=${encodeURIComponent(ROWS_BASE_PATH)}&format=csv`);
  const code = bridgeCode(exp);
  if (code) {
    const v1 = await ctx.rest('POST', '/base/validate', { body: { content: VALIDATE_YAML } });
    ctx.assertOk(v1, 'base.validate valid');
    assert.equal(v1.json.valid, true);
    const v2 = await ctx.rest('POST', '/base/validate', { body: { content: 'views: [unclosed\n' } });
    assert.equal(v2.json.valid, false);
    return {
      result: 'BLOCKED',
      evidence: `GET /base/export → 503/${code} ${bridgeWhy(code)}（req=${exp.requestId}）；base.validate 有效/非法 YAML 已验证（离线）；导出在线轮由 bridge-online 执行`,
    };
  }
  ctx.assertOk(exp, 'base.export csv');
  assert.match(String(exp.contentType || ''), /text\/csv/, `csv contentType=${exp.contentType}`);
  assert.match(String(exp.headers['content-disposition'] || ''), /\.csv/i, 'csv Content-Disposition');
  const csvLines = String(exp.text).replace(/\r/g, '').trim().split('\n');
  assert.equal(csvLines.length, 4, `csv lines=${csvLines.length} (header + 3 rows): ${String(exp.text).slice(0, 160)}`);
  for (const name of ['rec1', 'rec2', 'rec3']) assert.ok(csvLines.slice(1).some((l) => l.startsWith(`${name},`)), `csv row ${name}: ${JSON.stringify(csvLines)}`);
  const jsonExp = await ctx.rest('GET', `/base/export?path=${encodeURIComponent(ROWS_BASE_PATH)}&format=json`);
  ctx.assertOk(jsonExp, 'base.export json');
  assert.equal(jsonExp.json.rows.length, 3, `json rows=${jsonExp.json.rows.length}`);
  assert.equal(jsonExp.json.columns.length, 2);
  const mdExp = await ctx.rest('GET', `/base/export?path=${encodeURIComponent(ROWS_BASE_PATH)}&format=markdown`);
  ctx.assertOk(mdExp, 'base.export markdown');
  assert.match(String(mdExp.text), /\|/, 'markdown table pipes');
  for (const name of ['rec1', 'rec2', 'rec3']) assert.ok(String(mdExp.text).includes(name), `markdown export contains ${name}`);
  return {
    evidence: `base.export csv → 200 text/csv 4 行（表头+rec1/rec2/rec3，req=${exp.requestId}）；json → rows=3 columns=2（req=${jsonExp.requestId}）；markdown → 表格含同一行集（req=${mdExp.requestId}）`,
  };
}

// ---------- O13-R / O13-Q / O13-X (extension registry, routes, tools) ----------

export async function o13R(ctx) {
  const ext = await ctx.rest('GET', '/extensions');
  ctx.assertOk(ext, 'extension.list');
  assert.ok(Array.isArray(ext.json.extensions), `extensions=${JSON.stringify(ext.json).slice(0, 200)}`);
  const root = await ctx.rest('GET', '/');
  ctx.assertOk(root, 'authenticated root status');
  assert.ok(Array.isArray(root.json.apiExtensions), `apiExtensions=${JSON.stringify(root.json.apiExtensions)}`);
  const plugins = await ctx.rest('GET', '/plugins');
  if (isOffline(plugins)) {
    assert.equal(ext.json.extensions.length, 0, 'extensions must be empty while the companion is offline');
    assert.equal(root.json.apiExtensions.length, 0, 'apiExtensions must be empty while the companion is offline');
    return {
      result: 'BLOCKED',
      evidence: `GET /extensions → {extensions:[]}（req=${ext.requestId}）、已鉴权 GET / → apiExtensions=[]；qa-test-ext 由 companion 在线注册，GET /plugins → 503/50301（req=${plugins.requestId}）；需在线浏览器标签页`,
    };
  }
  ctx.assertOk(plugins, 'plugin.list');
  const entry = ext.json.extensions.find((e) => e.id === 'qa-test-ext');
  assert.ok(entry, `GET /extensions 未含 qa-test-ext：${JSON.stringify(ext.json.extensions).slice(0, 240)}`);
  assert.equal(entry.name, 'QA Test Extension');
  assert.equal(entry.vaultId, ctx.config.qaVault);
  assert.ok(
    Array.isArray(entry.routes) && entry.routes.some((r) => r.path === '/qa-test-ext/echo' && String(r.method).toLowerCase() === 'get'),
    `routes=${JSON.stringify(entry.routes)}`,
  );
  assert.deepEqual([...entry.mcpTools].sort(), ['ext_qa_echo', 'ext_qa_mutate']);
  assert.ok(root.json.apiExtensions.some((e) => e.id === 'qa-test-ext'), `apiExtensions=${JSON.stringify(root.json.apiExtensions).slice(0, 240)}`);
  const plugin = plugins.json.items.find((p) => p.id === 'qa-test-ext');
  assert.ok(plugin && plugin.enabled === true && plugin.hasApi === true, `GET /plugins qa-test-ext=${JSON.stringify(plugin)}`);
  return {
    evidence: `GET /extensions → qa-test-ext（routes=/qa-test-ext/echo，mcpTools=ext_qa_echo,ext_qa_mutate，req=${ext.requestId}）；已鉴权 GET / apiExtensions 含 qa-test-ext；GET /plugins → qa-test-ext enabled=true hasApi=true（req=${plugins.requestId}）`,
  };
}

export async function o13Q(ctx) {
  const listed = await ctx.client.listTools();
  const names = listed.map((t) => t.name);
  const cap = await ctx.rest('GET', '/capabilities');
  ctx.assertOk(cap, 'capability.list');
  const ext = await ctx.rest('GET', '/extensions');
  ctx.assertOk(ext, 'extension.list');
  const plugins = await ctx.rest('GET', '/plugins');
  if (isOffline(plugins)) {
    assert.equal(listed.length, 79, `tools/list count=${listed.length}`);
    assert.ok(names.includes('vault_list') && names.includes('capabilities_list'));
    assert.equal(names.some((n) => /^ext_/.test(n)), false, 'no extension tools while the companion is offline');
    assert.equal(ext.json.extensions.length, 0);
    return {
      result: 'BLOCKED',
      evidence: `MCP tools/list → 79 个内置工具（含 vault_list/capabilities_list，无 ext_* — 离线扩展未注册，req=${plugins.requestId}）；扩展工具合并需在线浏览器标签页`,
    };
  }
  ctx.assertOk(plugins, 'plugin.list');
  for (const tool of ['ext_qa_echo', 'ext_qa_mutate']) {
    assert.ok(names.includes(tool), `tools/list 缺扩展工具 ${tool}（共 ${listed.length}）`);
  }
  assert.equal(listed.length, 81, `tools/list count=${listed.length}（应为 79 内置 + 2 扩展）`);
  const reg = ext.json.extensions.find((e) => e.id === 'qa-test-ext');
  assert.ok(reg, `extension.list 未含 qa-test-ext：${JSON.stringify(ext.json.extensions).slice(0, 200)}`);
  const mcpCap = await ctx.mcp('capabilities_list', {});
  assert.equal(mcpCap.isError, false);
  assert.ok(Array.isArray(mcpCap.body.extensions) && mcpCap.body.extensions.some((e) => e.id === 'qa-test-ext'), 'MCP capabilities_list.extensions 含 qa-test-ext');
  return {
    evidence: `MCP tools/list → ${listed.length} 个（79 内置 + 2 扩展 ext_qa_echo/ext_qa_mutate）；extension.list 含 qa-test-ext（req=${ext.requestId}）；MCP capabilities_list.extensions 含 qa-test-ext（req=${cap.requestId}）`,
  };
}

export async function o13X(ctx) {
  const unreg = await ctx.rest('GET', '/ext/qa-not-registered');
  ctx.assertError(unreg, 404, 40400, 'unregistered extension route');
  const unreg2 = await ctx.rest('POST', '/extensions/does-not-exist', { body: {} });
  ctx.assertError(unreg2, 404, 40400, 'unregistered route under extensions prefix');
  const cap = await ctx.rest('GET', '/capabilities');
  ctx.assertOk(cap, 'capability.list');
  const surface = cap.json.coreOps.map((o) => `${o.op} ${o.mcp || ''} ${o.rest ? o.rest.path : ''}`).join(' ');
  assert.equal(/eval|\bexec\b|\bproxy\b/i.test(surface), false, 'no eval/exec/proxy on API surface');
  const plugins = await ctx.rest('GET', '/plugins');
  if (isOffline(plugins)) {
    const dv = await ctx.rest('POST', '/dataview/query', { body: { query: 'LIST FROM ""' } });
    assert.equal(dv.status, 503, `dataview.query status=${dv.status}`);
    const code = dv.json && dv.json.errorCode;
    assert.ok([50301, 50303, 50304].includes(code), `dataview.errorCode=${code}`);
    return {
      result: 'BLOCKED',
      evidence: `未注册扩展路径 → 404/40400（req=${unreg.requestId}）；API 表面无 eval/exec/proxy；离线 dataview.query → 503/${code}（req=${dv.requestId}）；扩展路由/MCP 工具与 Dataview 成功调用需在线浏览器标签页（GET /plugins → 503/50301，req=${plugins.requestId}）`,
    };
  }
  ctx.assertOk(plugins, 'plugin.list');
  const echo = await ctx.rest('GET', '/qa-test-ext/echo?msg=hello-env');
  ctx.assertOk(echo, 'extension.route GET echo');
  assert.equal(echo.json.ok, true);
  assert.equal(echo.json.extension, 'qa-test-ext');
  assert.equal(echo.json.method, 'GET');
  assert.equal(echo.json.echo, 'hello-env');
  assert.equal(echo.json.vault, ctx.config.qaVault);
  // Extension MCP tools return their payload directly (no MCP result envelope).
  const mcpEcho = await ctx.client.callTool('ext_qa_echo', { text: 'hello-mcp' });
  assert.equal(mcpEcho && mcpEcho.ok, true, `MCP ext_qa_echo: ${JSON.stringify(mcpEcho).slice(0, 200)}`);
  assert.equal(mcpEcho.extension, 'qa-test-ext');
  assert.equal(mcpEcho.echo, 'hello-mcp');
  const mcpMutate = await ctx.client.callTool('ext_qa_mutate', { value: 'hello-mutate' });
  assert.equal(mcpMutate && mcpMutate.ok, true, `MCP ext_qa_mutate: ${JSON.stringify(mcpMutate).slice(0, 200)}`);
  assert.equal(mcpMutate.accepted, 'hello-mutate');
  const dv = await ctx.rest('POST', '/dataview/query', { body: { query: 'LIST FROM ""', format: 'json' } });
  ctx.assertOk(dv, 'dataview.query via O13-X');
  assert.ok(
    typeof dv.json.rowCount === 'number' || Array.isArray(dv.json.values) || Array.isArray(dv.json.rows),
    `dataview response: ${JSON.stringify(dv.json).slice(0, 160)}`,
  );
  return {
    evidence: `扩展路由 GET /qa-test-ext/echo?msg=hello-env → 200 echo=hello-env（req=${echo.requestId}）；MCP ext_qa_echo → echo=hello-mcp、ext_qa_mutate → accepted（非只读实例）；Dataview query → 200 rowCount=${dv.json.rowCount}（req=${dv.requestId}）；未注册路径 404/40400、API 表面无 eval/exec/proxy`,
  };
}

// ---------- O10-R / O10-Q / O10-E (Dataview adapter) ----------

export async function o10R(ctx) {
  const res = await ctx.rest('GET', '/dataview');
  if (res.status === 200) {
    assert.equal(res.json.installed, true, `installed=${res.json.installed}`);
    assert.equal(res.json.enabled, true, `enabled=${res.json.enabled}`);
    assert.equal(res.json.hasApi, true, `hasApi=${res.json.hasApi}`);
    const cap = await ctx.rest('GET', '/capabilities');
    ctx.assertOk(cap, 'capability.list');
    const adapter = cap.json.adapters.find((a) => a.id === 'dataview');
    assert.ok(adapter && adapter.available === true, `capabilities adapters[dataview]=${JSON.stringify(adapter)}`);
    return {
      evidence: `GET /dataview → 200 installed=true enabled=true hasApi=true version=${res.json.version || 'n/a'}（req=${res.requestId}）；capabilities adapters[dataview].available=true（req=${cap.requestId}）`,
    };
  }
  const code = bridgeCode(res);
  if (code) {
    return { result: 'BLOCKED', evidence: `GET /dataview → 503/${code} ${bridgeWhy(code)}（req=${res.requestId}）；启用时 hasApi=true 分支需在线浏览器标签页` };
  }
  ctx.assertOk(res, 'dataview.detect');
  throw new Error(`unexpected /dataview response: ${res.status} ${JSON.stringify(res.json)}`);
}

export async function o10Q(ctx) {
  let res = await ctx.rest('POST', '/dataview/query', { body: { query: 'LIST FROM ""' } });
  let code = bridgeCode(res);
  if (code) {
    return { result: 'BLOCKED', evidence: `POST /dataview/query → 503/${code} ${bridgeWhy(code)}（req=${res.requestId}）；LIST/TABLE 结果验证需在线浏览器标签页` };
  }
  // Dataview indexes asynchronously after REST writes: wait (bounded) until LIST
  // and TABLE agree on the row count before asserting.
  let table;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    ctx.assertOk(res, 'dataview.query LIST');
    table = await ctx.rest('POST', '/dataview/query', { body: { query: 'TABLE file.name FROM ""', format: 'json' } });
    if (table.status >= 200 && table.status < 300 && typeof res.json.rowCount === 'number' && table.json.rowCount === res.json.rowCount) break;
    await sleep(300);
    res = await ctx.rest('POST', '/dataview/query', { body: { query: 'LIST FROM ""' } });
  }
  assert.ok(
    typeof res.json.rowCount === 'number' || Array.isArray(res.json.values) || Array.isArray(res.json.rows),
    `LIST response: ${JSON.stringify(res.json).slice(0, 160)}`,
  );
  const listCount = res.json.rowCount;
  ctx.assertOk(table, 'dataview.query TABLE');
  assert.ok(Array.isArray(table.json.rows) || Array.isArray(table.json.values), `TABLE response: ${JSON.stringify(table.json).slice(0, 160)}`);
  assert.equal(table.json.rowCount, listCount, `TABLE rowCount=${table.json.rowCount} vs LIST rowCount=${listCount}`);
  const empty = await ctx.rest('POST', '/dataview/query', { body: { query: 'LIST FROM "NoSuchFolder-ignis-qa"', format: 'json' } });
  ctx.assertOk(empty, 'dataview.query empty set');
  assert.equal(empty.json.rowCount, 0, `empty query rowCount=${empty.json.rowCount}: ${JSON.stringify(empty.json).slice(0, 160)}`);
  return {
    evidence: `LIST FROM "" → 200 rowCount=${listCount}（req=${res.requestId}）；TABLE file.name FROM "" → 200 rowCount=${table.json.rowCount}（req=${table.requestId}）；无匹配 LIST → 200 rowCount=0 空集非错误（req=${empty.requestId}）`,
  };
}

export async function o10E(ctx) {
  let res = await ctx.rest('POST', '/dataview/query', { body: { query: 'TABLE file.name FROM ""', format: 'json' } });
  const code = bridgeCode(res);
  if (code) {
    return { result: 'BLOCKED', evidence: `POST /dataview/query（format=json）→ 503/${code} ${bridgeWhy(code)}（req=${res.requestId}）；JSON/table 输出与 Obsidian 抽样一致需在线浏览器标签页` };
  }
  let mk;
  for (let attempt = 0; attempt < 15; attempt += 1) {
    ctx.assertOk(res, 'dataview.query format=json');
    mk = await ctx.rest('POST', '/dataview/query', { body: { query: 'TABLE file.name FROM ""', format: 'table' } });
    if (
      res.status === 200 &&
      Array.isArray(res.json.rows) &&
      res.json.rows.length === res.json.rowCount &&
      mk.status === 200 &&
      mk.json.rowCount === res.json.rowCount
    ) {
      break;
    }
    await sleep(300);
    res = await ctx.rest('POST', '/dataview/query', { body: { query: 'TABLE file.name FROM ""', format: 'json' } });
  }
  ctx.assertOk(res, 'dataview.query format=json');
  assert.equal(res.json.format, 'json');
  assert.ok(Array.isArray(res.json.headers) && res.json.headers.length >= 1, `headers=${JSON.stringify(res.json.headers)}`);
  assert.ok(Array.isArray(res.json.rows), `rows missing: ${JSON.stringify(res.json).slice(0, 160)}`);
  assert.equal(res.json.rows.length, res.json.rowCount, `rows=${res.json.rows.length} rowCount=${res.json.rowCount}`);
  ctx.assertOk(mk, 'dataview.query format=table');
  assert.equal(mk.json.format, 'table');
  assert.equal(mk.json.rowCount, res.json.rowCount, 'table rowCount matches json rowCount');
  assert.match(String(mk.json.content), /\|/, 'markdown table contains pipe');
  return {
    evidence: `TABLE file.name FROM "" format=json → 200 headers=${JSON.stringify(res.json.headers)} rows=${res.json.rows.length} rowCount=${res.json.rowCount}（req=${res.requestId}）；format=table → 200 rowCount=${mk.json.rowCount}（req=${mk.requestId}）`,
  };
}

// ---------- O12-X (command allowlist, awaitingUserInteraction) ----------

export async function o12X(ctx, state = {}) {
  // 1) Main QA instance keeps the default empty commandAllowlist (fail-closed):
  //    the allowlist gate rejects before bridge lookup, so 403/40304 works offline.
  const denied = await ctx.rest('POST', '/commands/editor:toggle-bold/', { body: {} });
  ctx.assertError(denied, 403, 40304, 'command not in allowlist');
  assert.equal(denied.json.details && denied.json.details.commandId, 'editor:toggle-bold');
  const denied2 = await ctx.rest('POST', '/commands/command-palette:open/', { body: {} });
  ctx.assertError(denied2, 403, 40304, 'command not in allowlist (command-palette:open)');
  const env = state.env || process.env;

  // 2) ro variant (8081): readOnly gate → 403/40301 (checked before bridge; no tab needed).
  let roNote = '未配置 IGNIS_QA_VARIANT_RO_ENV_FILE';
  let roOk = false;
  const roFile = (env.IGNIS_QA_VARIANT_RO_ENV_FILE || '').trim();
  if (roFile) {
    const loaded = loadRuntimeConfig({ IGNIS_QA_ENV_FILE: roFile });
    if (loaded.ok) {
      const rctx = createCtx({ config: loaded.config });
      try {
        const roRes = await rctx.rest('POST', '/commands/editor:toggle-bold/', { body: {} });
        rctx.assertError(roRes, 403, 40301, 'ro variant command.execute');
        roOk = true;
        roNote = `ro 变体（8081）POST /commands/editor:toggle-bold/ → 403/40301（req=${roRes.requestId}）`;
      } finally {
        await rctx.close();
      }
    } else {
      roNote = `ro 变体 env 无效：${[...loaded.missing, ...loaded.errors].join('; ')}`;
    }
  }

  // 3) policy variant (8082): allowlisted execution + awaitingUserInteraction need its browser tab.
  let policyNote = '未配置 IGNIS_QA_VARIANT_POLICY_ENV_FILE';
  let policyOk = false;
  const pFile = (env.IGNIS_QA_VARIANT_POLICY_ENV_FILE || '').trim();
  if (pFile) {
    const loaded = loadRuntimeConfig({ IGNIS_QA_ENV_FILE: pFile });
    if (loaded.ok) {
      const pctx = createCtx({ config: loaded.config });
      try {
        const cmdList = await pctx.rest('GET', '/commands/');
        if (isOffline(cmdList)) {
          policyNote = `policy 变体 bridge 离线（GET /commands/ → 503/50301，req=${cmdList.requestId}）`;
        } else {
          pctx.assertOk(cmdList, 'policy GET /commands/');
          const exec = await pctx.rest('POST', '/commands/editor:toggle-bold/', { body: {} });
          pctx.assertStatus(exec, 204, 'policy allowlisted editor:toggle-bold');
          const hdrFalse = String(exec.headers['x-awaiting-user-interaction'] ?? '');
          assert.equal(hdrFalse, 'false', `policy editor:toggle-bold X-Awaiting-User-Interaction=${JSON.stringify(hdrFalse)}`);
          const mcpToggle = await pctx.mcp('command_execute', { commandId: 'editor:toggle-bold' });
          assert.equal(mcpToggle.isError, false, `MCP command_execute(editor:toggle-bold): ${JSON.stringify(mcpToggle.body).slice(0, 160)}`);
          assert.equal(
            mcpToggle.body.awaitingUserInteraction,
            false,
            `MCP editor:toggle-bold awaitingUserInteraction=${JSON.stringify(mcpToggle.body).slice(0, 160)}`,
          );
          // Popup command → awaitingUserInteraction=true requires no modal open yet
          // (companion reports false when a modal already exists). The first call on
          // the fresh tab sees the transition; try MCP then REST so a dirty tab does
          // not fail silently.
          const mcpPopup = await pctx.mcp('command_execute', { commandId: 'command-palette:open' });
          assert.equal(mcpPopup.isError, false, `MCP command_execute(command-palette:open): ${JSON.stringify(mcpPopup.body).slice(0, 160)}`);
          assert.equal(typeof mcpPopup.body.awaitingUserInteraction, 'boolean', `MCP awaitingUserInteraction=${JSON.stringify(mcpPopup.body).slice(0, 160)}`);
          let popupNote;
          if (mcpPopup.body.awaitingUserInteraction === true) {
            popupNote = `MCP command_execute(command-palette:open) → awaitingUserInteraction=true（req=${mcpPopup.requestId}）`;
          } else {
            const popup = await pctx.rest('POST', '/commands/command-palette:open/', { body: {} });
            pctx.assertStatus(popup, 204, 'policy allowlisted command-palette:open');
            const hdrTrue = String(popup.headers['x-awaiting-user-interaction'] ?? '');
            assert.equal(
              hdrTrue,
              'true',
              `awaitingUserInteraction=true 未观测到（MCP=${mcpPopup.body.awaitingUserInteraction}，REST 头=${JSON.stringify(hdrTrue)}；需无已打开模态框的 policy tab）`,
            );
            popupNote = `REST command-palette:open → 204 X-Awaiting-User-Interaction=true（req=${popup.requestId}）`;
          }
          const outside = await pctx.rest('POST', '/commands/app:open-settings/', { body: {} });
          pctx.assertError(outside, 403, 40304, 'policy command not in allowlist');
          policyOk = true;
          policyNote = `policy 变体（8082）白名单内：editor:toggle-bold → 204 头=false（req=${exec.requestId}）+ MCP awaitingUserInteraction=false（req=${mcpToggle.requestId}）；${popupNote}；app:open-settings → 403/40304`;
        }
      } finally {
        await pctx.close();
      }
    } else {
      policyNote = `policy 变体 env 无效：${[...loaded.missing, ...loaded.errors].join('; ')}`;
    }
  }

  const mainNote = `主实例默认空 commandAllowlist：editor:toggle-bold 与 command-palette:open → 403/40304（req=${denied.requestId}/${denied2.requestId}）`;
  if (policyOk && roOk) {
    return { evidence: `${mainNote}；${policyNote}；${roNote}` };
  }
  return { result: 'BLOCKED', evidence: `${mainNote}；${policyNote}；${roNote}` };
}
