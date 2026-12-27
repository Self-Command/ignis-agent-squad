'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makePlugin, makeTmp, makeRpc, withServer } = require('./helpers/harness');

const JSON_HEADERS = { 'Content-Type': 'application/json' };

test('property ops: typed set/add collision/delete/ifMatch/types file', async () => {
  const { dir, plugin } = await (async () => {
    const dir = makeTmp();
    return { dir, plugin: makePlugin({ vaults: { vault: dir } }) };
  })();
  await withServer(plugin, async (req) => {
    await req({ method: 'PUT', url: '/vault/note.md', headers: { 'Content-Type': 'text/markdown', body: '# N\n' } });
    const setStr = await req({ method: 'PUT', url: '/properties?path=note.md', headers: { ...JSON_HEADERS, body: { key: 'status', value: 'draft' } } });
    assert.equal(setStr.status, 200);
    assert.equal(setStr.body.value, 'draft');
    await req({ method: 'PUT', url: '/properties?path=note.md', headers: { ...JSON_HEADERS, body: { key: 'count', value: 3 } } });
    await req({ method: 'PUT', url: '/properties?path=note.md', headers: { ...JSON_HEADERS, body: { key: 'ok', value: true } } });
    await req({ method: 'PUT', url: '/properties?path=note.md', headers: { ...JSON_HEADERS, body: { key: 'list', value: ['a', 'b'] } } });
    await req({ method: 'PUT', url: '/properties?path=note.md', headers: { ...JSON_HEADERS, body: { key: 'obj', value: { x: 1 } } } });
    const listed = await req({ url: '/properties?path=note.md' });
    assert.deepEqual(listed.body.properties, { status: 'draft', count: 3, ok: true, list: ['a', 'b'], obj: { x: 1 } });
    assert.deepEqual(listed.body.keys, ['status', 'count', 'ok', 'list', 'obj']);
    assert.equal(listed.body.types, null);

    const dup = await req({ method: 'POST', url: '/properties?path=note.md', headers: { ...JSON_HEADERS, body: { key: 'status', value: 'x' } } });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.errorCode, 40900);
    assert.equal(dup.body.details.reason, 'frontmatter_key_collision');
    const added = await req({ method: 'POST', url: '/properties?path=note.md', headers: { ...JSON_HEADERS, body: { key: 'extra', value: 'v' } } });
    assert.equal(added.status, 200);

    const nullValue = await req({ method: 'PUT', url: '/properties?path=note.md', headers: { ...JSON_HEADERS, body: { key: 'bad', value: null } } });
    assert.equal(nullValue.status, 400);
    assert.equal(nullValue.body.errorCode, 40091);

    const doc = fs.readFileSync(path.join(dir, 'note.md'), 'utf8');
    assert.match(doc, /^---/);

    const map = await req({ url: '/vault/note.md', headers: { Accept: 'application/vnd.olrapi.document-map+json' } });
    const stale = await req({ method: 'DELETE', url: '/properties?path=note.md&key=status', headers: { 'If-Match': '000000' } });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.errorCode, 40930);
    const del = await req({ method: 'DELETE', url: '/properties?path=note.md&key=status', headers: { 'If-Match': map.body.version } });
    assert.equal(del.status, 200);
    assert.equal(del.body.deleted, true);
    const missing = await req({ method: 'DELETE', url: '/properties?path=note.md&key=status' });
    assert.equal(missing.status, 404);
    assert.equal(missing.body.errorCode, 40400);
    const listed2 = await req({ url: '/properties?path=note.md' });
    assert.equal('status' in listed2.body.properties, false);
    assert.equal(listed2.body.properties.count, 3);

    const typesGetMissing = await req({ url: '/properties/types' });
    assert.deepEqual(typesGetMissing.body, { types: {}, exists: false });
    const typesSet = await req({ method: 'PUT', url: '/properties/types', headers: { ...JSON_HEADERS, body: { types: { status: 'text', count: 'number' } } } });
    assert.equal(typesSet.status, 200);
    assert.equal(typesSet.body.needsReload, true);
    const typesGet = await req({ url: '/properties/types' });
    assert.deepEqual(typesGet.body, { types: { status: 'text', count: 'number' }, exists: true });
    const listed3 = await req({ url: '/properties?path=note.md' });
    assert.deepEqual(listed3.body.types, { status: 'text', count: 'number' });
    const badTypes = await req({ method: 'PUT', url: '/properties/types', headers: { ...JSON_HEADERS, body: { types: { status: 1 } } } });
    assert.equal(badTypes.body.errorCode, 40091);
  });
  // invalid existing types.json -> 50020 existing_file_invalid
  const dir2 = makeTmp();
  fs.mkdirSync(path.join(dir2, '.obsidian'));
  fs.writeFileSync(path.join(dir2, '.obsidian', 'types.json'), '{not json');
  const plugin2 = makePlugin({ vaults: { vault: dir2 } });
  await withServer(plugin2, async (req) => {
    const res = await req({ url: '/properties/types' });
    assert.equal(res.status, 500);
    assert.equal(res.body.errorCode, 50020);
    assert.equal(res.body.details.reason, 'existing_file_invalid');
  });
});

test('tag ops: hierarchy counts, add/remove positions, validation, export', async () => {
  const dir = makeTmp();
  const plugin = makePlugin({ vaults: { vault: dir } });
  await withServer(plugin, async (req) => {
    await req({ method: 'PUT', url: '/vault/t.md', headers: { 'Content-Type': 'text/markdown', body: '---\ntags: [project]\n---\n# T\n\ninline #a/b/c here\n' } });
    const list = await req({ url: '/tags/' });
    const map = Object.fromEntries(list.body.tags.map((t) => [t.name, t.count]));
    assert.equal(map.project, 1);
    assert.equal(map.a, 1);
    assert.equal(map['a/b'], 1);
    assert.equal(map['a/b/c'], 1);

    const addFm = await req({ method: 'POST', url: '/tags?path=t.md', headers: { ...JSON_HEADERS, body: { tags: ['#new-tag', 'project'], position: 'frontmatter' } } });
    assert.equal(addFm.status, 200);
    assert.deepEqual(addFm.body.changed, ['new-tag']);
    assert.deepEqual(addFm.body.unchanged, ['project']);
    assert.ok(addFm.body.tags.includes('new-tag'));
    const again = await req({ method: 'POST', url: '/tags?path=t.md', headers: { ...JSON_HEADERS, body: { tags: ['new-tag'], position: 'frontmatter' } } });
    assert.deepEqual(again.body.changed, []);
    const text1 = fs.readFileSync(path.join(dir, 't.md'), 'utf8');
    assert.equal((text1.match(/new-tag/g) || []).length, 1, 'idempotent: tag appears once');

    const addInline = await req({ method: 'POST', url: '/tags?path=t.md', headers: { ...JSON_HEADERS, body: { tags: ['solo'], position: 'inline' } } });
    assert.deepEqual(addInline.body.changed, ['solo']);
    assert.match(fs.readFileSync(path.join(dir, 't.md'), 'utf8'), /#solo/);

    const addBoth = await req({ method: 'POST', url: '/tags?path=t.md', headers: { ...JSON_HEADERS, body: { tags: ['a/b/c'], position: 'both' } } });
    assert.deepEqual(addBoth.body.changed, [], 'already present inline -> both skips');

    const badTag = await req({ method: 'POST', url: '/tags?path=t.md', headers: { ...JSON_HEADERS, body: { tags: ['bad tag'], position: 'frontmatter' } } });
    assert.equal(badTag.status, 400);
    assert.equal(badTag.body.errorCode, 40096);
    assert.equal(badTag.body.details.kind, 'tag');
    const numeric = await req({ method: 'POST', url: '/tags?path=t.md', headers: { ...JSON_HEADERS, body: { tags: ['12345'], position: 'frontmatter' } } });
    assert.equal(numeric.body.errorCode, 40096);

    const removeInline = await req({ method: 'POST', url: '/tags/remove?path=t.md', headers: { ...JSON_HEADERS, body: { tags: ['solo'], position: 'inline' } } });
    assert.deepEqual(removeInline.body.changed, ['solo']);
    assert.doesNotMatch(fs.readFileSync(path.join(dir, 't.md'), 'utf8'), /#solo/);
    const removeFm = await req({ method: 'POST', url: '/tags/remove?path=t.md', headers: { ...JSON_HEADERS, body: { tags: ['new-tag'], position: 'frontmatter' } } });
    assert.deepEqual(removeFm.body.changed, ['new-tag']);
    const fm = await req({ url: '/properties?path=t.md' });
    assert.deepEqual(fm.body.properties.tags, ['project']);
    const removeAbsent = await req({ method: 'POST', url: '/tags/remove?path=t.md', headers: { ...JSON_HEADERS, body: { tags: ['nope'], position: 'both' } } });
    assert.deepEqual(removeAbsent.body.changed, []);
    assert.deepEqual(removeAbsent.body.absent, ['nope']);

    const expJson = await req({ url: '/tags/export?format=json' });
    assert.equal(expJson.body.format, 'json');
    assert.ok(Array.isArray(expJson.body.tags));
    assert.ok(expJson.body.exportedAt);
    const expCsv = await req({ url: '/tags/export?format=csv' });
    assert.equal(expCsv.status, 200);
    assert.equal(expCsv.headers['content-type'], 'text/csv; charset=utf-8');
    assert.match(expCsv.headers['content-disposition'], /filename="tags-vault\.csv"/);
    assert.match(expCsv.raw.toString(), /^name,count\n/);
    const badFormat = await req({ url: '/tags/export?format=xml' });
    assert.equal(badFormat.body.errorCode, 40091);
  });
});

test('graph ops: link list, neighbors/traverse/path/statistics/tag-traverse, broken links', async () => {
  const dir = makeTmp();
  const plugin = makePlugin({ vaults: { vault: dir } });
  await withServer(plugin, async (req) => {
    const put = (p, body) => req({ method: 'PUT', url: `/vault/${p}`, headers: { 'Content-Type': 'text/markdown', body } });
    await put('B.md', '# B\n');
    await put('A.md', '[[B]]\n');
    await put('C.md', '---\ntags: [project/x]\n---\n[[B]] [[missing]]\n');
    await put('Orphan.md', 'nothing\n');

    const linksB = await req({ url: '/graph/links?path=B.md' });
    assert.deepEqual(linksB.body, { path: 'B.md', links: [], backlinks: ['A.md', 'C.md'], unresolvedLinks: [] });
    const linksA = await req({ url: '/graph/links?path=A.md' });
    assert.deepEqual(linksA.body.links, ['B.md']);
    const linksC = await req({ url: '/graph/links?path=C.md' });
    assert.deepEqual(linksC.body.unresolvedLinks, ['missing']);

    const neighbors = await req({ method: 'POST', url: '/graph/query', headers: { ...JSON_HEADERS, body: { mode: 'neighbors', path: 'A.md', depth: 1 } } });
    assert.equal(neighbors.body.mode, 'neighbors');
    assert.deepEqual(neighbors.body.nodes.map((n) => n.path).sort(), ['A.md', 'B.md']);
    assert.deepEqual(neighbors.body.edges, [{ from: 'A.md', to: 'B.md' }]);

    const traverse = await req({ method: 'POST', url: '/graph/query', headers: { ...JSON_HEADERS, body: { mode: 'traverse', start: 'A.md', depth: 2 } } });
    assert.equal(traverse.body.total, 3);
    assert.equal(traverse.body.truncated, false);
    assert.deepEqual(traverse.body.nodes.map((n) => n.path).sort(), ['A.md', 'B.md', 'C.md']);

    const pathRes = await req({ method: 'POST', url: '/graph/query', headers: { ...JSON_HEADERS, body: { mode: 'path', from: 'C.md', to: 'B.md' } } });
    assert.equal(pathRes.body.found, true);
    assert.deepEqual(pathRes.body.path, ['C.md', 'B.md']);
    const noPath = await req({ method: 'POST', url: '/graph/query', headers: { ...JSON_HEADERS, body: { mode: 'path', from: 'B.md', to: 'A.md' } } });
    assert.equal(noPath.body.found, false);
    assert.deepEqual(noPath.body.path, []);

    const stats = await req({ method: 'POST', url: '/graph/query', headers: { ...JSON_HEADERS, body: { mode: 'statistics' } } });
    assert.equal(stats.body.notes, 4);
    assert.equal(stats.body.links, 2);
    assert.equal(stats.body.unresolvedLinks, 1);
    assert.equal(stats.body.orphanNotes, 1);
    assert.deepEqual(stats.body.topBacklinked[0], { path: 'B.md', count: 2 });

    const tagTraverse = await req({ method: 'POST', url: '/graph/query', headers: { ...JSON_HEADERS, body: { mode: 'tag-traverse', tag: '#project/x' } } });
    assert.deepEqual(tagTraverse.body.notes, ['C.md']);
    assert.deepEqual(tagTraverse.body.edges, []);

    const broken = await req({ url: '/graph/broken-links' });
    assert.deepEqual(broken.body.items, [{ source: 'C.md', target: 'missing' }]);
    assert.equal(broken.body.total, 1);

    const badMode = await req({ method: 'POST', url: '/graph/query', headers: { ...JSON_HEADERS, body: { mode: 'nope' } } });
    assert.equal(badMode.body.errorCode, 40091);
    const missingNote = await req({ method: 'POST', url: '/graph/query', headers: { ...JSON_HEADERS, body: { mode: 'neighbors', path: 'nope.md' } } });
    assert.equal(missingNote.status, 404);
    assert.equal(missingNote.body.errorCode, 40400);
  });
});

test('canvas ops: write/read/validate, invalid JSON does not overwrite', async () => {
  const dir = makeTmp();
  const plugin = makePlugin({ vaults: { vault: dir } });
  await withServer(plugin, async (req) => {
    const doc = { nodes: [{ id: 'n1', type: 'text', text: 'hello', x: 0, y: 0, width: 10, height: 10 }], edges: [] };
    const write = await req({ method: 'PUT', url: '/canvas?path=board.canvas', headers: JSON_HEADERS, body: doc });
    assert.equal(write.status, 200);
    assert.equal(write.body.ok, true);
    assert.equal(write.body.version.length, 6);
    const read = await req({ url: '/canvas?path=board.canvas' });
    assert.equal(read.body.content, `${JSON.stringify(doc, null, 2)}\n`);
    assert.equal(read.body.path, 'board.canvas');

    // invalid JSON is rejected and keeps old content
    const bad = await req({ method: 'PUT', url: '/canvas?path=board.canvas', headers: { 'Content-Type': 'text/plain', body: '{not json' } });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.errorCode, 40094);
    assert.equal((await req({ url: '/canvas?path=board.canvas' })).body.content, `${JSON.stringify(doc, null, 2)}\n`);

    const wrongExt = await req({ method: 'PUT', url: '/canvas?path=board.md', headers: JSON_HEADERS, body: doc });
    assert.equal(wrongExt.body.errorCode, 40091);

    const valid = await req({ method: 'POST', url: '/canvas/validate', headers: JSON_HEADERS, body: { path: 'board.canvas' } });
    assert.equal(valid.body.valid, true);
    assert.equal(valid.body.nodeCount, 1);
    assert.equal(valid.body.edgeCount, 0);
    const invalid = await req({ method: 'POST', url: '/canvas/validate', headers: JSON_HEADERS, body: { content: { nodes: [{ id: 'n1', type: 'weird' }, { id: 'n1', type: 'text' }], edges: [{ id: 'e1', fromNode: 'n1', toNode: 'missing', fromSide: 'up' }] } } });
    assert.equal(invalid.body.valid, false);
    assert.equal(invalid.body.warnings.some((w) => w.code === 'unknown_node_type'), true);
    assert.equal(invalid.body.errors.some((e) => e.code === 'duplicate_node_id'), true);
    assert.equal(invalid.body.errors.some((e) => e.code === 'missing_edge_endpoint'), true);
    assert.equal(invalid.body.errors.some((e) => e.code === 'invalid_edge_side'), true);
    const badContent = await req({ method: 'POST', url: '/canvas/validate', headers: JSON_HEADERS, body: { content: '{oops' } });
    assert.equal(badContent.body.errorCode, 40094);
  });
});

test('base ops: list/read/create/validate/query/export (YAML + bridge)', async () => {
  const dir = makeTmp();
  const rpc = makeRpc({
    online: true,
    handlers: {
      'bases.query': async ({ path: p, view, limit, offset }) => ({
        columns: [{ key: 'file.name', label: 'Name' }, { key: 'status' }],
        rows: [{ 'file.name': 'a.md', status: 'draft' }, { 'file.name': 'b.md', status: 'done' }].slice(offset, offset + limit),
        total: 2,
        view,
        path: p,
      }),
    },
  });
  const plugin = makePlugin({ vaults: { vault: dir }, rpc });
  const yaml = [
    'filters:',
    '  and:',
    '    - file.hasTag("book")',
    'views:',
    '  - type: table',
    '    name: Table',
    '    order:',
    '      - file.name',
    '      - status',
    '      - ghost',
    '    sort:',
    '      - property: status',
    '        direction: ASC',
  ].join('\n');
  await withServer(plugin, async (req) => {
    await req({ method: 'PUT', url: '/vault/a.md', headers: { 'Content-Type': 'text/markdown', body: '---\nstatus: draft\n---\nA\n' } });
    await req({ method: 'PUT', url: '/vault/b.md', headers: { 'Content-Type': 'text/markdown', body: '---\nstatus: done\n---\nB\n' } });

    const created = await req({ method: 'POST', url: '/bases', headers: JSON_HEADERS, body: { path: 'lib.base', content: yaml } });
    assert.equal(created.status, 201);
    assert.equal(created.body.created, true);
    assert.deepEqual(created.body.views, [{ name: 'Table', type: 'table' }]);
    assert.ok(created.body.warnings.some((w) => w.code === 'unknown_property' && w.property === 'ghost'));
    const conflict = await req({ method: 'POST', url: '/bases', headers: JSON_HEADERS, body: { path: 'lib.base', content: yaml } });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.errorCode, 40920);
    const badYaml = await req({ method: 'POST', url: '/bases', headers: JSON_HEADERS, body: { path: 'bad.base', content: 'views:\n  - type: table\n\tbroken: x\n' } });
    assert.equal(badYaml.status, 400);
    assert.equal(badYaml.body.errorCode, 40095);
    assert.equal(fs.existsSync(path.join(dir, 'bad.base')), false);

    const list = await req({ url: '/bases' });
    assert.equal(list.body.total, 1);
    assert.equal(list.body.items[0].path, 'lib.base');
    assert.equal(list.body.items[0].name, 'lib.base');
    assert.deepEqual(list.body.items[0].views, [{ name: 'Table', type: 'table' }]);
    assert.equal(list.body.items[0].valid, true);

    const read = await req({ url: '/base?path=lib.base' });
    assert.equal(read.body.valid, true);
    assert.equal(read.body.raw, yaml);
    assert.equal(read.body.parsed.views[0].name, 'Table');
    assert.deepEqual(read.body.views, [{ name: 'Table', type: 'table' }]);

    const validate = await req({ method: 'POST', url: '/base/validate', headers: JSON_HEADERS, body: { content: yaml } });
    assert.equal(validate.body.valid, true);
    assert.ok(validate.body.warnings.some((w) => w.property === 'ghost'));
    const invalid = await req({ method: 'POST', url: '/base/validate', headers: JSON_HEADERS, body: { content: 'a: [unclosed' } });
    assert.equal(invalid.body.valid, false);
    assert.equal(invalid.body.errors[0].code, 'invalid_yaml');

    const query = await req({ method: 'POST', url: '/base/query?path=lib.base', headers: JSON_HEADERS, body: {} });
    assert.equal(query.status, 200);
    assert.equal(query.body.view, 'Table');
    assert.equal(query.body.rows.length, 2);
    assert.equal(query.body.total, 2);
    assert.equal(query.body.hasMore, false);
    const queryPaged = await req({ method: 'POST', url: '/base/query?path=lib.base', headers: JSON_HEADERS, body: { limit: 1 } });
    assert.equal(queryPaged.body.rows.length, 1);
    assert.equal(queryPaged.body.hasMore, true);
    const noView = await req({ method: 'POST', url: '/base/query?path=lib.base', headers: JSON_HEADERS, body: { view: 'Nope' } });
    assert.equal(noView.status, 404);
    assert.equal(noView.body.errorCode, 40400);

    const csv = await req({ url: '/base/export?path=lib.base&format=csv' });
    assert.equal(csv.status, 200);
    assert.equal(csv.headers['content-type'], 'text/csv; charset=utf-8');
    assert.match(csv.headers['content-disposition'], /filename="lib\.csv"/);
    assert.equal(csv.raw.toString(), 'Name,status\na.md,draft\nb.md,done\n');
    const jsonExp = await req({ url: '/base/export?path=lib.base&format=json' });
    assert.equal(jsonExp.body.rows.length, 2);
    assert.equal(jsonExp.body.view, 'Table');
    assert.equal(jsonExp.body.truncated, false);
    const md = await req({ url: '/base/export?path=lib.base&format=markdown' });
    assert.equal(md.headers['content-type'], 'text/markdown');
    assert.match(md.raw.toString(), /\| Name \| status \|/);
  });
});

test('dataview adapter: detect/query via bridge, capability availability, errors mapped', async () => {
  const dir = makeTmp();
  const rpc = makeRpc({
    online: true,
    handlers: {
      'adapter.invoke': async ({ adapterId, op, args }) => {
        assert.equal(adapterId, 'dataview');
        if (op === 'detect') return { installed: true, enabled: true, hasApi: true, version: '0.5.50' };
        if (op === 'query') return { type: 'table', headers: ['File', 'Status'], rows: [['a.md', 'draft'], ['b.md', 'done']] };
        return { __error: { message: 'unknown', statusCode: 500 } };
      },
    },
  });
  const plugin = makePlugin({ vaults: { vault: dir }, rpc });
  await withServer(plugin, async (req) => {
    const detect = await req({ url: '/dataview' });
    assert.deepEqual(detect.body, { plugin: 'dataview', installed: true, enabled: true, hasApi: true, version: '0.5.50' });
    const q = await req({ method: 'POST', url: '/dataview/query', headers: JSON_HEADERS, body: { query: 'TABLE file.name FROM "notes"' } });
    assert.equal(q.status, 200);
    assert.equal(q.body.format, 'json');
    assert.equal(q.body.type, 'table');
    assert.equal(q.body.rowCount, 2);
    assert.deepEqual(q.body.rows[0], ['a.md', 'draft']);
    const table = await req({ method: 'POST', url: '/dataview/query', headers: JSON_HEADERS, body: { query: 'TABLE x', format: 'table' } });
    assert.match(table.body.content, /\| File \| Status \|/);
    assert.match(table.body.content, /\| a\.md \| draft \|/);
    const list = await req({ method: 'POST', url: '/dataview/query', headers: JSON_HEADERS, body: { query: 'LIST', format: 'list' } });
    assert.equal(list.body.format, 'list');
    const empty = await req({ method: 'POST', url: '/dataview/query', headers: JSON_HEADERS, body: { query: '' } });
    assert.equal(empty.body.errorCode, 40091);
    const cap = await req({ url: '/capabilities' });
    assert.equal(cap.body.adapters[0].available, true);
    assert.equal(cap.body.adapters[0].operations.length, 2);
  });

  const notInstalled = makeRpc({ online: true, handlers: { 'adapter.invoke': async () => ({ __error: { message: '[PLUGIN_NOT_INSTALLED] dataview is not installed', statusCode: 503 } }) } });
  const plugin2 = makePlugin({ vaults: { vault: dir }, rpc: notInstalled });
  await withServer(plugin2, async (req) => {
    const detect = await req({ url: '/dataview' });
    assert.equal(detect.status, 503);
    assert.equal(detect.body.errorCode, 50304);
    const cap = await req({ url: '/capabilities' });
    assert.equal(cap.body.adapters[0].available, false);
    assert.equal(cap.body.adapters[0].unavailableReason, 'plugin_not_installed');
    const q = await req({ method: 'POST', url: '/dataview/query', headers: JSON_HEADERS, body: { query: 'TABLE x' } });
    assert.equal(q.body.errorCode, 50304);
  });
  const invalidDql = makeRpc({ online: true, handlers: { 'adapter.invoke': async () => ({ __error: { message: '[INVALID_DQL] bad syntax', statusCode: 400 } }) } });
  const plugin3 = makePlugin({ vaults: { vault: dir }, rpc: invalidDql });
  await withServer(plugin3, async (req) => {
    const q = await req({ method: 'POST', url: '/dataview/query', headers: JSON_HEADERS, body: { query: 'TABLE ???' } });
    assert.equal(q.status, 400);
    assert.equal(q.body.errorCode, 40091);
    assert.equal(q.body.details.reason, 'invalid_dql');
  });
});

test('trash ops: list/find/restore (conflict + overwrite)/export', async () => {
  const dir = makeTmp();
  const plugin = makePlugin({ vaults: { vault: dir } });
  await withServer(plugin, async (req) => {
    await req({ method: 'PUT', url: '/vault/notes/a.md', headers: { 'Content-Type': 'text/markdown', body: 'v1\n' } });
    await req({ method: 'DELETE', url: '/vault/notes/a.md' });
    await req({ method: 'PUT', url: '/vault/notes/a.md', headers: { 'Content-Type': 'text/markdown', body: 'v2\n' } });
    await req({ method: 'DELETE', url: '/vault/notes/a.md' });
    assert.equal(fs.existsSync(path.join(dir, '.trash', 'notes', 'a.md')), true);
    assert.equal(fs.existsSync(path.join(dir, '.trash', 'notes', 'a 1.md')), true);

    const list = await req({ url: '/trash' });
    assert.equal(list.body.total, 3);
    assert.deepEqual(list.body.items.map((i) => i.trashPath), ['.trash/notes', '.trash/notes/a 1.md', '.trash/notes/a.md']);
    assert.equal(list.body.items[0].type, 'folder');
    assert.deepEqual(list.body.items.slice(1).map((i) => i.originalPath), ['notes/a.md', 'notes/a.md']);

    const found = await req({ url: '/trash/find?path=notes/a.md' });
    assert.equal(found.body.total, 2);

    // restore original name while destination exists -> 409 unless overwrite
    await req({ method: 'PUT', url: '/vault/notes/a.md', headers: { 'Content-Type': 'text/markdown', body: 'v3\n' } });
    const conflict = await req({ method: 'POST', url: '/trash/restore', headers: JSON_HEADERS, body: { trashPath: '.trash/notes/a.md' } });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.errorCode, 40920);
    const restored = await req({ method: 'POST', url: '/trash/restore', headers: JSON_HEADERS, body: { trashPath: '.trash/notes/a.md', overwrite: true } });
    assert.equal(restored.status, 200);
    assert.equal(restored.body.restoredTo, 'notes/a.md');
    assert.equal(restored.body.displacedTo, '.trash/notes/a 2.md');
    assert.equal(fs.readFileSync(path.join(dir, 'notes', 'a.md'), 'utf8'), 'v1\n');

    const explicit = await req({ method: 'POST', url: '/trash/restore', headers: JSON_HEADERS, body: { trashPath: '.trash/notes/a 1.md', destination: 'notes/b.md' } });
    assert.equal(explicit.body.restoredTo, 'notes/b.md');
    assert.equal(fs.readFileSync(path.join(dir, 'notes', 'b.md'), 'utf8'), 'v2\n');

    const exported = await req({ url: '/trash/export' });
    assert.equal(exported.status, 200);
    assert.match(exported.headers['content-disposition'], /filename="trash-vault\.json"/);
    assert.equal(exported.body.format, 'json');
    assert.equal(exported.body.vault, 'vault');
    assert.ok(exported.body.exportedAt);
    assert.equal(exported.body.total, 2);
    assert.equal(exported.body.items.some((i) => i.trashPath === '.trash/notes/a 2.md'), true);

    const badTrashPath = await req({ method: 'POST', url: '/trash/restore', headers: JSON_HEADERS, body: { trashPath: 'notes/a.md' } });
    assert.ok([400, 403].includes(badTrashPath.status));
  });
});

test('audit.read REST: filters + jsonl export + validation', async () => {
  const dir = makeTmp();
  const plugin = makePlugin({ vaults: { vault: dir } });
  await withServer(plugin, async (req) => {
    await req({ method: 'PUT', url: '/vault/a.md', headers: { 'Content-Type': 'text/markdown', body: 'x' }, headers: {} });
    const json = await req({ url: '/audit?op=note.write' });
    assert.equal(json.status, 200);
    assert.ok(json.body.total >= 2);
    assert.equal(json.body.items.every((i) => i.op === 'note.write'), true);
    assert.ok(json.body.items[0].ts >= json.body.items[json.body.items.length - 1].ts);
    const nd = await req({ url: '/audit?format=jsonl&limit=1' });
    assert.equal(nd.headers['content-type'], 'application/x-ndjson');
    assert.equal(nd.raw.toString().trim().split('\n').length, 1);
    assert.equal(nd.headers['x-total-count'] >= '2', true);
    const bad = await req({ url: '/audit?phase=bogus' });
    assert.equal(bad.body.errorCode, 40091);
  });
});
