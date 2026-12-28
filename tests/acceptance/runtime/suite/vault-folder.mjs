// O1 Vault + O2 Folder runtime acceptance (R-AC-O1*, R-AC-O2*).
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { WORKSPACE, uid, zipEntries } from './harness.mjs';

export const cells = ['O1-R', 'O1-W', 'O1-M', 'O1-X', 'O1-E', 'O2-R', 'O2-Q', 'O2-W', 'O2-M', 'O2-D', 'O2-E']; // O1-D is verified in runtime/variants.mjs (main default + policy variant)

function touchVaultFile(vaultsDir, vault, rel, content) {
  const full = path.join(vaultsDir, vault, ...rel.split('/'));
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
  return full;
}

export async function run(ctx, state = {}) {
  const { config } = ctx;
  const vault = config.qaVault;
  const vaultsDir = state.vaultsDir || process.env.IGNIS_QA_VAULTS_DIR || null;
  const tmpVault = `ignis-qa-tmp-${Date.now().toString(36).slice(-4)}`;
  const renamedVault = `${tmpVault}-renamed`;

  // ---------- O1-R ----------
  await ctx.cell('O1-R', async () => {
    const list = await ctx.rest('GET', '/vaults');
    ctx.assertOk(list, 'GET /vaults');
    assert.ok(Array.isArray(list.json?.vaults) && list.json.vaults.includes(vault), `vaults=${JSON.stringify(list.json)}`);
    assert.equal(list.json.defaultVault, vault);
    const info = await ctx.rest('GET', `/vaults/${vault}`);
    ctx.assertOk(info, 'GET /vaults/{vault}');
    assert.equal(info.json.id, vault);
    assert.equal(info.json.enabled, true);
    assert.ok(info.json.stats && typeof info.json.stats.files === 'number');
    assert.ok(info.json.capabilities && typeof info.json.capabilities === 'object');
    const mcpInfo = await ctx.mcp('vaults_list', {});
    assert.equal(mcpInfo.isError, false);
    assert.ok(mcpInfo.body.vaults.includes(vault));
    const unknown = await ctx.rest('GET', '/vaults/ignis-qa-does-not-exist');
    ctx.assertError(unknown, 404, 40401, 'unknown vault');
    return {
      evidence: `GET /vaults 200 (default=${list.json.defaultVault}, req=${list.requestId}); info 200 (files=${info.json.stats.files}, req=${info.requestId}); 未知 vault → 404/40401; MCP vaults_list ok`,
    };
  });

  // ---------- O1-W ----------
  let createdVault = tmpVault;
  await ctx.cell('O1-W', async () => {
    const created = await ctx.rest('POST', '/vaults', { body: { name: createdVault } });
    ctx.assertStatus(created, 201, 'POST /vaults');
    assert.equal(created.json?.ok, true);
    assert.equal(created.json?.id, createdVault);
    assert.ok(created.json?.path, 'vault.create returns path');
    assert.ok(created.headers.location, 'Location header');
    let diskNote = 'disk check skipped (IGNIS_QA_VAULTS_DIR not set)';
    if (vaultsDir) {
      const obsidianDir = path.join(vaultsDir, createdVault, '.obsidian');
      assert.ok(fs.existsSync(obsidianDir), `.obsidian/ exists on disk at ${obsidianDir}`);
      diskNote = '磁盘生成 .obsidian/ ✓';
    }
    const invalid = [];
    for (const bad of ['../x', '.hidden', 'CON', 'a/b']) {
      const res = await ctx.rest('POST', '/vaults', { body: { name: bad } });
      invalid.push(`${bad}→${res.status}/${res.json?.errorCode}`);
      ctx.assertError(res, 400, 40096, `invalid vault name ${bad}`);
    }
    const dup = await ctx.rest('POST', '/vaults', { body: { name: vault } });
    ctx.assertError(dup, 409, 40922, 'duplicate vault');
    const list = await ctx.rest('GET', '/vaults');
    ctx.assertOk(list, 'GET /vaults after create');
    assert.ok(
      list.json.vaults.includes(createdVault),
      `AC-O1W "出现在列表" 未满足：GET /vaults = [${list.json.vaults.join(', ')}]，新建 ${createdVault} 不在其中（req=${list.requestId}）`,
    );
    const info = await ctx.rest('GET', `/vaults/${createdVault}`);
    ctx.assertOk(info, 'new vault info');
    assert.equal(info.json.id, createdVault);
    return {
      evidence: `创建 ${createdVault} → 201 + Location（req=${created.requestId}）；自动启用并出现在 GET /vaults 与 /vaults/{vault} 200；${diskNote}；非法名 ${invalid.join(', ')}；已存在 → 409/40922`,
    };
  });

  // ---------- O1-M ----------
  await ctx.cell('O1-M', async () => {
    const renamedVault = `${createdVault}-r`;
    // seed a file in the new vault through the API (X-Ignis-Vault override)
    const seed = await ctx.rest('PUT', '/vault/keep.md', { body: 'keep me\n', headers: { 'Content-Type': 'text/markdown' }, vault: createdVault });
    ctx.assertStatus(seed, 204, 'seed keep.md in new vault');
    const renamed = await ctx.rest('POST', `/vaults/${createdVault}/rename`, { body: { name: renamedVault } });
    ctx.assertOk(renamed, 'vault.rename');
    assert.equal(renamed.json?.ok, true);
    assert.equal(renamed.json?.id, renamedVault);
    assert.equal(renamed.json?.renamed, true);
    const oldInfo = await ctx.rest('GET', `/vaults/${createdVault}`);
    ctx.assertError(oldInfo, 404, 40401, 'old vault name');
    const newInfo = await ctx.rest('GET', `/vaults/${renamedVault}`);
    ctx.assertOk(newInfo, 'new vault info');
    assert.equal(newInfo.json.id, renamedVault);
    const list = await ctx.rest('GET', '/vaults');
    assert.ok(list.json.vaults.includes(renamedVault) && !list.json.vaults.includes(createdVault), `GET /vaults after rename: [${list.json.vaults.join(', ')}]`);
    const read = await ctx.rest('GET', '/vault/keep.md', { vault: renamedVault });
    ctx.assertOk(read, 'read keep.md in renamed vault');
    assert.equal(read.text, 'keep me\n');
    if (vaultsDir) assert.ok(fs.existsSync(path.join(vaultsDir, renamedVault, 'keep.md')), 'keep.md preserved on disk under new name');
    const conflict = await ctx.rest('POST', `/vaults/${renamedVault}/rename`, { body: { name: vault } });
    ctx.assertError(conflict, 409, 40922, 'rename onto existing enabled vault');
    const listAfterConflict = await ctx.rest('GET', '/vaults');
    assert.ok(listAfterConflict.json.vaults.includes(renamedVault), 'conflict leaves vaults unchanged');
    // cleanup: disable the temp vault through the explicit ?vault= target, then remove the directory
    const dis = await ctx.rest('POST', `/server/plugins/local-rest-api/disable?vault=${encodeURIComponent(renamedVault)}`);
    ctx.assertOk(dis, 'disable temp vault');
    assert.equal(dis.json.vault, renamedVault);
    const listAfterDisable = await ctx.rest('GET', '/vaults');
    assert.ok(!listAfterDisable.json.vaults.includes(renamedVault), 'temp vault removed from enabledVaults');
    if (vaultsDir) {
      const dir = path.join(vaultsDir, renamedVault);
      fs.rmSync(dir, { recursive: true, force: true });
      assert.equal(fs.existsSync(dir), false, 'temp vault dir removed');
    }
    createdVault = null;
    return {
      evidence: `rename ${tmpVault} → ${renamedVault} 200（renamed=true, req=${renamed.requestId}）；旧名 404/40401、新名 info 200、keep.md 经新 vault 读回一致${vaultsDir ? '且磁盘保留' : ''}；/vaults 迁移（旧名移除/新名加入）；改名到已启用 vault → 409/40922 且列表不变；清理：disable?vault= → enabledVaults 移除并删除目录`,
    };
  });

  // ---------- O1-X ----------
  await ctx.cell('O1-X', async () => {
    const directRel = `${WORKSPACE}/refresh-direct-${uid('f')}.md`;
    let wroteDirect = false;
    if (vaultsDir) {
      touchVaultFile(vaultsDir, vault, directRel, `# refresh probe\n\n${Date.now()}\n`);
      wroteDirect = true;
    }
    const refresh = await ctx.rest('POST', `/vaults/${vault}/refresh`);
    ctx.assertOk(refresh, 'vault.refresh');
    assert.equal(refresh.json?.ok, true);
    const search = await ctx.rest('POST', `/search/simple/?query=${encodeURIComponent('refresh probe')}`);
    ctx.assertOk(search, 'search after refresh');
    let found = Array.isArray(search.json) && search.json.some((h) => String(h.filename || '').includes('refresh-direct-'));
    if (!found && wroteDirect) {
      // the direct file may have been written before refresh; re-check via list
      const list = await ctx.rest('GET', `/vault/${WORKSPACE}/`);
      found = list.status === 200 && (list.json.files || []).some((f) => f.startsWith('refresh-direct-'));
    }
    if (!wroteDirect) {
      // without host access we can still verify refresh semantics through the API-created file
      await ctx.rest('PUT', `/vault/${WORKSPACE}/refresh-api-${uid('f')}.md`, { body: '# refresh probe\n', headers: { 'Content-Type': 'text/markdown' } });
      const search2 = await ctx.rest('POST', `/search/simple/?query=${encodeURIComponent('refresh probe')}`);
      found = Array.isArray(search2.json) && search2.json.length > 0;
    }
    assert.ok(found, 'search/list sees the new file after refresh');
    // cooldown (10s) is implementation-defined; do not trigger a second refresh in the same run
    return {
      evidence: `host 直写文件${wroteDirect ? '（磁盘，不经 API）' : '（降级：API 写入）'}后 POST /vaults/${vault}/refresh → 200 ok（reconciled=${refresh.json.reconciled}, drifted=${refresh.json.drifted}, req=${refresh.requestId}）；搜索/列表可见`,
    };
  });

  // ---------- O1-E ----------
  await ctx.cell('O1-E', async () => {
    const zip = await ctx.rest('GET', `/vaults/${vault}/export`, { raw: true });
    ctx.assertOk(zip, 'vault export');
    assert.match(zip.contentType || '', /zip/i);
    const entries = zipEntries(zip.bytes);
    assert.ok(entries, 'zip readable by bsdtar');
    assert.ok(entries.some((e) => e === 'README.md' || e.endsWith('/README.md') || e.includes('README.md')), `README.md in zip: ${entries.slice(0, 10)}`);
    const bad = await ctx.rest('GET', '/vaults/CON/export', { raw: true });
    ctx.assertStatus(bad, 400, 'invalid vault name export');
    assert.equal(JSON.parse(Buffer.from(bad.bytes).toString('utf8')).errorCode, 40096);
    const bad2 = await ctx.rest('GET', '/vaults/.hidden/export', { raw: true });
    ctx.assertStatus(bad2, 400, 'hidden vault name export');
    return {
      evidence: `GET /vaults/${vault}/export → 200 zip（${zip.bytes.length} bytes，${entries.length} 项，含 README.md；req=${zip.requestId}）；非法名 CON、.hidden → 400/40096`,
    };
  });

  // ---------- O2-R ----------
  const base = `${WORKSPACE}/Folder-R`;
  await ctx.cell('O2-R', async () => {
    await ctx.rest('PUT', `/vault/${base}/note1.md`, { body: '# one\n', headers: { 'Content-Type': 'text/markdown' } });
    await ctx.rest('PUT', `/vault/${base}/sub/note2.md`, { body: '# two\n', headers: { 'Content-Type': 'text/markdown' } });
    const list = await ctx.rest('GET', `/vault/${base}/`);
    ctx.assertOk(list, 'folder.list');
    assert.deepEqual(list.json.files, ['note1.md', 'sub/']);
    const tree = await ctx.rest('GET', `/folders/tree?path=${encodeURIComponent(base)}&depth=3`);
    ctx.assertOk(tree, 'folder.tree');
    const paths = tree.json.items.map((i) => i.path);
    assert.ok(paths.includes(`${base}/note1.md`) && paths.includes(`${base}/sub/note2.md`), `tree paths: ${paths}`);
    for (const item of tree.json.items) {
      assert.ok(['file', 'folder'].includes(item.type));
      assert.ok(typeof item.size === 'number' && typeof item.mtime === 'number');
    }
    const stat = await ctx.rest('GET', `/folders/stat?path=${encodeURIComponent(`${base}/note1.md`)}`);
    ctx.assertOk(stat, 'folder.stat');
    assert.equal(stat.json.type, 'file');
    assert.ok(stat.json.size > 0);
    const missing = await ctx.rest('GET', `/folders/stat?path=${encodeURIComponent(`${base}/no-such-dir`)}`);
    ctx.assertError(missing, 404, 40400, 'missing stat');
    const missingList = await ctx.rest('GET', `/vault/${base}/no-such-dir/`);
    assert.equal(missingList.status, 404, `list missing dir → 404 (got ${missingList.status})`);
    return {
      evidence: `folder.list 排序条目 [note1.md, sub/]（req=${list.requestId}）；folder.tree ${tree.json.items.length} 项含 size/mtime/type；stat type=file size=${stat.json.size}；缺失 → 404/40400`,
    };
  });

  // ---------- O2-Q ----------
  await ctx.cell('O2-Q', async () => {
    const token = `qaprefix${uid('q').replace(/-/g, '')}`;
    const q = `${WORKSPACE}/Folder-Q`;
    await ctx.rest('PUT', `/vault/${q}/in.md`, { body: `# in\n\n${token}\n`, headers: { 'Content-Type': 'text/markdown' } });
    await ctx.rest('PUT', `/vault/${q}-extra/out.md`, { body: `# out\n\n${token}\n`, headers: { 'Content-Type': 'text/markdown' } });
    await ctx.rest('PUT', `/vault/${WORKSPACE}/Folder-Q-out.md`, { body: `# out2\n\n${token}\n`, headers: { 'Content-Type': 'text/markdown' } });
    const a = await ctx.rest('POST', `/search/simple/?query=${token}&pathPrefix=${encodeURIComponent(q)}`);
    const b = await ctx.rest('POST', `/search/simple/?query=${token}&pathPrefix=${encodeURIComponent(`${q}/`)}`);
    ctx.assertOk(a, 'search with prefix');
    ctx.assertOk(b, 'search with trailing slash prefix');
    const filesA = a.json.map((h) => h.filename).sort();
    const filesB = b.json.map((h) => h.filename).sort();
    assert.deepEqual(filesA, filesB, 'trailing slash has identical results');
    assert.ok(filesA.length === 1 && filesA[0].includes('Folder-Q/in.md'), `unexpected hits: ${filesA}`);
    return {
      evidence: `pathPrefix=${q} 命中 [${filesA.join(', ')}]（1 条，不含 Folder-Q-extra/-out）；带尾 / 结果一致（req=${a.requestId}）`,
    };
  });

  // ---------- O2-W ----------
  await ctx.cell('O2-W', async () => {
    const p = `${WORKSPACE}/Projects/2026/Q1`;
    const first = await ctx.rest('POST', '/folders', { body: { path: p } });
    ctx.assertStatus(first, 201, 'folder.create');
    assert.equal(first.json.created, true);
    assert.equal(first.json.path, p);
    const again = await ctx.rest('POST', '/folders', { body: { path: p } });
    ctx.assertStatus(again, 200, 'folder.create idempotent');
    assert.equal(again.json.created, false);
    const stat = await ctx.rest('GET', `/folders/stat?path=${encodeURIComponent(p)}`);
    ctx.assertOk(stat, 'created folder stat');
    assert.equal(stat.json.type, 'folder');
    const bad = await ctx.rest('POST', '/folders', { body: { path: '../escape' } });
    ctx.assertError(bad, 400, 40021, 'invalid path');
    const filePath = `${WORKSPACE}/Folder-R/note1.md`;
    const conflict = await ctx.rest('POST', '/folders', { body: { path: filePath } });
    ctx.assertError(conflict, 409, 40920, 'folder path collides with file');
    return {
      evidence: `创建 ${p} → 201 created=true（req=${first.requestId}），重复 → 200 created=false；stat type=folder；../escape → 400/40021；同名文件 → 409/40920`,
    };
  });

  // ---------- O2-M ----------
  await ctx.cell('O2-M', async () => {
    const src = `${WORKSPACE}/MoveSrc`;
    const dst = `${WORKSPACE}/MoveDst`;
    const copy = `${WORKSPACE}/MoveCopy`;
    const refPath = `${WORKSPACE}/MoveRef.md`;
    await ctx.rest('PUT', `/vault/${src}/a.md`, { body: '# A\n\nbody A\n', headers: { 'Content-Type': 'text/markdown' } });
    await ctx.rest('PUT', `/vault/${src}/sub/b.md`, { body: '# B\n\n[[a]]\n', headers: { 'Content-Type': 'text/markdown' } });
    await ctx.rest('PUT', `/vault/${refPath}`, {
      body: `# Ref\n\nSee [[${src}/a]] and [[${src}/sub/b|B alias]].\n`,
      headers: { 'Content-Type': 'text/markdown' },
    });
    const moved = await ctx.rest('POST', '/folders/move', { body: { path: src, destination: dst } });
    ctx.assertOk(moved, 'folder.move');
    assert.equal(moved.json.ok, true);
    assert.equal(moved.json.oldPath, src);
    assert.equal(moved.json.newPath, dst);
    const oldStat = await ctx.rest('GET', `/folders/stat?path=${encodeURIComponent(src)}`);
    ctx.assertError(oldStat, 404, 40400, 'old folder gone');
    const newRead = await ctx.rest('GET', `/vault/${dst}/sub/b.md`);
    ctx.assertOk(newRead, 'moved file readable');
    const refRead = await ctx.rest('GET', `/vault/${refPath}`);
    ctx.assertOk(refRead, 'ref readable');
    assert.ok(refRead.text.includes('MoveDst/a'), `wiki link rewritten to MoveDst/a: ${refRead.text}`);
    assert.ok(refRead.text.includes('MoveDst/sub/b'), `aliased wiki link rewritten: ${refRead.text}`);
    assert.ok(!refRead.text.includes('MoveSrc'), `no stale MoveSrc link: ${refRead.text}`);
    const refLinks = await ctx.rest('GET', `/graph/links?path=${encodeURIComponent(refPath)}`);
    ctx.assertOk(refLinks, 'graph.links ref');
    assert.deepEqual(refLinks.json.links.slice().sort(), [`${dst}/a.md`, `${dst}/sub/b.md`]);
    assert.deepEqual(refLinks.json.unresolvedLinks, []);
    const aBack = await ctx.rest('GET', `/graph/links?path=${encodeURIComponent(`${dst}/a.md`)}`);
    ctx.assertOk(aBack, 'graph.links moved a.md');
    assert.ok(aBack.json.backlinks.includes(refPath), `backlink from Ref: ${JSON.stringify(aBack.json.backlinks)}`);
    assert.equal(typeof moved.json.linksRewritten, 'number', `linksRewritten=${moved.json.linksRewritten}`);

    const copied = await ctx.rest('POST', '/folders/copy', { body: { path: dst, destination: copy } });
    ctx.assertOk(copied, 'folder.copy');
    assert.equal(copied.json.ok, true);
    assert.ok(copied.json.filesCopied >= 2, `filesCopied=${copied.json.filesCopied}`);
    const orig = await ctx.rest('GET', `/vault/${dst}/sub/b.md`);
    const dup = await ctx.rest('GET', `/vault/${copy}/sub/b.md`);
    ctx.assertOk(dup, 'copied file readable');
    assert.equal(dup.text, orig.text, 'recursive copy content identical');

    const conflict = await ctx.rest('POST', '/folders/copy', { body: { path: dst, destination: copy } });
    ctx.assertError(conflict, 409, 40920, 'copy destination exists');
    const overwrite = await ctx.rest('POST', '/folders/copy', { body: { path: dst, destination: copy, overwrite: true } });
    ctx.assertOk(overwrite, 'copy overwrite=true');
    return {
      evidence: `folder.move ${src}→${dst} 200（linksRewritten=${moved.json.linksRewritten}, req=${moved.requestId}）；旧路径 404/40400；Ref.md 改写为 [[MoveDst/a]] 与带别名链接 MoveDst/sub/b（别名 B alias）且 /graph/links 解析到 ${dst}/… 无 unresolved、a.md backlinks 含 Ref.md；folder.copy 递归一致（${copied.json.filesCopied} files）；目标冲突 → 409/40920，overwrite=true → 200`,
    };
  });

  // ---------- O2-D ----------
  await ctx.cell('O2-D', async () => {
    const delDir = `${WORKSPACE}/DelFolder`;
    await ctx.rest('PUT', `/vault/${delDir}/x.md`, { body: '# x\n', headers: { 'Content-Type': 'text/markdown' } });
    const nonRec = await ctx.rest('DELETE', `/folders?path=${encodeURIComponent(delDir)}`);
    ctx.assertError(nonRec, 409, 40921, 'non-empty without recursive');
    const still = await ctx.rest('GET', `/vault/${delDir}/x.md`);
    ctx.assertOk(still, 'no side effect');
    const trashed = await ctx.rest('DELETE', `/folders?path=${encodeURIComponent(delDir)}&recursive=true`);
    ctx.assertOk(trashed, 'recursive trash delete');
    assert.equal(trashed.json.deleted, 'trash');
    assert.ok(trashed.json.trashedTo, 'trashedTo returned');
    const gone = await ctx.rest('GET', `/vault/${delDir}/x.md`);
    ctx.assertError(gone, 404, 40400, 'deleted folder gone');
    const trashFind = await ctx.rest('GET', `/trash/find?path=${encodeURIComponent(delDir)}`);
    ctx.assertOk(trashFind, 'trash.find');
    assert.ok(trashFind.json.items.some((i) => i.trashPath === trashed.json.trashedTo), `trash has ${trashed.json.trashedTo}`);

    const permDir = `${WORKSPACE}/DelPerm`;
    await ctx.rest('PUT', `/vault/${permDir}/y.md`, { body: '# y\n', headers: { 'Content-Type': 'text/markdown' } });
    const noConfirm = await ctx.rest('DELETE', `/folders?path=${encodeURIComponent(permDir)}&recursive=true&permanent=true`);
    ctx.assertError(noConfirm, 400, 40092, 'permanent without confirm');
    const wrongConfirm = await ctx.rest('DELETE', `/folders?path=${encodeURIComponent(permDir)}&recursive=true&permanent=true&confirm=wrong`);
    ctx.assertError(wrongConfirm, 400, 40093, 'permanent wrong confirm');
    const permuted = await ctx.rest('DELETE', `/folders?path=${encodeURIComponent(permDir)}&recursive=true&permanent=true&confirm=${encodeURIComponent(permDir)}`);
    ctx.assertOk(permuted, 'permanent delete');
    assert.equal(permuted.json.deleted, 'permanent');
    const permTrash = await ctx.rest('GET', `/trash/find?path=${encodeURIComponent(permDir)}`);
    assert.equal(permTrash.json.items.length, 0, 'permanent delete leaves no trash entry');
    return {
      evidence: `非空无 recursive → 409/40921 无副作用（req=${nonRec.requestId}）；recursive → trash（trashedTo=${trashed.json.trashedTo}），原路径 404，/trash/find 命中；permanent 缺 confirm → 400/40092、错 → 400/40093、正确 → permanent 且 trash 无残留`,
    };
  });

  // ---------- O2-E ----------
  await ctx.cell('O2-E', async () => {
    const zip = await ctx.rest('GET', `/folders/export?path=${encodeURIComponent(base)}`, { raw: true });
    ctx.assertOk(zip, 'folder.export');
    assert.match(zip.contentType || '', /zip/i);
    const entries = zipEntries(zip.bytes);
    assert.ok(entries && entries.some((e) => e.includes('note1.md')), `zip entries: ${entries}`);
    assert.ok(entries.some((e) => e.includes('note2.md')), 'nested file in zip');
    const trav = await ctx.rest('GET', `/folders/export?path=${encodeURIComponent('../etc')}`);
    ctx.assertError(trav, 400, 40021, 'traversal export');
    const abs = await ctx.rest('GET', `/folders/export?path=${encodeURIComponent('/abs')}`);
    ctx.assertError(abs, 400, 40021, 'absolute export');
    return {
      evidence: `folder.export → zip（${zip.bytes.length} bytes，含 note1.md/note2.md；req=${zip.requestId}）；../etc 与 /abs → 400/40021`,
    };
  });

  return { tmpVault: createdVault, cleanupNote: vaultsDir ? `临时 vault 目录 ${renamedVault} 保留至本轮结束` : '' };
}
