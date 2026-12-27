// O3 Note + O4 Attachment runtime acceptance (R-AC-O3*, R-AC-O4*).
import assert from 'node:assert/strict';
import { WORKSPACE, uid, bytesToBase64, sha256Hex, zipEntries } from './harness.mjs';

export const cells = ['O3-R', 'O3-Q', 'O3-W', 'O3-M', 'O3-D', 'O3-E', 'O4-R', 'O4-Q', 'O4-W', 'O4-M', 'O4-D', 'O4-E'];

const NOTE_JSON = 'application/vnd.olrapi.note+json';
const DOCMAP_JSON = 'application/vnd.olrapi.document-map+json';
const JSONLOGIC = 'application/vnd.olrapi.jsonlogic+json';
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function putNote(ctx, rel, content) {
  const res = await ctx.rest('PUT', `/vault/${rel}`, { body: content, headers: { 'Content-Type': 'text/markdown' } });
  ctx.assertStatus(res, 204, `PUT ${rel}`);
  return res;
}

export async function run(ctx) {
  const W = WORKSPACE;
  const vault = ctx.config.qaVault;

  // ---------- O3-R ----------
  await ctx.cell('O3-R', async () => {
    const dir = `${W}/Note-R`;
    const bPath = `${dir}/Linked-B.md`;
    const aPath = `${dir}/A.md`;
    const cPath = `${dir}/C.md`;
    const brokenPath = `${dir}/Broken.md`;
    const bContent = [
      '---',
      'title: B',
      'tags: [qa-acceptance-tag]',
      '---',
      '# Heading B',
      '',
      'Para B text ^block-b',
      '',
      '## Sub',
      '',
      'second para',
      '',
    ].join('\n');
    await putNote(ctx, bPath, bContent);
    await putNote(ctx, aPath, `# A\n\nlinks to [[Linked-B]]\n`);
    await putNote(ctx, cPath, `# C\n\nlinks to [[Linked-B]]\n`);
    await putNote(ctx, brokenPath, '# Broken\n\n[[NoSuchNote-qa-missing]]\n');

    // 1) raw read
    const raw = await ctx.rest('GET', `/vault/${bPath}`);
    ctx.assertOk(raw, 'raw read');
    assert.equal(raw.text, bContent);
    // 2) metadata JSON
    const meta = await ctx.rest('GET', `/vault/${bPath}`, { headers: { Accept: NOTE_JSON } });
    ctx.assertOk(meta, 'metadata read');
    const m = meta.json;
    assert.equal(m.path, bPath);
    assert.deepEqual(m.frontmatter, { title: 'B', tags: ['qa-acceptance-tag'] });
    assert.ok(Array.isArray(m.tags) && m.tags.includes('qa-acceptance-tag'));
    assert.ok(m.stat && typeof m.stat.mtime === 'number');
    assert.equal(m.content, bContent);
    assert.deepEqual([...m.backlinks].sort(), [aPath, cPath].sort());
    assert.ok(Array.isArray(m.links) && Array.isArray(m.unresolvedLinks));
    const aMeta = await ctx.rest('GET', `/vault/${aPath}`, { headers: { Accept: NOTE_JSON } });
    assert.deepEqual(aMeta.json.links, [bPath]);
    const brokenMeta = await ctx.rest('GET', `/vault/${brokenPath}`, { headers: { Accept: NOTE_JSON } });
    assert.ok(brokenMeta.json.unresolvedLinks.some((u) => u.includes('NoSuchNote-qa-missing')), JSON.stringify(brokenMeta.json.unresolvedLinks));
    // 3) document map
    const map = await ctx.rest('GET', `/vault/${bPath}`, { headers: { Accept: DOCMAP_JSON } });
    ctx.assertOk(map, 'document map');
    assert.match(map.json.version, /^[0-9a-f]{6}$/);
    assert.deepEqual(map.json.frontmatterFields, ['title', 'tags']);
    assert.ok(map.json.headings && typeof map.json.headings === 'object');
    assert.ok(map.json.blocks.includes('block-b'), `blocks=${JSON.stringify(map.json.blocks)}`);
    // 4) targeted reads: heading / block / frontmatter
    const h = await ctx.rest('GET', `/vault/${bPath}/heading/Heading%20B`);
    ctx.assertOk(h, 'heading read');
    assert.match(h.text, /second para/);
    const b = await ctx.rest('GET', `/vault/${bPath}/block/block-b`);
    ctx.assertOk(b, 'block read');
    assert.match(b.text, /Para B text/);
    const fm = await ctx.rest('GET', `/vault/${bPath}/frontmatter/title`);
    ctx.assertOk(fm, 'frontmatter read');
    assert.equal(fm.json, 'B');
    const marker = await ctx.rest('GET', `/vault/${bPath}/heading/Heading%20B`, { headers: { 'Target-Scope': 'marker' } });
    ctx.assertOk(marker, 'marker scope');
    assert.equal(marker.text.trim(), 'Heading B', `REST Target-Scope: marker 期望标题文本 \"Heading B\"（与 MCP scope=marker 一致），got ${JSON.stringify(marker.text)}（req=${marker.requestId}）`);
    const markerAndContent = await ctx.rest('GET', `/vault/${bPath}/heading/Heading%20B`, { headers: { 'Target-Scope': 'markerAndContent' } });
    ctx.assertOk(markerAndContent, 'markerAndContent scope');
    assert.ok(markerAndContent.text.includes('Heading B') && markerAndContent.text.includes('second para') && markerAndContent.text.length > marker.text.length, `markerAndContent: ${JSON.stringify(markerAndContent.text).slice(0, 160)}`);
    // 5) MCP vault_read (metadata + target)
    const mcpMeta = await ctx.mcp('vault_read', { path: bPath });
    assert.equal(mcpMeta.isError, false);
    assert.equal(mcpMeta.body.path, bPath);
    assert.deepEqual([...mcpMeta.body.backlinks].sort(), [aPath, cPath].sort());
    const mcpHeading = await ctx.mcp('vault_read', { path: bPath, targetType: 'heading', target: ['Heading B'] });
    assert.equal(mcpHeading.isError, false);
    assert.match(JSON.stringify(mcpHeading.body ?? mcpHeading.raw), /second para/);
    // missing
    const missing = await ctx.rest('GET', `/vault/${dir}/missing.md`);
    ctx.assertError(missing, 404, 40400, 'missing note');
    return {
      evidence: `raw/metadata/document-map/heading+block+frontmatter（Target-Scope content/marker=Heading B/markerAndContent）/MCP vault_read 均符合（req=${meta.requestId}）；B.backlinks=[A,C]、A.links=[B]、Broken.unresolvedLinks 含断链；缺失 → 404/40400`,
    };
  });

  // ---------- O3-Q ----------
  await ctx.cell('O3-Q', async () => {
    const dir = `${W}/Note-Q`;
    const token = `qaquote${uid('t').replace(/-/g, '')}`;
    const draftPath = `${dir}/draft-q.md`;
    const finalPath = `${dir}/final-q.md`;
    const backPath = `${dir}/back-q.md`;
    await putNote(ctx, draftPath, `---\nstatus: draft\n---\n# Draft\n\nThe ${token} quick brown fox.\n`);
    await putNote(ctx, finalPath, `---\nstatus: final\n---\n# Final\n\nnothing here.\n`);
    await putNote(ctx, backPath, '# Back\n\nsee [[draft-q]]\n');
    const simple = await ctx.rest('POST', `/search/simple/?query=${token}`);
    ctx.assertOk(simple, 'search.simple');
    assert.ok(Array.isArray(simple.json) && simple.json.length === 1, JSON.stringify(simple.json).slice(0, 200));
    const hit = simple.json[0];
    assert.equal(hit.filename, draftPath);
    assert.ok(Array.isArray(hit.matches) && hit.matches[0].context.includes(token), JSON.stringify(hit.matches?.[0]));

    const q1s = await ctx.searchStructured({ '==': [{ var: 'frontmatter.status' }, 'draft'] });
    const q1 = q1s.primary;
    ctx.assertOk(q1, 'structured frontmatter search');
    const q1AltNote = q1s.alt ? `；同一规则 application/json → ${JSON.stringify(q1s.alt.json.map((r) => r.filename))}` : '';
    assert.ok(
      q1.json.some((r) => r.filename === draftPath) && !q1.json.some((r) => r.filename === finalPath),
      `JsonLogic(frontmatter) via jsonlogic+json → ${JSON.stringify(q1.json).slice(0, 160)}（req=${q1.requestId}）${q1AltNote}`,
    );

    const q2s = await ctx.searchStructured({ in: [backPath, { var: 'backlinks' }] });
    const q2 = q2s.primary;
    ctx.assertOk(q2, 'structured backlinks search');
    // back-q.md links to draft-q.md ⇒ draft-q.md's backlinks contain back-q.md
    // (backlinks are incoming: see contract §6.1 note.read metadata / O3-R).
    assert.deepEqual(
      q2.json.map((r) => r.filename),
      [draftPath],
      `JsonLogic(backlinks: notes whose backlinks include back-q.md) via jsonlogic+json → ${JSON.stringify(q2.json).slice(0, 160)}（req=${q2.requestId}）`,
    );
    return {
      evidence: `simple 搜索命中带 context（${hit.matches.length} match，req=${simple.requestId}）；JsonLogic frontmatter.status=="draft" → ${draftPath}；backlinks 含 back-q.md → ${draftPath}（back-q.md 链接 draft-q.md）`,
    };
  });

  // ---------- O3-W ----------
  const wPath = `${W}/Note-W/note.md`;
  await ctx.cell('O3-W', async () => {
    // create / overwrite
    await putNote(ctx, wPath, '---\nstatus: old\n---\n# Title\n\nintro\n\n## Section\n\nold section\n');
    let read = await ctx.rest('GET', `/vault/${wPath}`);
    assert.match(read.text, /# Title/);
    await putNote(ctx, wPath, '---\nstatus: old\n---\n# Title\n\nintro\n\n## Section\n\nold section\n');
    // append
    const app = await ctx.rest('POST', `/vault/${wPath}`, { body: 'appended line\n', headers: { 'Content-Type': 'text/markdown' } });
    ctx.assertStatus(app, 204, 'note.append');
    read = await ctx.rest('GET', `/vault/${wPath}`);
    assert.ok(read.text.endsWith('appended line\n'), `append tail: ${read.text.slice(-40)}`);
    // patch: replace heading content
    const p1 = await ctx.rest('PATCH', `/vault/${wPath}`, {
      body: { operation: 'replace', targetType: 'heading', target: ['Title', 'Section'], content: 'new section\n' },
      headers: { 'Content-Type': 'application/json' },
    });
    ctx.assertStatus(p1, 200, 'patch replace');
    assert.match(p1.text, /new section/);
    // patch: prepend / append inside heading
    await ctx.rest('PATCH', `/vault/${wPath}`, {
      body: { operation: 'prepend', targetType: 'heading', target: ['Title', 'Section'], content: 'before\n' },
      headers: { 'Content-Type': 'application/json' },
    });
    const p2 = await ctx.rest('PATCH', `/vault/${wPath}`, {
      body: { operation: 'append', targetType: 'heading', target: ['Title', 'Section'], content: 'after\n' },
      headers: { 'Content-Type': 'application/json' },
    });
    ctx.assertStatus(p2, 200, 'patch append');
    assert.match(p2.text, /before[\s\S]*new section[\s\S]*after/);
    // patch: frontmatter set via patch (JSON value)
    const p3 = await ctx.rest('PATCH', `/vault/${wPath}`, {
      body: { operation: 'replace', targetType: 'frontmatter', target: 'status', value: 'draft' },
      headers: { 'Content-Type': 'application/json' },
    });
    ctx.assertStatus(p3, 200, 'patch frontmatter');
    assert.match(p3.text, /status: draft/);
    // patch: create target if missing
    const p4 = await ctx.rest('PATCH', `/vault/${wPath}`, {
      body: { operation: 'append', targetType: 'heading', target: ['Fresh Heading'], content: 'created body\n', createTargetIfMissing: true },
      headers: { 'Content-Type': 'application/json' },
    });
    ctx.assertStatus(p4, 200, 'patch createTargetIfMissing');
    assert.match(p4.text, /Fresh Heading/);
    // patch: delete a heading section
    const p5 = await ctx.rest('PATCH', `/vault/${wPath}`, {
      body: { operation: 'delete', targetType: 'heading', target: ['Fresh Heading'] },
      headers: { 'Content-Type': 'application/json' },
    });
    ctx.assertStatus(p5, 200, 'patch delete');
    assert.ok(!p5.text.includes('created body'), 'deleted heading content gone');
    // ifMatch mismatch → 409/40930 and file unchanged
    const map = await ctx.rest('GET', `/vault/${wPath}`, { headers: { Accept: DOCMAP_JSON } });
    const before = (await ctx.rest('GET', `/vault/${wPath}`)).text;
    const stale = await ctx.rest('PATCH', `/vault/${wPath}`, {
      body: { operation: 'append', targetType: 'heading', target: ['Title', 'Section'], content: 'SHOULD NOT APPLY\n', ifMatch: map.json.version === 'abcdef' ? '123456' : 'abcdef' },
      headers: { 'Content-Type': 'application/json' },
    });
    ctx.assertError(stale, 409, 40930, 'stale ifMatch');
    const after = (await ctx.rest('GET', `/vault/${wPath}`)).text;
    assert.equal(after, before, 'file unchanged after stale ifMatch');
    // fresh ifMatch succeeds
    const fresh = await ctx.rest('PATCH', `/vault/${wPath}`, {
      body: { operation: 'append', targetType: 'heading', target: ['Title', 'Section'], content: 'fresh line\n', ifMatch: map.json.version },
      headers: { 'Content-Type': 'application/json' },
    });
    ctx.assertStatus(fresh, 200, 'fresh ifMatch patch');
    // MCP vault_write / vault_append / vault_patch
    const mcpWrite = await ctx.mcp('vault_write', { path: `${W}/Note-W/mcp.md`, content: '# M\n\nbody\n' });
    assert.equal(mcpWrite.isError, false);
    const mcpAppend = await ctx.mcp('vault_append', { path: `${W}/Note-W/mcp.md`, content: 'more\n' });
    assert.equal(mcpAppend.isError, false);
    const mcpRead = await ctx.mcp('vault_read', { path: `${W}/Note-W/mcp.md` });
    assert.match(mcpRead.body.content, /more/);
    const mcpMap = await ctx.mcp('vault_get_document_map', { path: `${W}/Note-W/mcp.md` });
    const mcpPatch = await ctx.mcp('vault_patch', { path: `${W}/Note-W/mcp.md`, operation: 'replace', targetType: 'heading', target: ['M'], content: 'M2\n', ifMatch: mcpMap.body.version });
    assert.equal(mcpPatch.isError, false);
    const mcpStale = await ctx.mcp('vault_patch', { path: `${W}/Note-W/mcp.md`, operation: 'append', targetType: 'heading', target: ['M2'], content: 'stale\n', ifMatch: 'abcdef' });
    assert.equal(mcpStale.isError, true);
    assert.equal(mcpStale.body.errorCode, 40930);
    return {
      evidence: `PUT/POST/PATCH（replace/prepend/append/delete/frontmatter/createTargetIfMissing）读回一致；stale ifMatch → REST 409/40930（req=${stale.requestId}）且文件字节不变、fresh → 200；MCP vault_write/append/patch/stale→isError 40930 一致`,
    };
  });

  // ---------- O3-M ----------
  await ctx.cell('O3-M', async () => {
    const dir = `${W}/Note-M`;
    const src = `${dir}/src.md`;
    const dst = `${dir}/dst.md`;
    const copy = `${dir}/copy.md`;
    const ref = `${dir}/Ref.md`;
    await putNote(ctx, src, '# Src\n\ncontent\n');
    await putNote(ctx, ref, `# Ref\n\n[[${dir}/src]]\n`);
    const mv = await ctx.rest('MOVE', `/vault/${src}`, { headers: { Destination: dst } });
    ctx.assertStatus(mv, 204, 'MOVE');
    const oldRead = await ctx.rest('GET', `/vault/${src}`);
    ctx.assertError(oldRead, 404, 40400, 'old path after MOVE');
    const newRead = await ctx.rest('GET', `/vault/${dst}`);
    ctx.assertOk(newRead, 'new path after MOVE');
    const refRead = await ctx.rest('GET', `/vault/${ref}`);
    assert.ok(refRead.text.includes('dst'), `link rewritten: ${refRead.text}`);
    const cp = await ctx.rest('COPY', `/vault/${dst}`, { headers: { Destination: copy } });
    ctx.assertStatus(cp, 204, 'COPY');
    const copied = await ctx.rest('GET', `/vault/${copy}`);
    ctx.assertOk(copied, 'copy readable');
    assert.equal(copied.text, newRead.text);
    const conflict = await ctx.rest('COPY', `/vault/${dst}`, { headers: { Destination: copy } });
    ctx.assertError(conflict, 409, 40920, 'COPY conflict');
    const overwrite = await ctx.rest('COPY', `/vault/${dst}`, { headers: { Destination: copy, 'Allow-Overwrite': 'true' } });
    ctx.assertStatus(overwrite, 204, 'COPY allow overwrite');
    return {
      evidence: `MOVE → 204（req=${mv.requestId}），旧路径 404/40400、新路径可读、Ref 链接改写为 dst；COPY → 204 且内容一致；冲突 409/40920、Allow-Overwrite → 204`,
    };
  });

  // ---------- O3-D ----------
  await ctx.cell('O3-D', async () => {
    const dir = `${W}/Note-D`;
    const p1 = `${dir}/trashme.md`;
    await putNote(ctx, p1, '# trash me\n');
    const del = await ctx.rest('DELETE', `/vault/${p1}`);
    ctx.assertStatus(del, 204, 'DELETE default');
    const gone = await ctx.rest('GET', `/vault/${p1}`);
    ctx.assertError(gone, 404, 40400, 'deleted note 404');
    const trash = await ctx.rest('GET', `/trash/find?path=${encodeURIComponent(p1)}`);
    assert.ok(trash.json.items.length >= 1, `trash entry for ${p1}`);
    const p2 = `${dir}/perm.md`;
    await putNote(ctx, p2, '# perm\n');
    const badConfirm = await ctx.rest('DELETE', `/vault/${p2}?permanent=true&confirm=wrong`);
    ctx.assertError(badConfirm, 400, 40093, 'permanent wrong confirm');
    const perm = await ctx.rest('DELETE', `/vault/${p2}?permanent=true&confirm=${encodeURIComponent(p2)}`);
    ctx.assertStatus(perm, 204, 'DELETE permanent');
    const permTrash = await ctx.rest('GET', `/trash/find?path=${encodeURIComponent(p2)}`);
    assert.equal(permTrash.json.items.length, 0, 'permanent delete leaves no trash entry');
    const missing = await ctx.rest('DELETE', `/vault/${dir}/missing.md`);
    ctx.assertError(missing, 404, 40400, 'delete missing');
    return {
      evidence: `默认 DELETE → 204（req=${del.requestId}），原路径 404/40400，/trash/find 命中；permanent 错 confirm → 400/40093、正确 → 204 且 trash 无残留；删除不存在 → 404/40400`,
    };
  });

  // ---------- O3-E ----------
  await ctx.cell('O3-E', async () => {
    const dir = `${W}/Note-E`;
    const p = `${dir}/yaml.md`;
    await putNote(ctx, p, '---\ntitle: ok\n---\n# Y\n\nbody\n');
    const before = (await ctx.rest('GET', `/vault/${p}`)).text;
    const badYaml = await ctx.rest('PUT', `/vault/${p}`, {
      body: '---\n: bad\n---\n# Y\n',
      headers: { 'Content-Type': 'text/markdown' },
    });
    ctx.assertError(badYaml, 400, 40005, 'invalid YAML frontmatter');
    const after = (await ctx.rest('GET', `/vault/${p}`)).text;
    assert.equal(after, before, 'file unchanged after invalid YAML');
    const map = await ctx.rest('GET', `/vault/${p}`, { headers: { Accept: DOCMAP_JSON } });
    ctx.assertOk(map, 'document map');
    assert.ok(Array.isArray(map.json.headings) || typeof map.json.headings === 'object');
    assert.ok(Array.isArray(map.json.blocks));
    assert.deepEqual(map.json.frontmatterFields, ['title']);
    const mapRead = await ctx.rest('GET', `/vault/${p}`, { headers: { Accept: 'text/markdown' } });
    ctx.assertOk(mapRead, 'markdown export 200');
    const jsonRead = await ctx.rest('GET', `/vault/${p}`, { headers: { Accept: NOTE_JSON } });
    ctx.assertOk(jsonRead, 'json export 200');
    return {
      evidence: `非法 YAML frontmatter PUT → 400/40005（req=${badYaml.requestId}）且文件保持原字节；document map 返回 headings/blocks/frontmatterFields=[title]；md/JSON 读取 200`,
    };
  });

  // ---------- O4-R ----------
  await ctx.cell('O4-R', async () => {
    const dir = `${W}/Att-R`;
    const small = `${dir}/pixel.png`;
    await ctx.rest('PUT', `/vault/${small}`, { body: PNG_1PX, headers: { 'Content-Type': 'image/png' } }).then((r) => ctx.assertStatus(r, 204, 'PUT png'));
    const got = await ctx.rest('GET', `/vault/${small}`, { raw: true });
    ctx.assertOk(got, 'binary GET');
    assert.equal(sha256Hex(got.bytes), sha256Hex(PNG_1PX), 'binary hash equals uploaded');
    const head = await ctx.rest('HEAD', `/vault/${small}`, { raw: true });
    ctx.assertOk(head, 'HEAD');
    assert.equal(Number(head.headers['content-length']), PNG_1PX.length);
    const mcpRead = await ctx.mcp('vault_read_binary', { path: small });
    assert.equal(mcpRead.isError, false);
    assert.equal(mcpRead.body.mimeType, 'image/png');
    assert.equal(mcpRead.body.encoding, 'base64');
    assert.equal(mcpRead.body.size, PNG_1PX.length);
    assert.equal(sha256Hex(Buffer.from(mcpRead.body.content, 'base64')), sha256Hex(PNG_1PX));
    // > 1 MiB via MCP → 41310 with REST hint
    const big = `${dir}/big.bin`;
    const bigBytes = Buffer.alloc(1024 * 1024 + 16, 7);
    const putBig = await ctx.rest('PUT', `/vault/${big}`, { body: bigBytes, headers: { 'Content-Type': 'application/octet-stream' } });
    ctx.assertStatus(putBig, 204, 'PUT big binary');
    const mcpBig = await ctx.mcp('vault_read_binary', { path: big });
    assert.equal(mcpBig.isError, true, `big read isError: ${JSON.stringify(mcpBig.body).slice(0, 160)}`);
    assert.equal(mcpBig.body.errorCode, 41310);
    assert.match(String(mcpBig.body.hint || ''), /REST/i);
    return {
      evidence: `REST GET 哈希一致、HEAD content-length=${PNG_1PX.length}；MCP vault_read_binary base64/mime=image/png/size=${PNG_1PX.length} 一致；1 MiB+16B 经 MCP → isError 41310 + hint 指向 REST`,
    };
  });

  // ---------- O4-Q ----------
  await ctx.cell('O4-Q', async () => {
    const dir = `${W}/Att-Q`;
    const name = `qaatt${uid('a').replace(/-/g, '')}.png`;
    const p = `${dir}/${name}`;
    await ctx.rest('PUT', `/vault/${p}`, { body: PNG_1PX, headers: { 'Content-Type': 'image/png' } }).then((r) => ctx.assertStatus(r, 204, 'PUT'));
    const res = await ctx.rest('POST', '/search/files', { body: { query: name.replace('.png', '') } });
    ctx.assertOk(res, 'attachment.search');
    assert.ok(res.json.items.some((i) => i.path === p), JSON.stringify(res.json).slice(0, 200));
    const byExt = await ctx.rest('POST', '/search/files', { body: { query: '', extensions: ['png'] } });
    ctx.assertOk(byExt, 'attachment.search ext');
    assert.ok(byExt.json.items.some((i) => i.path === p));
    return {
      evidence: `POST /search/files 按文件名命中 ${p}（req=${res.requestId}）；extensions=["png"] 命中`,
    };
  });

  // ---------- O4-W ----------
  await ctx.cell('O4-W', async () => {
    const dir = `${W}/Att-W`;
    const restP = `${dir}/rest.png`;
    const put = await ctx.rest('PUT', `/vault/${restP}`, { body: PNG_1PX, headers: { 'Content-Type': 'image/png' } });
    ctx.assertStatus(put, 204, 'REST binary PUT');
    const back = await ctx.rest('GET', `/vault/${restP}`, { raw: true });
    assert.equal(sha256Hex(back.bytes), sha256Hex(PNG_1PX));
    const mcpP = `${dir}/mcp.png`;
    const mcpWrite = await ctx.mcp('vault_write_binary', { path: mcpP, content: bytesToBase64(PNG_1PX) });
    assert.equal(mcpWrite.isError, false, JSON.stringify(mcpWrite.body).slice(0, 160));
    const back2 = await ctx.rest('GET', `/vault/${mcpP}`, { raw: true });
    ctx.assertOk(back2, 'read mcp-written binary');
    assert.equal(sha256Hex(back2.bytes), sha256Hex(PNG_1PX));
    return {
      evidence: `REST PUT 二进制回读哈希一致（req=${put.requestId}）；MCP vault_write_binary → ok 且哈希一致`,
    };
  });

  // ---------- O4-M ----------
  await ctx.cell('O4-M', async () => {
    const dir = `${W}/Att-M`;
    const src = `${dir}/a.png`;
    const dst = `${dir}/b.png`;
    const copy = `${dir}/c.png`;
    await ctx.rest('PUT', `/vault/${src}`, { body: PNG_1PX, headers: { 'Content-Type': 'image/png' } }).then((r) => ctx.assertStatus(r, 204, 'PUT'));
    const mv = await ctx.rest('MOVE', `/vault/${src}`, { headers: { Destination: dst } });
    ctx.assertStatus(mv, 204, 'MOVE attachment');
    const oldRead = await ctx.rest('GET', `/vault/${src}`, { raw: true });
    ctx.assertStatus(oldRead, 404, 'old attachment 404');
    const moved = await ctx.rest('GET', `/vault/${dst}`, { raw: true });
    assert.equal(sha256Hex(moved.bytes), sha256Hex(PNG_1PX));
    const cp = await ctx.rest('COPY', `/vault/${dst}`, { headers: { Destination: copy } });
    ctx.assertStatus(cp, 204, 'COPY attachment');
    const copied = await ctx.rest('GET', `/vault/${copy}`, { raw: true });
    assert.equal(sha256Hex(copied.bytes), sha256Hex(PNG_1PX));
    return { evidence: `MOVE/COPY 附件字节一致（sha256 相同），MOVE 后原路径 404` };
  });

  // ---------- O4-D ----------
  await ctx.cell('O4-D', async () => {
    const dir = `${W}/Att-D`;
    const p1 = `${dir}/trash.png`;
    await ctx.rest('PUT', `/vault/${p1}`, { body: PNG_1PX, headers: { 'Content-Type': 'image/png' } }).then((r) => ctx.assertStatus(r, 204, 'PUT'));
    const del = await ctx.rest('DELETE', `/vault/${p1}`);
    ctx.assertStatus(del, 204, 'DELETE binary');
    const gone = await ctx.rest('GET', `/vault/${p1}`, { raw: true });
    ctx.assertStatus(gone, 404, 'deleted binary 404');
    const trash = await ctx.rest('GET', `/trash/find?path=${encodeURIComponent(p1)}`);
    assert.ok(trash.json.items.length >= 1, 'binary in trash');
    const p2 = `${dir}/perm.png`;
    await ctx.rest('PUT', `/vault/${p2}`, { body: PNG_1PX, headers: { 'Content-Type': 'image/png' } }).then((r) => ctx.assertStatus(r, 204, 'PUT'));
    const noConfirm = await ctx.rest('DELETE', `/vault/${p2}?permanent=true`);
    ctx.assertError(noConfirm, 400, 40092, 'permanent no confirm');
    const perm = await ctx.rest('DELETE', `/vault/${p2}?permanent=true&confirm=${encodeURIComponent(p2)}`);
    ctx.assertStatus(perm, 204, 'permanent binary delete');
    const permTrash = await ctx.rest('GET', `/trash/find?path=${encodeURIComponent(p2)}`);
    assert.equal(permTrash.json.items.length, 0);
    return { evidence: `默认删除进 .trash（/trash/find 命中）；permanent 缺 confirm → 400/40092、正确 → 204 且 trash 无残留` };
  });

  // ---------- O4-E ----------
  await ctx.cell('O4-E', async () => {
    const dir = `${W}/Att-E`;
    const p = `${dir}/mime.png`;
    await ctx.rest('PUT', `/vault/${p}`, { body: PNG_1PX, headers: { 'Content-Type': 'image/png' } }).then((r) => ctx.assertStatus(r, 204, 'PUT'));
    const got = await ctx.rest('GET', `/vault/${p}`, { raw: true });
    assert.match(got.contentType, /image\/png/);
    const zFolder = await ctx.rest('GET', `/folders/export?path=${encodeURIComponent(dir)}`, { raw: true });
    ctx.assertOk(zFolder, 'folder export');
    const fEntries = zipEntries(zFolder.bytes);
    assert.ok(fEntries && fEntries.some((e) => e.endsWith('mime.png')), `folder zip entries: ${fEntries}`);
    const zVault = await ctx.rest('GET', `/vaults/${vault}/export`, { raw: true });
    ctx.assertOk(zVault, 'vault export');
    const vBytes = Buffer.from(zVault.bytes);
    assert.ok(vBytes.includes(Buffer.from('Att-E/mime.png')) || vBytes.includes(Buffer.from('mime.png')), 'vault zip includes attachment entry');
    return {
      evidence: `GET 附件 Content-Type=image/png；folder export zip 含 mime.png；vault export zip 含附件条目（${zVault.bytes.length} bytes）`,
    };
  });
}
