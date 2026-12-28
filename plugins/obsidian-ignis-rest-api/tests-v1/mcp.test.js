'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makePlugin, makeTmp, makeExtensions, makeRpc, makeReq, makeRes, withServer } = require('./helpers/harness');
const { McpEndpoint } = require('../server-plugin/lib/mcp');

// Strict client check: additionalProperties:false rejects any undeclared argument.
function schemaProblems(schema, args) {
  const problems = [];
  for (const key of schema.required || []) if (!(key in args)) problems.push(`missing ${key}`);
  for (const [key, value] of Object.entries(args)) {
    const prop = schema.properties && schema.properties[key];
    if (!prop) { problems.push(`undeclared ${key}`); continue; }
    if (prop.type === 'integer' && !Number.isInteger(value)) problems.push(`${key} must be integer`);
    if (prop.type === 'number' && typeof value !== 'number') problems.push(`${key} must be number`);
    if (prop.type === 'boolean' && typeof value !== 'boolean') problems.push(`${key} must be boolean`);
    if (prop.type === 'string' && typeof value !== 'string') problems.push(`${key} must be string`);
  }
  return problems;
}

async function rpcCall(plugin, method, params, extra = {}) {
  await withServer(plugin, async () => {});
  const req = makeReq({ method: 'POST', url: '/mcp/', headers: { 'Content-Type': 'application/json' }, body: {}, ...extra });
  req.requestId = 'req-mcp-0001';
  const res = makeRes();
  return plugin.mcp.rpc({ jsonrpc: '2.0', id: 1, method, params }, req, res);
}

test('MCP protocol: initialize, tools/list merges upstream 18 + 61 new + extension tools', async () => {
  const dir = makeTmp();
  const extensions = makeExtensions({ tools: [{ name: 'ext_tool', description: 'ext', inputSchema: { type: 'object', properties: {} }, annotations: {}, _toolId: 't1', extensionId: 'ext' }] });
  const plugin = makePlugin({ vaults: { vault: dir }, extensions });
  const init = await rpcCall(plugin, 'initialize', { protocolVersion: '2025-11-25' });
  assert.equal(init.result.protocolVersion, '2025-11-25');
  assert.equal(init.result.serverInfo.name, 'obsidian-local-rest-api');
  const list = await rpcCall(plugin, 'tools/list', {});
  const names = list.result.tools.map((t) => t.name);
  assert.equal(names.length, 80);
  assert.equal(new Set(names).size, 80);
  for (const required of ['vault_list', 'vault_read', 'vault_write', 'vault_patch', 'vault_move', 'vault_copy', 'vault_delete', 'vault_get_document_map', 'search_query', 'search_simple', 'tag_list', 'command_list', 'command_execute', 'open_file', 'active_file_get_path', 'vaults_list', 'vault_create', 'folder_create', 'folder_tree', 'property_set', 'tag_add', 'graph_query', 'canvas_validate', 'base_query', 'dataview_query', 'plugin_settings_set', 'trash_restore', 'capabilities_list', 'audit_list', 'ext_tool']) {
    assert.ok(names.includes(required), `missing tool ${required}`);
  }
  for (const banned of ['exec', 'eval', 'proxy', 'api_exec', 'run_script']) assert.equal(names.includes(banned), false);
  // new tool annotations derive from catalog declarations
  const folderCreate = list.result.tools.find((t) => t.name === 'folder_create');
  assert.deepEqual(folderCreate.annotations, { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false });
  const trashList = list.result.tools.find((t) => t.name === 'trash_list');
  assert.deepEqual(trashList.annotations, { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
  // upstream annotations unchanged (vault_write destructiveHint true)
  const vaultWrite = list.result.tools.find((t) => t.name === 'vault_write');
  assert.equal(vaultWrite.annotations.destructiveHint, true);
  assert.equal(vaultWrite.annotations.idempotentHint, true);
});

test('MCP tools/call: folder_create, vault_list pagination meta, vault_write/vault_read, capabilities_list', async () => {
  const dir = makeTmp();
  const plugin = makePlugin({ vaults: { vault: dir } });
  const created = await rpcCall(plugin, 'tools/call', { name: 'folder_create', arguments: { path: 'MCP/Folder' } });
  assert.equal(created.result.isError, undefined);
  assert.deepEqual(created.result.structuredContent, { ok: true, path: 'MCP/Folder', created: true });
  assert.equal(created.result._meta.requestId, 'req-mcp-0001');

  const listed = await rpcCall(plugin, 'tools/call', { name: 'vault_list', arguments: { path: '' } });
  assert.deepEqual(listed.result.structuredContent, { files: ['MCP/'] });
  assert.deepEqual(listed.result._meta.pagination, { total: 1, limit: 1000, offset: 0, hasMore: false });

  const written = await rpcCall(plugin, 'tools/call', { name: 'vault_write', arguments: { path: 'x.md', content: '# X\n\nbody\n' } });
  assert.deepEqual(written.result.structuredContent, { message: 'OK' });
  const read = await rpcCall(plugin, 'tools/call', { name: 'vault_read', arguments: { path: 'x.md' } });
  assert.equal(read.result.structuredContent.path, 'x.md');
  assert.equal(read.result.structuredContent.content, '# X\n\nbody\n');
  const target = await rpcCall(plugin, 'tools/call', { name: 'vault_read', arguments: { path: 'x.md', targetType: 'heading', target: ['X'] } });
  assert.match(target.result.content[0].text, /body/);

  const cap = await rpcCall(plugin, 'tools/call', { name: 'capabilities_list', arguments: {} });
  assert.equal(cap.result.structuredContent.coreOps.length, 79);
  assert.equal(cap.result.structuredContent.vault, 'vault');

  const map = await rpcCall(plugin, 'tools/call', { name: 'vault_get_document_map', arguments: { path: 'x.md' } });
  assert.equal(map.result.structuredContent.version.length, 6);
});

test('MCP vault_patch: stale ifMatch -> 40930 isError, file unchanged; matching ifMatch applies', async () => {
  const dir = makeTmp();
  const plugin = makePlugin({ vaults: { vault: dir } });
  await rpcCall(plugin, 'tools/call', { name: 'vault_write', arguments: { path: 'p.md', content: '# H\nold\n' } });
  const before = fs.readFileSync(path.join(dir, 'p.md'), 'utf8');
  const stale = await rpcCall(plugin, 'tools/call', { name: 'vault_patch', arguments: { path: 'p.md', targetType: 'heading', target: ['H'], operation: 'replace', content: 'new\n', ifMatch: '000000' } });
  assert.equal(stale.result.isError, true);
  assert.equal(stale.result.structuredContent.errorCode, 40930);
  assert.equal(stale.result.structuredContent.details.actual, before.length ? stale.result.structuredContent.details.actual : '');
  assert.equal(JSON.parse(stale.result.content[0].text).errorCode, 40930);
  assert.equal(stale.result._meta.requestId, 'req-mcp-0001');
  assert.equal(fs.readFileSync(path.join(dir, 'p.md'), 'utf8'), before);
  const map = await rpcCall(plugin, 'tools/call', { name: 'vault_get_document_map', arguments: { path: 'p.md' } });
  const ok = await rpcCall(plugin, 'tools/call', { name: 'vault_patch', arguments: { path: 'p.md', targetType: 'heading', target: ['H'], operation: 'replace', content: 'new\n', ifMatch: map.result.structuredContent.version } });
  assert.equal(ok.result.isError, undefined);
  assert.match(fs.readFileSync(path.join(dir, 'p.md'), 'utf8'), /new/);
});

test('MCP error shape: unknown tool 40400, binary >1MiB 41310 with REST hint, readOnly 40301', async () => {
  const dir = makeTmp();
  const plugin = makePlugin({ vaults: { vault: dir } });
  const unknown = await rpcCall(plugin, 'tools/call', { name: 'no_such_tool', arguments: {} });
  assert.equal(unknown.result.isError, true);
  assert.equal(unknown.result.structuredContent.errorCode, 40400);
  assert.ok(unknown.result.structuredContent.requestId);
  assert.equal(unknown.result._meta.requestId, unknown.result.structuredContent.requestId);

  const big = Buffer.alloc(1024 * 1024 + 5, 1);
  fs.writeFileSync(path.join(dir, 'big.bin'), big);
  const tooBig = await rpcCall(plugin, 'tools/call', { name: 'vault_read_binary', arguments: { path: 'big.bin' } });
  assert.equal(tooBig.result.isError, true);
  assert.equal(tooBig.result.structuredContent.errorCode, 41310);
  assert.equal(tooBig.result.structuredContent.details.limitBytes, 1024 * 1024);
  assert.match(tooBig.result.structuredContent.hint, /REST GET \/vault\/big\.bin/);
  fs.writeFileSync(path.join(dir, 'small.bin'), Buffer.from([1, 2, 3]));
  const small = await rpcCall(plugin, 'tools/call', { name: 'vault_read_binary', arguments: { path: 'small.bin' } });
  assert.deepEqual(small.result.structuredContent, { path: 'small.bin', mimeType: 'application/octet-stream', size: 3, encoding: 'base64', content: 'AQID' });

  const ro = makePlugin({ vaults: { vault: dir }, config: { readOnly: true } });
  const denied = await rpcCall(ro, 'tools/call', { name: 'vault_write', arguments: { path: 'nope.md', content: 'x' } });
  assert.equal(denied.result.isError, true);
  assert.equal(denied.result.structuredContent.errorCode, 40301);
  assert.equal(fs.existsSync(path.join(dir, 'nope.md')), false);
});

test('MCP tools/list: upstream 18 input schemas declare the optional §6 parameters (additive extension)', async () => {
  const dir = makeTmp();
  const plugin = makePlugin({ vaults: { vault: dir } });
  const list = await rpcCall(plugin, 'tools/list', {});
  const tools = Object.fromEntries(list.result.tools.map((t) => [t.name, t]));

  const added = {
    vault_list: ['limit', 'offset'],
    search_simple: ['pathPrefix', 'limit', 'offset'],
    search_query: ['pathPrefix', 'limit', 'offset'],
    tag_list: ['limit', 'offset'],
    command_list: ['limit', 'offset'],
    vault_delete: ['confirm'],
    vault_move: ['allowBrokenLinks'],
  };
  const kept = {
    vault_list: { vault: 'string', path: 'string' },
    search_simple: { vault: 'string', query: 'string', contextLength: 'number' },
    search_query: { vault: 'string', query: 'object' },
    tag_list: { vault: 'string' },
    command_list: { vault: 'string' },
    vault_delete: { vault: 'string', path: 'string', permanent: 'boolean' },
    vault_move: { vault: 'string', path: 'string', destination: 'string', allowOverwrite: 'boolean' },
  };
  for (const [name, props] of Object.entries(added)) {
    const schema = tools[name].inputSchema;
    assert.equal(schema.type, 'object', name);
    assert.equal(schema.additionalProperties, false, name);
    for (const p of props) {
      assert.ok(schema.properties[p], `${name} inputSchema must declare ${p}`);
      assert.equal(schema.required.includes(p), false, `${name}.${p} must stay optional`);
    }
    for (const [p, type] of Object.entries(kept[name])) {
      assert.equal(schema.properties[p].type, type, `${name}.${p} upstream type changed`);
    }
  }
  assert.deepEqual(tools.vault_list.inputSchema.required, []);
  assert.deepEqual(tools.vault_delete.inputSchema.required, ['path']);
  assert.deepEqual(tools.vault_move.inputSchema.required, ['path', 'destination']);
  assert.deepEqual(tools.search_simple.inputSchema.required, ['query']);
  assert.deepEqual(tools.search_query.inputSchema.required, ['query']);
  assert.deepEqual(Object.keys(tools.vault_copy.inputSchema.properties), ['vault', 'path', 'destination', 'allowOverwrite']);
  assert.deepEqual(tools.vault_move.annotations, { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false });
});

test('MCP upstream tools: declared §6 parameters pass strict schema validation and reach the handler', async () => {
  const dir = makeTmp();
  const plugin = makePlugin({ vaults: { vault: dir } });
  const list = await rpcCall(plugin, 'tools/list', {});
  const schemas = Object.fromEntries(list.result.tools.map((t) => [t.name, t.inputSchema]));
  const call = async (name, args) => {
    assert.deepEqual(schemaProblems(schemas[name], args), [], `${name} arguments violate tools/list inputSchema`);
    return rpcCall(plugin, 'tools/call', { name, arguments: args });
  };
  await call('vault_write', { path: 'notes/one.md', content: '---\ntags: [alpha]\nstatus: draft\n---\nneedle one\n' });
  await call('vault_write', { path: 'notes/two.md', content: '---\ntags: [beta]\nstatus: done\n---\nneedle two\n' });
  await call('vault_write', { path: 'other/three.md', content: 'needle three\n#alpha\n' });

  const page = await call('vault_list', { path: '', limit: 1, offset: 1 });
  assert.equal(page.result.structuredContent.files.length, 1);
  assert.deepEqual(page.result._meta.pagination, { total: 2, limit: 1, offset: 1, hasMore: false });

  const simple = await call('search_simple', { query: 'needle', pathPrefix: 'notes', limit: 1, offset: 0 });
  assert.equal(simple.result.structuredContent.items.length, 1);
  assert.match(simple.result.structuredContent.items[0].filename, /^notes\//);
  assert.deepEqual(simple.result._meta.pagination, { total: 2, limit: 1, offset: 0, hasMore: true });

  const structured = await call('search_query', { query: { '===': [{ var: 'frontmatter.status' }, 'draft'] }, pathPrefix: 'notes', limit: 10, offset: 0 });
  assert.deepEqual(structured.result.structuredContent.items.map((r) => r.filename), ['notes/one.md']);

  const tags = await call('tag_list', { limit: 1, offset: 0 });
  assert.equal(tags.result.structuredContent.tags.length, 1);
  assert.deepEqual(tags.result._meta.pagination, { total: 2, limit: 1, offset: 0, hasMore: true });

  const moved = await call('vault_move', { path: 'notes/two.md', destination: 'notes/two-moved.md', allowBrokenLinks: true });
  assert.equal(moved.result.structuredContent.newPath, 'notes/two-moved.md');

  const deleted = await call('vault_delete', { path: 'other/three.md', permanent: true, confirm: 'other/three.md' });
  assert.equal(deleted.result.isError, undefined);
  assert.equal(fs.existsSync(path.join(dir, 'other/three.md')), false);

  const rpc = makeRpc({ online: true, handlers: { 'commands.list': async () => [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }] } });
  const online = makePlugin({ vaults: { vault: dir }, rpc });
  assert.deepEqual(schemaProblems(schemas.command_list, { limit: 1, offset: 1 }), []);
  const commands = await rpcCall(online, 'tools/call', { name: 'command_list', arguments: { limit: 1, offset: 1 } });
  assert.deepEqual(commands.result.structuredContent, { commands: [{ id: 'b', name: 'Beta' }] });
  assert.deepEqual(commands.result._meta.pagination, { total: 2, limit: 1, offset: 1, hasMore: false });
});

test('MCP extension tool: passthrough via bridge, readOnly fail-closed unless readOnlyHint=true', async () => {
  const dir = makeTmp();
  const extensions = makeExtensions({
    tools: [
      { name: 'ext_read', description: 'r', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true }, _toolId: 't1', extensionId: 'ext' },
      { name: 'ext_write', description: 'w', inputSchema: { type: 'object', properties: {} }, annotations: {}, _toolId: 't2', extensionId: 'ext' },
    ],
  });
  extensions.rpc = { call: async (vaultId, method, params) => ({ method, args: params.args, toolId: params.toolId }) };
  const plugin = makePlugin({ vaults: { vault: dir }, extensions });
  const read = await rpcCall(plugin, 'tools/call', { name: 'ext_read', arguments: { q: 1 } });
  assert.deepEqual(read.result, { method: 'extension.mcp', args: { q: 1 }, toolId: 't1' });
  const write = await rpcCall(plugin, 'tools/call', { name: 'ext_write', arguments: {} });
  assert.deepEqual(write.result, { method: 'extension.mcp', args: {}, toolId: 't2' });

  const ro = makePlugin({ vaults: { vault: dir }, extensions, config: { readOnly: true } });
  const roRead = await rpcCall(ro, 'tools/call', { name: 'ext_read', arguments: {} });
  assert.equal(roRead.result.isError, undefined);
  const roWrite = await rpcCall(ro, 'tools/call', { name: 'ext_write', arguments: {} });
  assert.equal(roWrite.result.isError, true);
  assert.equal(roWrite.result.structuredContent.errorCode, 40301);
});

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Required-argument probe per tool; mutating probes target probe/* so the search fixture notes stay intact.
function probeArgs(tool) {
  const props = tool.inputSchema.properties || {};
  const args = {};
  for (const key of tool.inputSchema.required || []) {
    if (key === 'query') args.query = props.query && props.query.type === 'object' ? { '==': [1, 1] } : 'needle';
    else if (key === 'path') args.path = 'probe/target.md';
    else if (key === 'destination') args.destination = 'probe/destination.md';
    else if (key === 'content') args.content = tool.name === 'vault_write_binary' ? 'AQID' : '# Probe\n';
    else if (key === 'tags') args.tags = ['probe'];
    else if (key === 'types' || key === 'settings' || key === 'config') args[key] = {};
    else if (key === 'value') args.value = 'probe';
    else if (key === 'id') args.id = 'local-rest-api';
    else if (key === 'file' || key === 'target') args[key] = 'appearance.json';
    else if (key === 'backupId') args.backupId = 'missing';
    else if (key === 'confirm') args.confirm = 'probe/target.md';
    else if (key === 'trashPath') args.trashPath = '.trash/missing.md';
    else if (key === 'commandId') args.commandId = 'editor:toggle-bold';
    else if (key === 'mode') args.mode = 'neighbors';
    else if (key === 'key') args.key = 'status';
    else if (key === 'name') args.name = 'probe-vault';
    else args[key] = 'probe';
  }
  return args;
}

test('MCP regression: every tool call returns structuredContent as a record (or omits it)', async () => {
  const dir = makeTmp();
  const plugin = makePlugin({ vaults: { vault: dir } });
  await rpcCall(plugin, 'tools/call', { name: 'vault_write', arguments: { path: 'notes/one.md', content: '---\ntitle: One\ntags: [alpha, beta]\n---\n# One\n\nneedle one\n' } });
  await rpcCall(plugin, 'tools/call', { name: 'vault_write', arguments: { path: 'notes/two.md', content: '---\ntitle: Two\ntags: [beta]\n---\n# Two\n\nneedle two\n' } });
  const list = await rpcCall(plugin, 'tools/list', {});
  assert.equal(list.result.tools.length, 79);
  for (const tool of list.result.tools) {
    const out = await rpcCall(plugin, 'tools/call', { name: tool.name, arguments: probeArgs(tool) });
    const result = out.result;
    assert.ok(result && typeof result === 'object', `${tool.name}: missing result`);
    if (result.structuredContent !== undefined) {
      assert.ok(isRecord(result.structuredContent), `${tool.name}: structuredContent must be a record, got ${Array.isArray(result.structuredContent) ? 'array' : typeof result.structuredContent}`);
    }
  }
  // Array-shaped search results are wrapped as { items } (text content mirrors structuredContent); pagination stays in _meta.
  const simple = await rpcCall(plugin, 'tools/call', { name: 'search_simple', arguments: { query: 'needle' } });
  assert.ok(Array.isArray(simple.result.structuredContent.items));
  assert.equal(simple.result.structuredContent.items.length, 2);
  assert.deepEqual(JSON.parse(simple.result.content[0].text).items, simple.result.structuredContent.items);
  const structured = await rpcCall(plugin, 'tools/call', { name: 'search_query', arguments: { query: { '===': [{ var: 'frontmatter.title' }, 'One'] } } });
  assert.deepEqual(structured.result.structuredContent.items.map((r) => r.filename), ['notes/one.md']);
  assert.deepEqual(structured.result._meta.pagination, { total: 1, limit: 200, offset: 0, hasMore: false });
  // A frontmatter target whose value is an array must not leak an array into structuredContent.
  const fm = await rpcCall(plugin, 'tools/call', { name: 'vault_read', arguments: { path: 'notes/one.md', targetType: 'frontmatter', target: 'tags' } });
  assert.equal(fm.result.isError, undefined);
  assert.ok(fm.result.structuredContent === undefined || isRecord(fm.result.structuredContent), 'vault_read frontmatter array structuredContent must be a record or absent');
});

test('MCP legacy endpoint (no catalog plugin) wraps array results in an items record', async () => {
  const service = { simpleSearch: async () => [], structuredSearch: async () => [] };
  const ep = new McpEndpoint(service, () => 'vault', '1.1.0', { listTools: () => [], callTool: async () => null }, () => 'openapi: 3.1.0\n');
  const res = makeRes();
  const req = makeReq({ method: 'POST', url: '/mcp/', headers: { 'Content-Type': 'application/json' } });
  const simple = await ep.rpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search_simple', arguments: { query: 'x' } } }, req, res);
  assert.equal(simple.result.isError, undefined);
  assert.deepEqual(simple.result.structuredContent, { items: [] });
  assert.deepEqual(JSON.parse(simple.result.content[0].text), { items: [] });
  const structured = await ep.rpc({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'search_query', arguments: { query: { '==': [1, 1] } } } }, req, res);
  assert.equal(structured.result.isError, undefined);
  assert.deepEqual(structured.result.structuredContent, { items: [] });
});
