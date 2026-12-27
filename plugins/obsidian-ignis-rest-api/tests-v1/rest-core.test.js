'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makePlugin, makeTmp, makeFakeAdmin, makeRpc, withServer } = require('./helpers/harness');

function setup(opts = {}) {
  const dir = opts.dir || makeTmp();
  const admin = opts.admin || makeFakeAdmin();
  const rpc = opts.rpc || makeRpc({ online: false });
  const plugin = opts.pluginConfig ? makePlugin({ vaults: { vault: dir }, admin, rpc, config: opts.pluginConfig }) : makePlugin({ vaults: { vault: dir }, admin, rpc });
  return { dir, admin, rpc, plugin };
}

test('auth: bearer required (40101), request id echo, CORS preflight, privacy of root', async () => {
  const { plugin } = setup();
  await withServer(plugin, async (req) => {
    const pre = await req({ method: 'OPTIONS', url: '/vaults', authenticated: false });
    assert.equal(pre.status, 204);
    assert.match(pre.headers['access-control-allow-headers'], /Allow-Broken-Links/);
    assert.match(pre.headers['access-control-allow-headers'], /X-Request-Id/);

    const denied = await req({ url: '/vaults', apiKey: 'wrong' });
    assert.equal(denied.status, 401);
    assert.equal(denied.body.errorCode, 40101);
    assert.ok(denied.body.requestId);
    assert.equal(denied.headers['x-request-id'], denied.body.requestId);

    const uid = await req({ url: '/vaults', headers: { 'X-Request-Id': 'req-12345678' } });
    assert.equal(uid.status, 200);
    assert.equal(uid.headers['x-request-id'], 'req-12345678');
    assert.deepEqual(uid.body, { vaults: ['vault'], defaultVault: null });

    const root = await req({ url: '/', authenticated: false });
    assert.equal(root.body.authenticated, false);
    assert.equal('enabledVaults' in root.body, false);
  });
});

test('vault ops: list/info/create/rename/refresh/export/delete via admin adapter', async () => {
  const { dir, admin, plugin } = setup();
  fs.writeFileSync(path.join(dir, 'a.md'), '# A');
  fs.mkdirSync(path.join(dir, 'sub'));
  fs.writeFileSync(path.join(dir, 'sub', 'b.png'), Buffer.alloc(10));
  fs.mkdirSync(path.join(dir, '.obsidian'));
  fs.writeFileSync(path.join(dir, '.obsidian', 'app.json'), '{}');
  await withServer(plugin, async (req) => {
    const info = await req({ url: '/vaults/vault' });
    assert.equal(info.status, 200);
    assert.equal(info.body.id, 'vault');
    assert.equal(info.body.enabled, true);
    assert.deepEqual(info.body.stats, { files: 2, markdownFiles: 1, attachments: 1, folders: 1, totalBytes: 13 });
    assert.equal('path' in info.body, false);
    assert.equal(info.body.capabilities.extensionCount, 0);

    const created = await req({ method: 'POST', url: '/vaults', headers: { 'Content-Type': 'application/json' }, body: { name: 'demo-2026' } });
    assert.equal(created.status, 201);
    assert.equal(created.body.ok, true);
    assert.equal(created.headers.location, '/api/ext/local-rest-api/vaults/demo-2026');

    for (const bad of ['../x', '.hidden', 'CON', 'a/b']) {
      const res = await req({ method: 'POST', url: '/vaults', headers: { 'Content-Type': 'application/json' }, body: { name: bad } });
      assert.equal(res.status, 400, bad);
      assert.equal(res.body.errorCode, 40096, bad);
      assert.equal(res.body.details.kind, 'vault_name');
    }

    const renamed = await req({ method: 'POST', url: '/vaults/vault/rename', headers: { 'Content-Type': 'application/json' }, body: { name: 'vault2' } });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.renamed, true);
    assert.equal(renamed.body.id, 'vault2');

    const same = await req({ method: 'POST', url: '/vaults/vault/rename', headers: { 'Content-Type': 'application/json' }, body: { name: 'vault' } });
    assert.equal(same.body.renamed, false);

    const refreshed = await req({ method: 'POST', url: '/vaults/vault/refresh' });
    assert.equal(refreshed.status, 200);
    assert.deepEqual(refreshed.body, { ok: true, reconciled: true, drifted: false });
    const hot = await req({ method: 'POST', url: '/vaults/vault/refresh' });
    assert.equal(hot.status, 429);
    assert.equal(hot.body.errorCode, 42900);
    assert.ok(Number(hot.headers['retry-after']) >= 1);
    assert.ok(hot.body.details.retryAfterMs > 0);

    const zip = await req({ url: '/vaults/vault/export' });
    assert.equal(zip.status, 200);
    assert.equal(zip.headers['content-type'], 'application/zip');
    assert.match(zip.headers['content-disposition'], /filename="vault\.zip"/);
    assert.ok(zip.raw.toString().startsWith('PK-zip:vault:'));

    const delDisabled = await req({ method: 'DELETE', url: '/vaults/vault?confirm=vault' });
    assert.equal(delDisabled.status, 403);
    assert.equal(delDisabled.body.errorCode, 40303);
    assert.equal(admin.calls.some((c) => c[0] === 'vaultRemove'), false);
  });
});

test('vault delete with allowVaultDelete requires exact confirm', async () => {
  const { dir } = setup();
  const admin = makeFakeAdmin();
  const plugin = makePlugin({ vaults: { vault: dir }, admin, config: { allowVaultDelete: true } });
  await withServer(plugin, async (req) => {
    const missing = await req({ method: 'DELETE', url: '/vaults/vault' });
    assert.equal(missing.body.errorCode, 40092);
    const wrong = await req({ method: 'DELETE', url: '/vaults/vault?confirm=nope' });
    assert.equal(wrong.body.errorCode, 40093);
    assert.equal('confirm' in (wrong.body.details || {}), false);
    const ok = await req({ method: 'DELETE', url: '/vaults/vault?confirm=vault' });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body, { ok: true });
    assert.equal(admin.calls.some((c) => c[0] === 'vaultRemove'), true);
  });
});

test('folder ops: create/list/tree/stat/move with offline link rewrite/copy/delete/export', async () => {
  const { dir, plugin } = setup();
  await withServer(plugin, async (req) => {
    const j = (body) => ({ 'Content-Type': 'application/json', body });
    const created = await req({ method: 'POST', url: '/folders', headers: j({ path: 'Projects/2026/Q1' }) });
    assert.equal(created.status, 201);
    assert.deepEqual(created.body, { ok: true, path: 'Projects/2026/Q1', created: true });
    const again = await req({ method: 'POST', url: '/folders', headers: j({ path: 'Projects/2026/Q1' }) });
    assert.equal(again.status, 200);
    assert.equal(again.body.created, false);
    fs.writeFileSync(path.join(dir, 'Projects', 'blocker.md'), 'x');
    const conflict = await req({ method: 'POST', url: '/folders', headers: j({ path: 'Projects/blocker.md' }) });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.errorCode, 40920);

    const badPath = await req({ method: 'POST', url: '/folders', headers: j({ path: '../escape' }) });
    assert.equal(badPath.body.errorCode, 40021);

    await req({ method: 'PUT', url: '/vault/Projects/2026/a.md', headers: { 'Content-Type': 'text/markdown', body: '# A\n' } });
    await req({ method: 'PUT', url: '/vault/Projects/2026/b.md', headers: { 'Content-Type': 'text/markdown', body: 'link [[a]]\n' } });
    await req({ method: 'PUT', url: '/vault/Projects/2026/Q1/deep.md', headers: { 'Content-Type': 'text/markdown', body: 'deep\n' } });
    await req({ method: 'PUT', url: '/vault/index.md', headers: { 'Content-Type': 'text/markdown', body: 'See [[Projects/2026/a|the note]] and [[Projects/2026/a#Heading|H]]\n' } });

    const list = await req({ url: '/vault/Projects' });
    assert.equal(list.status, 200);
    assert.deepEqual(list.body, { files: ['2026/', 'blocker.md'] });
    assert.equal(list.headers['x-total-count'], '2');

    const rootList = await req({ url: '/vault/' });
    assert.equal(rootList.status, 200);
    assert.ok(rootList.body.files.includes('index.md'));

    const tree = await req({ url: '/folders/tree?path=Projects&depth=2' });
    assert.equal(tree.status, 200);
    const paths = tree.body.items.map((i) => i.path);
    assert.ok(paths.includes('Projects/2026/a.md'));
    assert.equal(tree.body.total, paths.length);
    assert.equal(tree.body.truncated, true);

    const stat = await req({ url: '/folders/stat?path=Projects/2026/a.md' });
    assert.equal(stat.body.type, 'file');
    assert.ok(stat.body.size > 0);
    const missingStat = await req({ url: '/folders/stat?path=nope' });
    assert.equal(missingStat.status, 404);
    assert.equal(missingStat.body.errorCode, 40400);

    // folder move offline: moves subtree and rewrites external references
    const moved = await req({ method: 'POST', url: '/folders/move', headers: j({ path: 'Projects/2026', destination: 'Projects/2026-archive' }) });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.ok, true);
    assert.equal(moved.body.newPath, 'Projects/2026-archive');
    assert.ok(moved.body.linksRewritten >= 2);
    assert.equal(fs.existsSync(path.join(dir, 'Projects', '2026')), false);
    assert.equal(fs.existsSync(path.join(dir, 'Projects', '2026-archive', 'a.md')), true);
    const indexText = fs.readFileSync(path.join(dir, 'index.md'), 'utf8');
    assert.match(indexText, /\[\[Projects\/2026-archive\/a\|the note\]\]/);
    assert.match(indexText, /\[\[Projects\/2026-archive\/a#Heading\|H\]\]/);

    // conflict and overwrite
    await req({ method: 'POST', url: '/folders', headers: j({ path: 'Other' }) });
    const conflictMove = await req({ method: 'POST', url: '/folders/move', headers: j({ path: 'Other', destination: 'Projects' }) });
    assert.equal(conflictMove.status, 409);
    assert.equal(conflictMove.body.errorCode, 40920);

    // copy
    const copied = await req({ method: 'POST', url: '/folders/copy', headers: j({ path: 'Projects/2026-archive', destination: 'Copy' }) });
    assert.equal(copied.status, 200);
    assert.equal(copied.body.filesCopied, 3);
    assert.equal(fs.existsSync(path.join(dir, 'Copy', 'a.md')), true);

    // delete: non-empty without recursive -> 40921; recursive -> trash; permanent -> confirm
    const nonEmpty = await req({ method: 'DELETE', url: '/folders?path=Copy' });
    assert.equal(nonEmpty.status, 409);
    assert.equal(nonEmpty.body.errorCode, 40921);
    assert.equal(fs.existsSync(path.join(dir, 'Copy')), true);
    const trashed = await req({ method: 'DELETE', url: '/folders?path=Copy&recursive=true' });
    assert.equal(trashed.status, 200);
    assert.equal(trashed.body.deleted, 'trash');
    assert.equal(trashed.body.trashedTo, '.trash/Copy');
    assert.equal(fs.existsSync(path.join(dir, 'Copy')), false);

    await req({ method: 'POST', url: '/folders', headers: j({ path: 'Empty' }) });
    const permMissing = await req({ method: 'DELETE', url: '/folders?path=Empty&recursive=true&permanent=true' });
    assert.equal(permMissing.body.errorCode, 40092);
    const perm = await req({ method: 'DELETE', url: '/folders?path=Empty&recursive=true&permanent=true&confirm=Empty' });
    assert.equal(perm.status, 200);
    assert.equal(perm.body.deleted, 'permanent');
    assert.equal(fs.existsSync(path.join(dir, 'Empty')), false);

    const exported = await req({ url: '/folders/export?path=Projects' });
    assert.equal(exported.status, 200);
    assert.equal(exported.headers['content-type'], 'application/zip');
    assert.match(exported.headers['content-disposition'], /filename="Projects\.zip"/);
  });
});

test('note ops: write/read variants/append/patch/ifMatch/targeted/move/copy/delete', async () => {
  const { dir, plugin } = setup();
  await withServer(plugin, async (req) => {
    const put = await req({ method: 'PUT', url: '/vault/notes/a.md', headers: { 'Content-Type': 'text/markdown', body: '# Title\n\nbody\n' } });
    assert.equal(put.status, 204);
    assert.equal(put.headers['content-location'], '/api/ext/local-rest-api/vault/notes/a.md');

    const raw = await req({ url: '/vault/notes/a.md' });
    assert.equal(raw.status, 200);
    assert.equal(raw.headers['content-type'], 'text/markdown');
    assert.equal(raw.raw.toString(), '# Title\n\nbody\n');

    const meta = await req({ url: '/vault/notes/a.md', headers: { Accept: 'application/vnd.olrapi.note+json' } });
    assert.equal(meta.status, 200);
    assert.equal(meta.body.path, 'notes/a.md');
    assert.equal(meta.body.content, '# Title\n\nbody\n');
    assert.ok(Array.isArray(meta.body.backlinks));

    const map = await req({ url: '/vault/notes/a.md', headers: { Accept: 'application/vnd.olrapi.document-map+json' } });
    assert.equal(map.status, 200);
    assert.equal(map.body.version.length, 6);
    assert.deepEqual(Object.keys(map.body.headings), ['Title']);

    const target = await req({ url: '/vault/notes/a.md/heading/Title' });
    assert.equal(target.status, 200);
    assert.match(target.raw.toString(), /body/);

    const missing = await req({ url: '/vault/none.md' });
    assert.equal(missing.status, 404);
    assert.equal(missing.body.errorCode, 40400);

    // invalid YAML frontmatter is rejected and the file stays untouched
    const orig = fs.readFileSync(path.join(dir, 'notes', 'a.md'), 'utf8');
    const badYaml = await req({ method: 'PUT', url: '/vault/notes/a.md', headers: { 'Content-Type': 'text/markdown', body: '---\nnot yaml at all\n---\n# X\n' } });
    assert.equal(badYaml.status, 400);
    assert.equal(badYaml.body.errorCode, 40005);
    assert.equal(fs.readFileSync(path.join(dir, 'notes', 'a.md'), 'utf8'), orig);

    // append
    const app = await req({ method: 'POST', url: '/vault/notes/a.md', headers: { 'Content-Type': 'text/markdown', body: 'appended' } });
    assert.equal(app.status, 204);
    assert.equal(fs.readFileSync(path.join(dir, 'notes', 'a.md'), 'utf8'), '# Title\n\nbody\nappended');
    const nonText = await req({ method: 'POST', url: '/vault/notes/a.md', headers: { 'Content-Type': 'application/octet-stream', body: 'x' } });
    assert.equal(nonText.body.errorCode, 40010);

    // structured patch v2 + ifMatch 409/40930 keeps file unchanged
    const map2 = await req({ url: '/vault/notes/a.md', headers: { Accept: 'application/vnd.olrapi.document-map+json' } });
    const stale = await req({ method: 'PATCH', url: '/vault/notes/a.md', headers: { 'Content-Type': 'application/vnd.olrapi.patch-instruction+json', body: { targetType: 'heading', target: ['Title'], operation: 'replace', content: 'new body\n', ifMatch: '000000' } } });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.errorCode, 40930);
    assert.equal(stale.body.details.actual, map2.body.version);
    assert.match(fs.readFileSync(path.join(dir, 'notes', 'a.md'), 'utf8'), /body/);
    const patched = await req({ method: 'PATCH', url: '/vault/notes/a.md', headers: { 'Content-Type': 'application/vnd.olrapi.patch-instruction+json', body: { targetType: 'heading', target: ['Title'], operation: 'replace', content: 'new body\n', ifMatch: map2.body.version } } });
    assert.equal(patched.status, 200);
    assert.match(patched.raw.toString(), /new body/);

    // targeted PUT via URL target
    const targeted = await req({ method: 'PUT', url: '/vault/notes/a.md/heading/Title', headers: { 'Content-Type': 'text/markdown', body: 'targeted body\n' } });
    assert.equal(targeted.status, 200);
    assert.match(targeted.raw.toString(), /targeted body/);

    // patch on whitelisted .obsidian config is rejected 40091
    await req({ method: 'PUT', url: '/vault/.obsidian/types.json', headers: { 'Content-Type': 'application/json', body: { types: {} } } });
    const cfgPatch = await req({ method: 'PATCH', url: '/vault/.obsidian/types.json', headers: { 'Content-Type': 'application/vnd.olrapi.patch-instruction+json', body: { targetType: 'heading', target: ['x'], operation: 'replace', content: 'y' } } });
    assert.equal(cfgPatch.status, 400);
    assert.equal(cfgPatch.body.errorCode, 40091);
    assert.equal(cfgPatch.body.details.reason, 'patch_not_supported_for_obsidian_config');

    // MOVE with link rewriting offline; conflict without Allow-Overwrite
    await req({ method: 'PUT', url: '/vault/notes/ref.md', headers: { 'Content-Type': 'text/markdown', body: 'see [[a]]\n' } });
    await req({ method: 'PUT', url: '/vault/notes/linker.md', headers: { 'Content-Type': 'text/markdown', body: 'to [[notes/ref|ref]]\n' } });
    const conflict = await req({ method: 'MOVE', url: '/vault/notes/ref.md', headers: { Destination: 'notes/a.md' } });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.errorCode, 40920);
    const moved = await req({ method: 'MOVE', url: '/vault/notes/ref.md', headers: { Destination: 'archive/ref.md' } });
    assert.equal(moved.status, 204);
    assert.equal(moved.headers['content-location'], '/api/ext/local-rest-api/vault/archive/ref.md');
    assert.equal(moved.headers['x-links-rewritten'], '1');
    assert.match(fs.readFileSync(path.join(dir, 'notes', 'linker.md'), 'utf8'), /\[\[\.\.\/archive\/ref\|ref\]\]/);
    assert.equal(fs.existsSync(path.join(dir, 'notes', 'ref.md')), false);

    // COPY
    const copied = await req({ method: 'COPY', url: '/vault/archive/ref.md', headers: { Destination: 'archive/ref-copy.md' } });
    assert.equal(copied.status, 204);
    assert.equal(fs.existsSync(path.join(dir, 'archive', 'ref-copy.md')), true);

    // DELETE default -> trash; permanent needs confirm
    const del = await req({ method: 'DELETE', url: '/vault/archive/ref-copy.md' });
    assert.equal(del.status, 204);
    assert.equal(fs.existsSync(path.join(dir, 'archive', 'ref-copy.md')), false);
    assert.equal(fs.existsSync(path.join(dir, '.trash', 'archive', 'ref-copy.md')), true);
    const permNo = await req({ method: 'DELETE', url: '/vault/archive/ref.md?permanent=true' });
    assert.equal(permNo.body.errorCode, 40092);
    const permYes = await req({ method: 'DELETE', url: '/vault/archive/ref.md?permanent=true&confirm=archive/ref.md' });
    assert.equal(permYes.status, 204);
    assert.equal(fs.existsSync(path.join(dir, '.trash', 'archive', 'ref.md')), false);
  });
});

test('attachment ops: binary read/write (hash), search, MCP limit handled at MCP layer', async () => {
  const { dir, plugin } = setup();
  await withServer(plugin, async (req) => {
    const bytes = Buffer.from([0, 1, 2, 3, 250, 251, 252]);
    const put = await req({ method: 'PUT', url: '/vault/media/pic.png', headers: { 'Content-Type': 'application/octet-stream', body: bytes } });
    assert.equal(put.status, 204);
    assert.deepEqual(fs.readFileSync(path.join(dir, 'media', 'pic.png')), bytes);
    const got = await req({ url: '/vault/media/pic.png' });
    assert.equal(got.headers['content-type'], 'image/png');
    assert.deepEqual(got.raw, bytes);
    const head = await req({ method: 'HEAD', url: '/vault/media/pic.png' });
    assert.equal(head.status, 200);
    assert.equal(head.headers['content-length'], String(bytes.length));
    assert.equal(head.raw, null);

    const found = await req({ method: 'POST', url: '/search/files', headers: { 'Content-Type': 'application/json', body: { query: 'pic', extensions: ['png'] } } });
    assert.equal(found.status, 200);
    assert.equal(found.body.items.length, 1);
    assert.equal(found.body.items[0].path, 'media/pic.png');
    assert.equal(found.body.items[0].ext, 'png');
  });
});

test('search: simple with pathPrefix, structured JsonLogic, pagination headers', async () => {
  const { plugin } = setup();
  await withServer(plugin, async (req) => {
    const j = (body) => ({ 'Content-Type': 'application/json', body });
    await req({ method: 'PUT', url: '/vault/notes/alpha/one.md', headers: { 'Content-Type': 'text/markdown', body: '---\nstatus: draft\n---\nneedle here\n' } });
    await req({ method: 'PUT', url: '/vault/notes/beta/two.md', headers: { 'Content-Type': 'text/markdown', body: '---\nstatus: done\n---\nneedle too\n' } });
    await req({ method: 'PUT', url: '/vault/other/three.md', headers: { 'Content-Type': 'text/markdown', body: 'needle three\n' } });

    const all = await req({ method: 'POST', url: '/search/simple/?query=needle' });
    assert.equal(all.status, 200);
    assert.equal(all.body.length, 3);
    assert.equal(all.headers['x-total-count'], '3');
    const prefixed = await req({ method: 'POST', url: '/search/simple/?query=needle&pathPrefix=notes' });
    assert.equal(prefixed.body.length, 2);
    assert.ok(prefixed.body.every((r) => r.filename.startsWith('notes/')));
    const prefixedSlash = await req({ method: 'POST', url: '/search/simple/?query=needle&pathPrefix=notes/' });
    assert.deepEqual(prefixedSlash.body.map((r) => r.filename), prefixed.body.map((r) => r.filename));
    const paged = await req({ method: 'POST', url: '/search/simple/?query=needle&limit=2&offset=0' });
    assert.equal(paged.body.length, 2);
    assert.equal(paged.headers['x-has-more'], 'true');

    const structured = await req({ method: 'POST', url: '/search', headers: { 'Content-Type': 'application/vnd.olrapi.jsonlogic+json', body: { '===': [{ var: 'frontmatter.status' }, 'draft'] } } });
    assert.equal(structured.status, 200);
    assert.deepEqual(structured.body.map((r) => r.filename), ['notes/alpha/one.md']);

    const badCt = await req({ method: 'POST', url: '/search', headers: { 'Content-Type': 'text/plain', body: '{}' } });
    assert.equal(badCt.status, 400);
    assert.equal(badCt.body.errorCode, 40012);
  });
});

test('active alias maps write/read methods to the same ops and gates (readOnly rejects before touching bridge)', async () => {
  const dir = makeTmp();
  fs.writeFileSync(path.join(dir, 'active.md'), '# Active\nbody\n');
  const rpc = makeRpc({
    online: true,
    handlers: {
      'active.getPath': async () => ({ path: 'active.md' }),
      'metadata.file': async ({ path: p, includeContent }) => ({ path: p, tags: [], frontmatter: {}, stat: { ctime: 1, mtime: 2, size: 10 }, content: includeContent === false ? '' : '# Active\nbody\n', links: [], backlinks: [], unresolvedLinks: [] }),
      'file.delete': async ({ path: p, permanent }) => ({ path: p, deleted: true, permanent: !!permanent }),
    },
  });
  const plugin = makePlugin({ vaults: { vault: dir }, rpc });
  await withServer(plugin, async (req) => {
    const read = await req({ url: '/active' });
    assert.equal(read.status, 200);
    assert.equal(read.raw.toString(), '# Active\nbody\n');
    const meta = await req({ url: '/active', headers: { Accept: 'application/vnd.olrapi.note+json' } });
    assert.equal(meta.body.path, 'active.md');
    const put = await req({ method: 'PUT', url: '/active', headers: { 'Content-Type': 'text/markdown', body: '# Active\nchanged\n' } });
    assert.equal(put.status, 204);
    assert.equal(fs.readFileSync(path.join(dir, 'active.md'), 'utf8'), '# Active\nchanged\n');
    const move = await req({ method: 'MOVE', url: '/active', headers: { Destination: 'other.md' } });
    assert.equal(move.status, 405);
    assert.equal(move.body.errorCode, 40500);
    assert.equal(move.body.details.reason, 'active_move_not_supported');
  });

  const ro = makePlugin({ vaults: { vault: dir }, rpc, config: { readOnly: true } });
  const before = rpc.calls.length;
  await withServer(ro, async (req) => {
    const put = await req({ method: 'PUT', url: '/active', headers: { 'Content-Type': 'text/markdown', body: 'nope' } });
    assert.equal(put.status, 403);
    assert.equal(put.body.errorCode, 40301);
  });
  assert.equal(rpc.calls.length, before, 'bridge must not be touched in read-only mode');
});
