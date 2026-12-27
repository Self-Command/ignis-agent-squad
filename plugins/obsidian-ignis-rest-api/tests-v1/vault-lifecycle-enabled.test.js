'use strict';

// Regression tests for O1-M / O1-D vault lifecycle: Ignis' /api/vault/rename and
// /api/vault/remove only touch the vault directory; they do not update this
// plugin's enabledVaults list (and Ignis' disable route rejects ids whose vault
// directory is already gone). vault.rename / vault.delete must migrate the list:
// disable the old id before the lifecycle call, enable the new id after a rename,
// and roll the disable back if the lifecycle call fails.

const test = require('node:test');
const assert = require('node:assert/strict');
const { makePlugin, makeTmp, withServer } = require('./helpers/harness');
const { makeError } = require('../server-plugin/lib/api-error');

const JSON_HEADERS = { 'Content-Type': 'application/json' };

function setup(opts = {}) {
  const enabled = opts.enabled || ['vault', 'other'];
  const dirs = {};
  for (const id of enabled) dirs[id] = makeTmp();
  const state = { enabled: [...enabled], unloaded: false };
  const calls = [];
  let plugin = null;
  let baseCtx = null;
  const admin = {
    calls,
    async pluginDisable(id, vault) {
      calls.push(['pluginDisable', id, vault]);
      if (opts.failDisable) throw opts.failDisable;
      state.enabled = state.enabled.filter((v) => v !== vault);
      if (state.enabled.length === 0) {
        // Ignis unloadPlugin() -> plugin.shutdown() nulls ctx/admin on the singleton.
        state.unloaded = true;
        plugin.ctx = null;
        plugin.admin = null;
      }
      return { ok: true };
    },
    async pluginEnable(id, vault) {
      calls.push(['pluginEnable', id, vault]);
      if (opts.failEnable && opts.failEnable(vault)) throw new Error(`enable failed for ${vault}`);
      if (!state.enabled.includes(vault)) state.enabled.push(vault);
      if (state.unloaded) {
        // Ignis loadPlugin() -> plugin.register() re-initialises the plugin.
        state.unloaded = false;
        plugin.ctx = baseCtx;
        plugin.admin = admin;
      }
      return { ok: true };
    },
    async vaultRename(vault, name) {
      calls.push(['vaultRename', vault, name]);
      if (opts.failRename) throw opts.failRename;
      dirs[name] = dirs[vault];
      delete dirs[vault];
      return { ok: true, id: name, path: `/vaults/${name}` };
    },
    async vaultRemove(vault) {
      calls.push(['vaultRemove', vault]);
      if (opts.failRemove) throw opts.failRemove;
      delete dirs[vault];
      return { ok: true };
    },
  };
  const snapshot = {};
  for (const [id, dir] of Object.entries(dirs)) snapshot[id] = dir;
  plugin = makePlugin({ vaults: snapshot, admin, config: opts.config || {} });
  baseCtx = plugin.ctx;
  plugin.ctx.getEnabledVaults = () => [...state.enabled];
  plugin.ctx.config.getVaultPath = (id) => dirs[id] || null;
  return { plugin, admin, state, dirs };
}

test('O1-M: vault.rename migrates enabledVaults (disable old -> rename -> enable new)', async () => {
  const { plugin, admin, state, dirs } = setup({ enabled: ['vault', 'other'] });
  await withServer(plugin, async (req) => {
    const res = await req({ method: 'POST', url: '/vaults/vault/rename', headers: JSON_HEADERS, body: { name: 'vault2' } });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { ok: true, id: 'vault2', path: '/vaults/vault2', renamed: true });
    assert.deepEqual(admin.calls, [
      ['pluginDisable', 'local-rest-api', 'vault'],
      ['vaultRename', 'vault', 'vault2'],
      ['pluginEnable', 'local-rest-api', 'vault2'],
    ]);
    assert.deepEqual(state.enabled, ['other', 'vault2']);
    assert.equal(state.unloaded, false);
    assert.equal(dirs.vault, undefined);
    assert.ok(dirs.vault2);
    const list = await req({ url: '/vaults' });
    assert.deepEqual(list.body.vaults, ['other', 'vault2']);
  });
});

test('O1-M: rename updates defaultVault when it named the old vault', async () => {
  const { plugin } = setup({ enabled: ['vault', 'other'], config: { defaultVault: 'vault' } });
  await withServer(plugin, async (req) => {
    const res = await req({ method: 'POST', url: '/vaults/vault/rename', headers: JSON_HEADERS, body: { name: 'vault2' } });
    assert.equal(res.status, 200);
    assert.equal(plugin.config.defaultVault, 'vault2');
    const list = await req({ url: '/vaults' });
    assert.deepEqual(list.body, { vaults: ['other', 'vault2'], defaultVault: 'vault2' });
  });
});

test('O1-M: rename to an already-enabled name is 409 before any admin call', async () => {
  const { plugin, admin, state } = setup({ enabled: ['vault', 'other'] });
  await withServer(plugin, async (req) => {
    const res = await req({ method: 'POST', url: '/vaults/vault/rename', headers: JSON_HEADERS, body: { name: 'other' } });
    assert.equal(res.status, 409);
    assert.equal(res.body.errorCode, 40922);
    assert.deepEqual(admin.calls, []);
    assert.deepEqual(state.enabled, ['vault', 'other']);
  });
});

test('O1-M: rename to the same name is a no-op without admin calls', async () => {
  const { plugin, admin } = setup({ enabled: ['vault', 'other'] });
  await withServer(plugin, async (req) => {
    const res = await req({ method: 'POST', url: '/vaults/vault/rename', headers: JSON_HEADERS, body: { name: 'vault' } });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.id, 'vault');
    assert.equal(res.body.renamed, false);
    assert.ok(res.body.path);
    assert.deepEqual(admin.calls, []);
  });
});

test('O1-M: a failed Ignis rename re-enables the old vault in enabledVaults', async () => {
  const { plugin, admin, state } = setup({ enabled: ['vault', 'other'], failRename: makeError('VAULT_ALREADY_EXISTS') });
  await withServer(plugin, async (req) => {
    const res = await req({ method: 'POST', url: '/vaults/vault/rename', headers: JSON_HEADERS, body: { name: 'vault2' } });
    assert.equal(res.status, 409);
    assert.equal(res.body.errorCode, 40922);
    assert.deepEqual(admin.calls, [
      ['pluginDisable', 'local-rest-api', 'vault'],
      ['vaultRename', 'vault', 'vault2'],
      ['pluginEnable', 'local-rest-api', 'vault'],
    ]);
    assert.deepEqual(state.enabled, ['other', 'vault']);
  });
});

test('O1-M: renaming the only enabled vault survives the mid-request plugin unload', async () => {
  const { plugin, admin, state } = setup({ enabled: ['vault'], config: { defaultVault: 'vault' } });
  await withServer(plugin, async (req) => {
    const res = await req({ method: 'POST', url: '/vaults/vault/rename', headers: JSON_HEADERS, body: { name: 'vault2' } });
    assert.equal(res.status, 200);
    assert.equal(res.body.id, 'vault2');
    assert.equal(res.body.renamed, true);
    assert.deepEqual(admin.calls, [
      ['pluginDisable', 'local-rest-api', 'vault'],
      ['vaultRename', 'vault', 'vault2'],
      ['pluginEnable', 'local-rest-api', 'vault2'],
    ]);
    assert.deepEqual(state.enabled, ['vault2']);
    assert.equal(state.unloaded, false);
    assert.ok(plugin.ctx, 'plugin re-registered for the new vault id');
    assert.ok(plugin.admin, 'admin handle restored by re-register');
    assert.equal(plugin.config.defaultVault, 'vault2');
    const list = await req({ url: '/vaults' });
    assert.deepEqual(list.body.vaults, ['vault2']);
  });
});

test('O1-D: vault.delete removes the vault from enabledVaults before removing it', async () => {
  const { plugin, admin, state } = setup({ enabled: ['vault', 'other'], config: { allowVaultDelete: true } });
  await withServer(plugin, async (req) => {
    const res = await req({ method: 'DELETE', url: '/vaults/vault?confirm=vault' });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { ok: true });
    assert.deepEqual(admin.calls, [
      ['pluginDisable', 'local-rest-api', 'vault'],
      ['vaultRemove', 'vault'],
    ]);
    assert.deepEqual(state.enabled, ['other']);
    const list = await req({ url: '/vaults' });
    assert.deepEqual(list.body.vaults, ['other']);
  });
});

test('O1-D: delete clears defaultVault when it named the deleted vault', async () => {
  const { plugin } = setup({ enabled: ['vault', 'other'], config: { allowVaultDelete: true, defaultVault: 'vault' } });
  await withServer(plugin, async (req) => {
    const res = await req({ method: 'DELETE', url: '/vaults/vault?confirm=vault' });
    assert.equal(res.status, 200);
    assert.equal(plugin.config.defaultVault, null);
  });
});

test('O1-D: a failed Ignis remove re-enables the vault in enabledVaults', async () => {
  const { plugin, admin, state } = setup({ enabled: ['vault', 'other'], config: { allowVaultDelete: true }, failRemove: makeError('UPSTREAM_UNAVAILABLE') });
  await withServer(plugin, async (req) => {
    const res = await req({ method: 'DELETE', url: '/vaults/vault?confirm=vault' });
    assert.equal(res.status, 503);
    assert.equal(res.body.errorCode, 50302);
    assert.deepEqual(admin.calls, [
      ['pluginDisable', 'local-rest-api', 'vault'],
      ['vaultRemove', 'vault'],
      ['pluginEnable', 'local-rest-api', 'vault'],
    ]);
    assert.deepEqual(state.enabled, ['other', 'vault']);
  });
});

test('O1-D: deleting the only enabled vault leaves the plugin unloaded', async () => {
  const { plugin, admin, state } = setup({ enabled: ['vault'], config: { allowVaultDelete: true } });
  await withServer(plugin, async (req) => {
    const res = await req({ method: 'DELETE', url: '/vaults/vault?confirm=vault' });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { ok: true });
    assert.deepEqual(admin.calls, [
      ['pluginDisable', 'local-rest-api', 'vault'],
      ['vaultRemove', 'vault'],
    ]);
    assert.deepEqual(state.enabled, []);
    assert.equal(state.unloaded, true);
    assert.equal(plugin.ctx, null);
    assert.equal(plugin.admin, null);
  });
});

test('O1-M/O1-D: a failed disable aborts before the destructive admin call', async () => {
  const { plugin, admin, state } = setup({ enabled: ['vault', 'other'], config: { allowVaultDelete: true }, failDisable: makeError('UPSTREAM_UNAVAILABLE') });
  await withServer(plugin, async (req) => {
    const rename = await req({ method: 'POST', url: '/vaults/vault/rename', headers: JSON_HEADERS, body: { name: 'vault2' } });
    assert.equal(rename.status, 503);
    const del = await req({ method: 'DELETE', url: '/vaults/vault?confirm=vault' });
    assert.equal(del.status, 503);
    assert.deepEqual(admin.calls, [
      ['pluginDisable', 'local-rest-api', 'vault'],
      ['pluginDisable', 'local-rest-api', 'vault'],
    ]);
    assert.deepEqual(state.enabled, ['vault', 'other']);
  });
});
