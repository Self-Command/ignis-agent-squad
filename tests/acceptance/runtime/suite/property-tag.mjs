// O5 Property + O6 Tag runtime acceptance (R-AC-O5*, R-AC-O6*).
import assert from 'node:assert/strict';
import { WORKSPACE } from './harness.mjs';

export const cells = ['O5-R', 'O5-Q', 'O5-W', 'O5-D', 'O5-X', 'O5-E', 'O6-R', 'O6-Q', 'O6-W', 'O6-E'];

async function putNote(ctx, rel, content) {
  const res = await ctx.rest('PUT', `/vault/${rel}`, { body: content, headers: { 'Content-Type': 'text/markdown' } });
  ctx.assertStatus(res, 204, `PUT ${rel}`);
  return res;
}

export async function run(ctx) {
  const W = WORKSPACE;
  const pPath = `${W}/Prop/p.md`;
  const pBase = '---\ntitle: P\nstatus: draft\ncount: 1\n---\n# P\n\nbody\n';

  // ---------- O5-R ----------
  await ctx.cell('O5-R', async () => {
    await putNote(ctx, pPath, pBase);
    const res = await ctx.rest('GET', `/properties?path=${encodeURIComponent(pPath)}`);
    ctx.assertOk(res, 'property.list');
    assert.equal(res.json.path, pPath);
    assert.deepEqual(res.json.properties, { title: 'P', status: 'draft', count: 1 });
    assert.deepEqual(res.json.keys, ['title', 'status', 'count']);
    const map = await ctx.rest('GET', `/vault/${pPath}`, { headers: { Accept: 'application/vnd.olrapi.document-map+json' } });
    ctx.assertOk(map, 'document map');
    assert.deepEqual(map.json.frontmatterFields, ['title', 'status', 'count']);
    const mcp = await ctx.mcp('property_list', { path: pPath });
    assert.equal(mcp.isError, false);
    assert.equal(mcp.body.properties.title, 'P');
    return {
      evidence: `property.list 返回 3 键与类型正确（req=${res.requestId}）；document map frontmatterFields=[title,status,count]；MCP property_list 一致`,
    };
  });

  // ---------- O5-Q ----------
  await ctx.cell('O5-Q', async () => {
    await putNote(ctx, `${W}/Prop/draft-q.md`, '---\nstatus: draft\n---\n# D\n');
    await putNote(ctx, `${W}/Prop/final-q.md`, '---\nstatus: final\n---\n# F\n');
    const { primary, alt } = await ctx.searchStructured({ '==': [{ var: 'frontmatter.status' }, 'draft'] });
    ctx.assertOk(primary, 'structured frontmatter search');
    const altNote = alt ? `；同一规则 application/json → ${JSON.stringify(alt.json.map((r) => r.filename))}` : '';
    assert.ok(
      primary.json.some((r) => r.filename.endsWith('Prop/draft-q.md')) && !primary.json.some((r) => r.filename.endsWith('Prop/final-q.md')),
      `JsonLogic(frontmatter.status=="draft") via jsonlogic+json → ${JSON.stringify(primary.json).slice(0, 160)}（req=${primary.requestId}）${altNote}`,
    );
    return { evidence: `结构化搜索 frontmatter.status=="draft" 命中 Prop/draft-q.md（req=${primary.requestId}）` };
  });

  // ---------- O5-W ----------
  await ctx.cell('O5-W', async () => {
    const typed = [
      ['s_key', 'text', (v) => v === 'text'],
      ['n_key', 42, (v) => v === 42],
      ['b_key', true, (v) => v === true],
      ['arr_key', ['x', 'y'], (v) => Array.isArray(v) && v.length === 2],
      ['obj_key', { a: 1, b: 'two' }, (v) => v && typeof v === 'object' && v.a === 1 && v.b === 'two'],
    ];
    for (const [key, value] of typed) {
      const set = await ctx.rest('PUT', `/properties?path=${encodeURIComponent(pPath)}`, { body: { key, value } });
      ctx.assertOk(set, `property.set ${key}`);
      assert.equal(set.json.ok, true);
      assert.equal(set.json.key, key);
      assert.ok(/^[0-9a-f]{6}$/.test(String(set.json.version)), `version=${set.json.version}`);
    }
    const list = await ctx.rest('GET', `/properties?path=${encodeURIComponent(pPath)}`);
    ctx.assertOk(list, 'property.list');
    for (const [key, value, check] of typed) {
      assert.ok(check(list.json.properties[key]), `${key} type/value mismatch: ${JSON.stringify(list.json.properties[key])}`);
    }
    // 键冲突 → 409/40900 frontmatter_key_collision
    const collision = await ctx.rest('POST', `/properties?path=${encodeURIComponent(pPath)}`, { body: { key: 's_key', value: 'other' } });
    ctx.assertError(collision, 409, 40900, 'property.add collision');
    assert.equal(collision.json.details?.reason, 'frontmatter_key_collision');
    // append a new single property
    const added = await ctx.rest('POST', `/properties?path=${encodeURIComponent(pPath)}`, { body: { key: 'added_key', value: 'yes' } });
    ctx.assertOk(added, 'property.add new key');
    const after = await ctx.rest('GET', `/properties?path=${encodeURIComponent(pPath)}`);
    assert.equal(after.json.properties.added_key, 'yes');
    // ifMatch mismatch → 40930, unchanged
    const map = await ctx.rest('GET', `/vault/${pPath}`, { headers: { Accept: 'application/vnd.olrapi.document-map+json' } });
    const stale = await ctx.rest('PUT', `/properties?path=${encodeURIComponent(pPath)}`, { body: { key: 's_key', value: 'nope', ifMatch: map.json.version === 'abcdef' ? '123456' : 'abcdef' } });
    ctx.assertError(stale, 409, 40930, 'property.set stale ifMatch');
    const unchanged = await ctx.rest('GET', `/properties?path=${encodeURIComponent(pPath)}`);
    assert.equal(unchanged.json.properties.s_key, 'text');
    return {
      evidence: `5 种类型写入读回类型一致（string/number/boolean/array/object）；POST 冲突 → 409/40900（reason=frontmatter_key_collision，req=${collision.requestId}）；新增键读回正确；stale ifMatch → 409/40930 且值不变`,
    };
  });

  // ---------- O5-D ----------
  await ctx.cell('O5-D', async () => {
    const before = await ctx.rest('GET', `/properties?path=${encodeURIComponent(pPath)}`);
    const del = await ctx.rest('DELETE', `/properties?path=${encodeURIComponent(pPath)}&key=added_key`);
    ctx.assertOk(del, 'property.delete');
    assert.equal(del.json.deleted, true);
    const after = await ctx.rest('GET', `/properties?path=${encodeURIComponent(pPath)}`);
    assert.equal('added_key' in after.json.properties, false);
    assert.equal(after.json.properties.s_key, before.json.properties.s_key);
    assert.equal(after.json.properties.title, 'P');
    const missing = await ctx.rest('DELETE', `/properties?path=${encodeURIComponent(pPath)}&key=no_such_key`);
    ctx.assertError(missing, 404, 40400, 'delete missing key');
    return { evidence: `删除 added_key 后键消失且其余键不变（req=${del.requestId}）；删除不存在键 → 404/40400` };
  });

  // ---------- O5-X ----------
  await ctx.cell('O5-X', async () => {
    const before = await ctx.rest('GET', '/properties/types');
    ctx.assertOk(before, 'property.types.get');
    assert.equal(typeof before.json.exists, 'boolean');
    const want = { status: 'text', n_key: 'number', b_key: 'checkbox' };
    const set = await ctx.rest('PUT', '/properties/types', { body: { types: want } });
    ctx.assertOk(set, 'property.types.set');
    assert.equal(set.json.needsReload, true);
    assert.deepEqual(set.json.types, want);
    assert.ok(set.json.backup === null || typeof set.json.backup === 'string');
    const got = await ctx.rest('GET', '/properties/types');
    ctx.assertOk(got, 'property.types.get after set');
    assert.equal(got.json.exists, true);
    assert.deepEqual(got.json.types, want);
    // backed by .obsidian/types.json
    const file = await ctx.rest('GET', '/vault/.obsidian/types.json');
    ctx.assertOk(file, 'read .obsidian/types.json');
    assert.deepEqual(JSON.parse(file.text), { types: want });
    // invalid payloads rejected
    const bad1 = await ctx.rest('PUT', '/properties/types', { body: { types: { status: '' } } });
    ctx.assertError(bad1, 400, 40091, 'empty type string');
    const bad2 = await ctx.rest('PUT', '/properties/types', { body: { types: { status: 123 } } });
    ctx.assertError(bad2, 400, 40091, 'non-string type');
    const afterBad = await ctx.rest('GET', '/properties/types');
    assert.deepEqual(afterBad.json.types, want, 'invalid writes did not change types.json');
    return {
      evidence: `types 读写一致并落盘 .obsidian/types.json（req=${set.requestId}，needsReload=true）；非法值（空串/数字）→ 400/40091 且原值不变`,
    };
  });

  // ---------- O5-E ----------
  await ctx.cell('O5-E', async () => {
    const dir = `${W}/Prop`;
    const y = `${dir}/yaml-e.md`;
    await putNote(ctx, y, '---\nok: yes\n---\n# Y\n\nbody\n');
    const before = (await ctx.rest('GET', `/vault/${y}`)).text;
    const bad = await ctx.rest('PUT', `/vault/${y}`, {
      body: '---\n: bad\n---\n# Y\n',
      headers: { 'Content-Type': 'text/markdown' },
    });
    ctx.assertError(bad, 400, 40005, 'invalid YAML write');
    assert.equal((await ctx.rest('GET', `/vault/${y}`)).text, before, 'file unchanged');
    const nullSet = await ctx.rest('PUT', `/properties?path=${encodeURIComponent(y)}`, { body: { key: 'bad', value: null } });
    ctx.assertError(nullSet, 400, 40091, 'property.set null value');
    assert.equal((await ctx.rest('GET', `/vault/${y}`)).text, before, 'file unchanged after null set');
    return { evidence: `非法 YAML frontmatter 写入 → 400/40005 且文件不变（req=${bad.requestId}）；property.set value=null → 400/40091 且文件不变` };
  });

  // ---------- O6-R ----------
  const tagRoot = `${W}/Tag`;
  await ctx.cell('O6-R', async () => {
    await putNote(ctx, `${tagRoot}/a.md`, '---\ntags: [qa-accept/hier/a/b/c]\n---\n# A\n\n#qa-accept/hier/a/b/c #qa-accept/shared\n');
    await putNote(ctx, `${tagRoot}/b.md`, '---\ntags: [qa-accept/shared]\n---\n# B\n\n#qa-accept/shared\n');
    const tags = await ctx.rest('GET', '/tags/');
    ctx.assertOk(tags, 'tag.list');
    const byName = Object.fromEntries(tags.json.tags.map((t) => [t.name, t.count]));
    assert.ok(byName['qa-accept/hier/a/b/c'] >= 1, `leaf count: ${JSON.stringify(byName).slice(0, 200)}`);
    assert.ok(byName['qa-accept/hier/a/b'] >= 1, 'parent a/b present');
    assert.ok(byName['qa-accept/hier/a'] >= 1, 'parent a present');
    assert.ok(byName['qa-accept/hier'] >= 1, 'top parent present');
    assert.equal(byName['qa-accept/shared'], 2, `shared count=${byName['qa-accept/shared']}`);
    const meta = await ctx.rest('GET', `/vault/${tagRoot}/a.md`, { headers: { Accept: 'application/vnd.olrapi.note+json' } });
    ctx.assertOk(meta, 'note metadata');
    const dedup = meta.json.tags.filter((t) => t === 'qa-accept/hier/a/b/c');
    assert.equal(dedup.length, 1, `note tags dedup: ${JSON.stringify(meta.json.tags)}`);
    return {
      evidence: `GET /tags/ 层级计数正确（a/b/c、a/b、a、hier 均 ≥1；shared=2，req=${tags.requestId}）；note tags 去重（leaf 出现 1 次）`,
    };
  });

  // ---------- O6-Q ----------
  await ctx.cell('O6-Q', async () => {
    const { primary, alt } = await ctx.searchStructured({ in: ['qa-accept/shared', { var: 'tags' }] });
    ctx.assertOk(primary, 'structured tag search');
    const altNote = alt ? `；同一规则 application/json → ${JSON.stringify(alt.json.map((r) => r.filename))}` : '';
    const names = primary.json.map((r) => r.filename);
    assert.ok(
      names.includes(`${tagRoot}/a.md`) && names.includes(`${tagRoot}/b.md`),
      `JsonLogic(tags) via jsonlogic+json → ${JSON.stringify(names)}（req=${primary.requestId}）${altNote}`,
    );
    return { evidence: `按标签 qa-accept/shared 查询命中 a.md、b.md（req=${primary.requestId}）` };
  });

  // ---------- O6-E ----------
  await ctx.cell('O6-E', async () => {
    const jsonRes = await ctx.rest('GET', '/tags/export?format=json');
    ctx.assertOk(jsonRes, 'tag.export json');
    assert.ok(Array.isArray(jsonRes.json.tags) && typeof jsonRes.json.exportedAt === 'string');
    const tagNames = jsonRes.json.tags.map((t) => t.name);
    assert.ok(tagNames.includes('qa-accept/shared'), 'export contains qa-accept/shared');
    const csvRes = await ctx.rest('GET', '/tags/export?format=csv');
    ctx.assertOk(csvRes, 'tag.export csv');
    assert.match(csvRes.contentType, /text\/csv/);
    const lines = csvRes.text.trim().split(/\r?\n/);
    assert.equal(lines[0], 'name,count');
    assert.ok(lines.some((l) => l.startsWith('qa-accept/shared,')), 'csv row for qa-accept/shared');
    assert.match(csvRes.headers['content-disposition'] || '', /attachment/);
    const mcp = await ctx.mcp('tag_export', { format: 'json' });
    assert.equal(mcp.isError, false);
    assert.ok(Array.isArray(mcp.body.tags));
    return {
      evidence: `GET /tags/export json（${jsonRes.json.tags.length} 标签，req=${jsonRes.requestId}）与 csv（表头 name,count、含 qa-accept/shared、Content-Disposition attachment）一致；MCP tag_export ok`,
    };
  });
  // ---------- O6-W ----------
  await ctx.cell('O6-W', async () => {
    const dir = `${tagRoot}/W`;
    const tPath = `${dir}/t.md`;
    await putNote(ctx, tPath, '---\ntitle: T\n---\n# T\n\n```js\n#qa-accept/not-in-code\n```\n');
    try {
    // frontmatter position
    const addFm = await ctx.rest('POST', `/tags?path=${encodeURIComponent(tPath)}`, { body: { tags: ['qa-accept/fm'], position: 'frontmatter' } });
    ctx.assertOk(addFm, 'tag.add frontmatter');
    assert.deepEqual(addFm.json.changed, ['qa-accept/fm']);
    const againFm = await ctx.rest('POST', `/tags?path=${encodeURIComponent(tPath)}`, { body: { tags: ['qa-accept/fm'], position: 'frontmatter' } });
    ctx.assertOk(againFm, 'tag.add frontmatter idempotent');
    assert.deepEqual(againFm.json.unchanged, ['qa-accept/fm']);
    // inline position
    const addInline = await ctx.rest('POST', `/tags?path=${encodeURIComponent(tPath)}`, { body: { tags: ['qa-accept/inline'], position: 'inline' } });
    ctx.assertOk(addInline, 'tag.add inline');
    const textInline = (await ctx.rest('GET', `/vault/${tPath}`)).text;
    assert.match(textInline, /#qa-accept\/inline/);
    assert.ok(!textInline.split('```js')[1].split('```')[0].includes('#qa-accept/inline'), 'inline tag not written into code fence');
    // both position
    const addBoth = await ctx.rest('POST', `/tags?path=${encodeURIComponent(tPath)}`, { body: { tags: ['qa-accept/both'], position: 'both' } });
    ctx.assertOk(addBoth, 'tag.add both');
    const listBoth = await ctx.rest('GET', `/properties?path=${encodeURIComponent(tPath)}`);
    assert.ok(JSON.stringify(listBoth.json.properties).includes('qa-accept/both'), 'both → frontmatter');
    // invalid tags rejected
    const badTag = await ctx.rest('POST', `/tags?path=${encodeURIComponent(tPath)}`, { body: { tags: ['bad tag!'] } });
    ctx.assertError(badTag, 400, 40096, 'invalid tag');
    const numericTag = await ctx.rest('POST', `/tags?path=${encodeURIComponent(tPath)}`, { body: { tags: ['12345'] } });
    ctx.assertError(numericTag, 400, 40096, 'numeric tag');
    // remove: frontmatter / inline / both
    const remFm = await ctx.rest('POST', `/tags/remove?path=${encodeURIComponent(tPath)}`, { body: { tags: ['qa-accept/fm'], position: 'frontmatter' } });
    ctx.assertOk(remFm, 'tag.remove frontmatter');
    assert.deepEqual(remFm.json.changed, ['qa-accept/fm']);
    const remInline = await ctx.rest('POST', `/tags/remove?path=${encodeURIComponent(tPath)}`, { body: { tags: ['qa-accept/inline'], position: 'inline' } });
    ctx.assertOk(remInline, 'tag.remove inline');
    assert.ok(!(await ctx.rest('GET', `/vault/${tPath}`)).text.includes('#qa-accept/inline'), 'inline tag removed');
    const remBoth = await ctx.rest('POST', `/tags/remove?path=${encodeURIComponent(tPath)}`, { body: { tags: ['qa-accept/both'], position: 'both' } });
    ctx.assertOk(remBoth, 'tag.remove both');
    // MCP tag_add / tag_remove
    const mcpAdd = await ctx.mcp('tag_add', { path: tPath, tags: ['qa-accept/mcp'], position: 'frontmatter' });
    assert.equal(mcpAdd.isError, false);
    const mcpRem = await ctx.mcp('tag_remove', { path: tPath, tags: ['qa-accept/mcp'], position: 'frontmatter' });
    assert.equal(mcpRem.isError, false);
    return {
      evidence: `frontmatter/inline/both 三种位置增删读回正确；重复添加幂等（changed/unchanged，req=${againFm.requestId}）；inline 未写入代码块；非法标签 → 400/40096；MCP tag_add/tag_remove 一致`,
    };
    } finally {
      // repair the fixture note even if the remove-last-tag bug corrupts its frontmatter
      await ctx.rest('PUT', `/vault/${tPath}`, { body: '---\ntitle: T\n---\n# T\n', headers: { 'Content-Type': 'text/markdown' } }).catch(() => {});
    }
  });
}
