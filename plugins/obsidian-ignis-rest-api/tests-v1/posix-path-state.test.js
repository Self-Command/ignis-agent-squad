'use strict';

// Regression: on POSIX, stat("a.md/heading/Title") throws ENOTDIR when an ancestor
// segment is a regular file (Windows reports ENOENT). URL-targeted reads/writes must
// resolve on both platforms. This test emulates POSIX ENOTDIR on any host.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makePlugin, makeTmp, withServer } = require('./helpers/harness');

function installPosixPathState(plugin) {
  const original = plugin.service.pathState.bind(plugin.service);
  plugin.service.pathState = async (vaultId, rel) => {
    const parts = String(rel).split('/').filter((p) => p !== '');
    for (let i = 1; i < parts.length; i++) {
      const prefix = parts.slice(0, i).join('/');
      let st = null;
      try { st = await original(vaultId, prefix); } catch { st = null; }
      if (st && st.isFile()) {
        const e = new Error(`ENOTDIR: not a directory, stat '${rel}'`);
        e.code = 'ENOTDIR';
        throw e;
      }
    }
    return original(vaultId, rel);
  };
}

test('POSIX ENOTDIR: URL-targeted read/write resolve when an ancestor segment is a file', async () => {
  const dir = makeTmp();
  const plugin = makePlugin({ vaults: { vault: dir } });
  fs.mkdirSync(path.join(dir, 'notes'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'notes', 'a.md'), '---\nstatus: draft\n---\n# Title\n\nbody\n\npara ^blk\n');
  installPosixPathState(plugin);

  await withServer(plugin, async (req) => {
    const heading = await req({ url: '/vault/notes/a.md/heading/Title' });
    assert.equal(heading.status, 200);
    assert.match(heading.raw.toString(), /body/);

    const frontmatter = await req({ url: '/vault/notes/a.md/frontmatter/status' });
    assert.equal(frontmatter.status, 200);
    assert.equal(frontmatter.body, 'draft');

    const block = await req({ url: '/vault/notes/a.md/block/blk' });
    assert.equal(block.status, 200);
    assert.match(block.raw.toString(), /para/);

    const targetedPut = await req({ method: 'PUT', url: '/vault/notes/a.md/heading/Title', headers: { 'Content-Type': 'text/markdown', body: 'replaced\n' } });
    assert.equal(targetedPut.status, 200);
    assert.match(targetedPut.raw.toString(), /replaced/);

    const missingUnderFile = await req({ url: '/vault/notes/a.md/not-a-target/x' });
    assert.equal(missingUnderFile.status, 404);
    assert.equal(missingUnderFile.body.errorCode, 40400);

    const deleteTarget = await req({ method: 'DELETE', url: '/vault/notes/a.md/heading/Title' });
    assert.equal(deleteTarget.status, 405);
    assert.equal(deleteTarget.body.errorCode, 40500);
  });
});
