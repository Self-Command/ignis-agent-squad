// O11 Obsidian Plugin + O14 Ignis Server runtime acceptance (R-AC-O11*, R-AC-O14*).
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { WORKSPACE } from './harness.mjs';

export const cells = ['O11-R', 'O11-W', 'O11-E', 'O14-R', 'O14-W', 'O14-E', 'O14-X'];

const FIXTURE_ID = 'qa-fixture';
const FIXTURE_MANIFEST = { id: FIXTURE_ID, name: 'QA Fixture Plugin', version: '1.0.0', author: 'NIGHTSHIFT QA' };

export async function run(ctx, state = {}) {
  const vault = ctx.config.qaVault;
  const vaultsDir = state.vaultsDir || process.env.IGNIS_QA_VAULTS_DIR || null;
  const fixtureDir = vaultsDir ? path.join(vaultsDir, vault, '.obsidian', 'plugins', FIXTURE_ID) : null;

  let createdCorePlugins = false;
  const corePluginsFile = vaultsDir ? path.join(vaultsDir, vault, '.obsidian', 'core-plugins.json') : null;
  if (fixtureDir) {
    fs.mkdirSync(fixtureDir, { recursive: true });
    fs.writeFileSync(path.join(fixtureDir, 'manifest.json'), JSON.stringify(FIXTURE_MANIFEST, null, 2));
  }
  if (corePluginsFile && !fs.existsSync(corePluginsFile)) {
    fs.mkdirSync(path.dirname(corePluginsFile), { recursive: true });
    fs.writeFileSync(corePluginsFile, JSON.stringify(['file-explorer']));
    createdCorePlugins = true;
  }

  // ---------- O11-R ----------
  await ctx.cell('O11-R', async () => {
    const res = await ctx.rest('GET', '/plugins');
    if (res.status === 503 && res.json?.errorCode === 50301) {
      return { result: 'BLOCKED', evidence: `GET /plugins → 503/50301 BRIDGE_OFFLINE（req=${res.requestId}）；需在线浏览器标签页` };
    }
    ctx.assertOk(res, 'plugin.list');
    const items = res.json.items;
    assert.ok(Array.isArray(items) && items.length > 0, 'plugin list non-empty');
    for (const p of items) {
      assert.ok(typeof p.id === 'string' && typeof p.name === 'string');
      assert.equal(typeof p.enabled, 'boolean');
      assert.equal(typeof p.hasApi, 'boolean');
    }
    const ids = new Set(items.map((p) => p.id));
    for (const coreId of ['file-explorer', 'backlink', 'canvas', 'command-palette']) {
      assert.ok(ids.has(coreId), `core plugin ${coreId} listed`);
    }
    // enabled flags must match core-plugins.json (what Obsidian settings itself writes)
    const cfg = await ctx.rest('GET', '/plugins/config?file=core-plugins.json');
    ctx.assertOk(cfg, 'core-plugins.json');
    let compared = 0;
    for (const p of items.filter((x) => x.isCore)) {
      const want = cfg.json.config && cfg.json.config[p.id];
      if (typeof want === 'boolean') {
        assert.equal(p.enabled, want, `core plugin ${p.id} enabled mismatch`);
        compared += 1;
      }
    }
    // Dataview absent in this vault → must not report hasApi=true for it
    const dataview = items.find((p) => p.id === 'dataview');
    if (dataview) assert.equal(dataview.hasApi, dataview.enabled, 'dataview hasApi reflects enabled');
    else assert.equal(items.some((p) => p.hasApi === true && p.id === 'dataview'), false);
    return {
      evidence: `GET /plugins → 200，${items.length} 个插件（${compared} 个核心插件 enabled 与 core-plugins.json 逐项一致；Dataview ${dataview ? '存在' : '未安装 → hasApi 不适用'}；hasApi=true 的插件 ${items.filter((p) => p.hasApi).map((p) => p.id).join(',') || '无'}，req=${res.requestId}）`,
    };
  });

  // ---------- O11-W ----------
  await ctx.cell('O11-W', async () => {
    if (!fixtureDir) throw new Error('IGNIS_QA_VAULTS_DIR not set; cannot create QA fixture plugin manifest for offline enable/disable');
    // enable (offline → config guard on community-plugins.json)
    const en = await ctx.rest('POST', `/plugins/${FIXTURE_ID}/enable`);
    ctx.assertOk(en, 'plugin.enable offline');
    assert.equal(en.json.enabled, true);
    assert.equal(en.json.needsReload, true);
    assert.equal(en.json.already, false);
    const cpFile = await ctx.rest('GET', '/vault/.obsidian/community-plugins.json');
    ctx.assertOk(cpFile, 'read community-plugins.json');
    assert.ok(JSON.parse(cpFile.text).includes(FIXTURE_ID), `community-plugins.json=${cpFile.text}`);
    const en2 = await ctx.rest('POST', `/plugins/${FIXTURE_ID}/enable`);
    ctx.assertOk(en2, 'plugin.enable idempotent');
    assert.equal(en2.json.already, true);
    const dis = await ctx.rest('POST', `/plugins/${FIXTURE_ID}/disable`);
    ctx.assertOk(dis, 'plugin.disable');
    assert.equal(dis.json.enabled, false);
    const cpAfter = await ctx.rest('GET', '/vault/.obsidian/community-plugins.json');
    assert.ok(!JSON.parse(cpAfter.text).includes(FIXTURE_ID), `community-plugins.json after disable=${cpAfter.text}`);
    // unknown plugin / invalid id / core plugin
    const unknown = await ctx.rest('POST', '/plugins/no-such-qa-plugin/enable');
    ctx.assertError(unknown, 404, 40403, 'unknown plugin');
    const badId = await ctx.rest('POST', '/plugins/Bad%20Id!/enable');
    assert.equal(badId.status, 400, `bad plugin id → 400 (got ${badId.status})`);
    const core = await ctx.rest('POST', '/plugins/file-explorer/enable');
    ctx.assertError(core, 400, 40091, 'core plugin must use config');
    // settings get/set (merge + backup + needsReload)
    const sGet0 = await ctx.rest('GET', `/plugins/${FIXTURE_ID}/settings`);
    ctx.assertOk(sGet0, 'settings.get initial');
    assert.equal(sGet0.json.exists, false);
    assert.equal(sGet0.json.settings, null);
    const sSet1 = await ctx.rest('PUT', `/plugins/${FIXTURE_ID}/settings`, { body: { settings: { a: 1, b: 2 } } });
    ctx.assertOk(sSet1, 'settings.set 1');
    assert.deepEqual(sSet1.json.settings, { a: 1, b: 2 });
    assert.equal(sSet1.json.needsReload, true);
    assert.equal(sSet1.json.path, `.obsidian/plugins/${FIXTURE_ID}/data.json`);
    const sSet2 = await ctx.rest('PUT', `/plugins/${FIXTURE_ID}/settings`, { body: { settings: { b: null, c: 3 } } });
    ctx.assertOk(sSet2, 'settings.set merge');
    assert.deepEqual(sSet2.json.settings, { a: 1, c: 3 });
    assert.ok(sSet2.json.backup, 'backup id created');
    const dataFile = await ctx.rest('GET', `/vault/.obsidian/plugins/${FIXTURE_ID}/data.json`);
    ctx.assertOk(dataFile, 'read data.json');
    assert.deepEqual(JSON.parse(dataFile.text), { a: 1, c: 3 });
    // config get/set whitelist
    const cfgGet = await ctx.rest('GET', '/plugins/config?file=appearance.json');
    ctx.assertOk(cfgGet, 'config.get appearance.json');
    assert.equal(cfgGet.json.file, 'appearance.json');
    const nonWl = await ctx.rest('GET', '/plugins/config?file=app.json');
    ctx.assertError(nonWl, 403, 40302, 'non-whitelisted config file');
    const nonWlWrite = await ctx.rest('PUT', '/vault/.obsidian/app.json', { body: {}, headers: { 'Content-Type': 'application/json' } });
    ctx.assertError(nonWlWrite, 403, 40302, 'non-whitelisted .obsidian write');
    const patchCfg = await ctx.rest('PATCH', '/vault/.obsidian/types.json', {
      body: { operation: 'replace', targetType: 'heading', target: ['x'], content: 'y' },
      headers: { 'Content-Type': 'application/json' },
    });
    ctx.assertError(patchCfg, 400, 40091, 'note.patch on .obsidian config rejected');
    return {
      evidence: `离线 enable → community-plugins.json 含 ${FIXTURE_ID} + needsReload=true（req=${en.requestId}），重复 already=true，disable 移除；未知插件 404/40403、核心插件 400/40091、非法 id 400；settings merge/备份/needsReload 正确（req=${sSet2.requestId}）；非白名单 .obsidian 文件 → 403/40302，patch config → 400/40091`,
    };
  });

  // ---------- O11-E ----------
  await ctx.cell('O11-E', async () => {
    const list = await ctx.rest('GET', `/plugins/backups?target=${FIXTURE_ID}`);
    ctx.assertOk(list, 'backup.list');
    assert.ok(list.json.items.length >= 1, `backups: ${JSON.stringify(list.json)}`);
    const latest = list.json.items[0];
    assert.match(latest.backupId, /^\d{8}T\d{6}\d{3}Z-[a-z0-9]{4}$/);
    // change data.json, then restore latest backup → bytes identical to backup state
    const dataBefore = (await ctx.rest('GET', `/vault/.obsidian/plugins/${FIXTURE_ID}/data.json`)).text;
    await ctx.rest('PUT', `/plugins/${FIXTURE_ID}/settings`, { body: { settings: { changed: true } } }).then((r) => ctx.assertOk(r, 'mutate settings'));
    assert.notEqual((await ctx.rest('GET', `/vault/.obsidian/plugins/${FIXTURE_ID}/data.json`)).text, dataBefore);
    const restore = await ctx.rest('POST', '/plugins/backups/restore', { body: { target: FIXTURE_ID, backupId: latest.backupId } });
    ctx.assertOk(restore, 'backup.restore');
    assert.equal(restore.json.restoredFrom, latest.backupId);
    assert.equal(restore.json.needsReload, true);
    const dataRestored = (await ctx.rest('GET', `/vault/.obsidian/plugins/${FIXTURE_ID}/data.json`)).text;
    // The newest backup captured the pre-merge state {a:1,b:2}; restore must bring it back verbatim.
    assert.deepEqual(JSON.parse(dataRestored), { a: 1, b: 2 }, `restored data.json=${dataRestored}`);
    let byteNote = 'state match';
    if (process.env.IGNIS_QA_DATA_DIR) {
      const backupBytes = fs.readFileSync(
        path.join(process.env.IGNIS_QA_DATA_DIR, 'backups', 'plugins', FIXTURE_ID, `${latest.backupId}.json`),
        'utf8',
      );
      assert.equal(dataRestored, backupBytes, 'restored file is byte-identical to backup');
      byteNote = 'byte-identical to backup file';
    }
    const missing = await ctx.rest('POST', '/plugins/backups/restore', { body: { target: FIXTURE_ID, backupId: '20990101T000000000Z-zzzz' } });
    ctx.assertError(missing, 404, 40400, 'unknown backupId');
    const badTarget = await ctx.rest('GET', '/plugins/backups?target=nope');
    ctx.assertError(badTarget, 404, 40403, 'unknown backup target');
    return {
      evidence: `backup.list 返回 ${list.json.items.length} 个备份（最新 ${latest.backupId}，req=${list.requestId}）；restore 后 data.json 恢复为 {a:1,b:2} 且 ${byteNote}（needsReload=true）；未知 backupId → 404/40400、未知 target → 404/40403`,
    };
  });

  // ---------- O14-R ----------
  await ctx.cell('O14-R', async () => {
    const settings = await ctx.rest('GET', '/server/settings');
    ctx.assertOk(settings, 'server.settings.get');
    const keys = Object.keys(settings.json.settings).sort();
    const allowed = ['contentCacheBytes', 'directFetchHosts', 'ignoreRules', 'inputCacheBytes', 'inputCacheTtlMs', 'maxBodyBytes', 'proxyAllowlist', 'proxyMode', 'tabTitle', 'trustedVaults', 'writeCoalesceMs'].sort();
    assert.deepEqual(keys, allowed, `whitelist keys: ${keys.join(',')}`);
    for (const secretKey of ['allowedHosts', 'wsOrigins', 'proxyAllowPrivate', 'ignoreSuggestions']) {
      assert.equal(secretKey in settings.json.settings, false, `settings must not expose ${secretKey}`);
    }
    const plugins = await ctx.rest('GET', '/server/plugins');
    ctx.assertOk(plugins, 'server.plugins.list');
    const local = plugins.json.items.find((p) => p.id === 'local-rest-api');
    assert.ok(local, 'local-rest-api listed');
    assert.ok(local.enabledVaults.includes(vault), `enabledVaults=${JSON.stringify(local.enabledVaults)}`);
    assert.ok(local.loaded === true, 'local-rest-api loaded');
    return {
      evidence: `GET /server/settings 仅白名单 11 键（无 allowedHosts/wsOrigins/proxyAllowPrivate，req=${settings.requestId}）；/server/plugins 含 local-rest-api enabledVaults=[${vault}] loaded=true`,
    };
  });

  // ---------- O14-W ----------
  await ctx.cell('O14-W', async () => {
    const before = (await ctx.rest('GET', '/server/settings')).json.settings;
    const set1 = await ctx.rest('PATCH', '/server/settings', { body: { settings: { tabTitle: 'note' } } });
    ctx.assertOk(set1, 'settings update tabTitle');
    assert.equal(set1.json.settings.tabTitle, 'note');
    const read1 = (await ctx.rest('GET', '/server/settings')).json.settings;
    assert.equal(read1.tabTitle, 'note');
    const nextCoalesce = before.writeCoalesceMs === 7 ? 8 : 7;
    const set2 = await ctx.rest('PATCH', '/server/settings', { body: { settings: { writeCoalesceMs: nextCoalesce } } });
    ctx.assertOk(set2, 'settings update writeCoalesceMs');
    assert.equal((await ctx.rest('GET', '/server/settings')).json.settings.writeCoalesceMs, nextCoalesce);
    // restore originals
    await ctx.rest('PATCH', '/server/settings', { body: { settings: { tabTitle: before.tabTitle, writeCoalesceMs: before.writeCoalesceMs } } }).then((r) => ctx.assertOk(r, 'restore settings'));
    // server plugin enable / disable (headless-sync; never toggle local-rest-api itself)
    const en = await ctx.rest('POST', '/server/plugins/headless-sync/enable');
    ctx.assertOk(en, 'server plugin enable');
    assert.equal(en.json.enabled, true);
    const listOn = await ctx.rest('GET', '/server/plugins');
    assert.ok(listOn.json.items.find((p) => p.id === 'headless-sync').enabledVaults.includes(vault));
    const dis = await ctx.rest('POST', '/server/plugins/headless-sync/disable');
    ctx.assertOk(dis, 'server plugin disable');
    const listOff = await ctx.rest('GET', '/server/plugins');
    assert.ok(!listOff.json.items.find((p) => p.id === 'headless-sync').enabledVaults.includes(vault));
    const unknown = await ctx.rest('POST', '/server/plugins/no-such-server-plugin/enable');
    ctx.assertError(unknown, 404, 40403, 'unknown server plugin');
    return {
      evidence: `tabTitle→note、writeCoalesceMs→${nextCoalesce} 读回生效并已还原（req=${set1.requestId}）；headless-sync 按 vault 启用/停用后 /server/plugins enabledVaults 反映变化（req=${en.requestId}）；未知插件 → 404/40403`,
    };
  });

  // ---------- O14-E ----------
  await ctx.cell('O14-E', async () => {
    const before = (await ctx.rest('GET', '/server/settings')).json.settings;
    const cases = [
      [{ proxyMode: 'everything' }, 'proxyMode'],
      [{ tabTitle: 'nope' }, 'tabTitle'],
      [{ writeCoalesceMs: -1 }, 'writeCoalesceMs'],
      [{ maxBodyBytes: 0 }, 'maxBodyBytes'],
      [{ proxyAllowlist: ['  '] }, 'proxyAllowlist'],
      [{ nope: 1 }, 'settings'],
    ];
    const results = [];
    for (const [settings, field] of cases) {
      const res = await ctx.rest('PATCH', '/server/settings', { body: { settings } });
      ctx.assertError(res, 400, 40091, `invalid settings ${field}`);
      assert.equal(res.json.details?.field, field, `details.field for ${field}: ${JSON.stringify(res.json.details)}`);
      results.push(field);
    }
    const after = (await ctx.rest('GET', '/server/settings')).json.settings;
    assert.deepEqual(after, before, 'no partial effect from invalid updates');
    return {
      evidence: `6 类非法值（enum/负值/越界/空白列表/未知键）→ 400/40091 且 details.field 正确；GET 回读设置未变化`,
    };
  });

  // ---------- O14-X ----------
  await ctx.cell('O14-X', async () => {
    const attempts = [
      ['GET', '/api/exec'],
      ['POST', '/api/exec'],
      ['POST', '/api/proxy'],
      ['POST', '/exec'],
      ['POST', '/proxy'],
    ];
    const seen = [];
    for (const [method, p] of attempts) {
      const res = await ctx.rest(method, p, method === 'POST' ? { body: {} } : {});
      ctx.assertError(res, 404, 40400, `${method} ${p}`);
      seen.push(`${p}→404/40400`);
    }
    return {
      evidence: `真实 Ignis 插件表面 ${seen.join('、')}（req=${ctx.requestIds.at(-1)?.requestId}）；无 exec/proxy 代理入口`,
    };
  });

  if (fixtureDir) {
    try {
      fs.rmSync(fixtureDir, { recursive: true, force: true });
      if (createdCorePlugins && corePluginsFile) fs.rmSync(corePluginsFile, { force: true });
    } catch {
      // best-effort fixture cleanup
    }
  }
}
