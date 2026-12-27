'use strict';

// Regression guards for the browser companion's adapter responses against the
// real Obsidian / Dataview runtime shapes (no Obsidian runtime needed: the
// `obsidian` module is stubbed and the companion instance is driven directly).

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

const COMPANION = path.join(__dirname, '..', 'server-plugin', 'obsidian', 'src', 'companion.js');

function loadCompanion() {
  const obsidianStub = {
    Plugin: class Plugin {},
    Component: class Component {},
    MarkdownRenderer: {},
    prepareSimpleSearch: () => () => null,
    getAllTags: () => null,
  };
  const originalLoad = Module._load;
  Module._load = function patchedLoad(request) {
    if (request === 'obsidian') return obsidianStub;
    return originalLoad.apply(this, arguments);
  };
  try {
    delete require.cache[require.resolve(COMPANION)];
    return require(COMPANION);
  } finally {
    Module._load = originalLoad;
  }
}

const Companion = loadCompanion();

function makeInstance(app) {
  const instance = new Companion(app, { id: 'local-rest-api' });
  instance.app = app;
  instance.adapters = new Map();
  instance.registerAdapter('dataview', instance.dataviewAdapter());
  return instance;
}

function fakeApp(extra = {}) {
  return {
    vault: {
      getAbstractFileByPath: (p) => ({ path: p, name: p.split('/').pop(), extension: p.split('.').pop() }),
      getName: () => 'vault',
    },
    plugins: { plugins: {} },
    internalPlugins: { getPluginById: () => null },
    cli: { handlers: new Map() },
    ...extra,
  };
}

test('dataview adapter unwraps the Dataview 0.5.x Result wrapper for LIST and TABLE', async () => {
  const link = { path: 'QA/A.md', embed: false, type: 'file' };
  let result = { successful: true, value: { type: 'list', values: [link] } };
  const app = fakeApp();
  app.plugins.plugins.dataview = { api: { query: async () => result } };
  const instance = makeInstance(app);

  const list = await instance.dispatch('adapter.invoke', { adapterId: 'dataview', op: 'query', args: { query: 'LIST' } });
  assert.deepEqual(list, { type: 'list', values: [{ path: 'QA/A.md' }] });

  result = { successful: true, value: { type: 'table', headers: ['File', 'file.name'], values: [[link, 'A']] } };
  const table = await instance.dispatch('adapter.invoke', { adapterId: 'dataview', op: 'query', args: { query: 'TABLE file.name' } });
  assert.deepEqual(table, { type: 'table', headers: ['File', 'file.name'], rows: [[{ path: 'QA/A.md' }, 'A']] });
});

test('dataview adapter maps a failed Result wrapper to INVALID_DQL', async () => {
  const app = fakeApp();
  app.plugins.plugins.dataview = { api: { query: async () => ({ successful: false, value: 'Expected one of ...' }) } };
  const instance = makeInstance(app);
  await assert.rejects(
    () => instance.dispatch('adapter.invoke', { adapterId: 'dataview', op: 'query', args: { query: 'BROKEN' } }),
    (e) => /\[INVALID_DQL\]/.test(e.message) && /Expected one of/.test(e.message) && e.statusCode === 400,
  );
});

test('bases.query falls back to the Obsidian `base:query` CLI handler when Bases has no api.query', async () => {
  let seenArgv = null;
  global.window = {
    handleCli: async (argv) => {
      seenArgv = argv;
      return JSON.stringify([
        { path: 'A.md', '名称': 'A', status: 'draft' },
        { path: 'B.md', '名称': 'B', status: 'done' },
        { path: 'C.md', '名称': 'C', status: null },
      ]);
    },
  };
  try {
    const app = fakeApp({
      internalPlugins: { getPluginById: (id) => (id === 'bases' ? { instance: { id: 'bases' } } : null) },
      cli: { handlers: new Map([['base:query', {}]]) },
    });
    const instance = makeInstance(app);
    const res = await instance.dispatch('bases.query', { path: 'QA/lib.base', view: 'Table', limit: 1, offset: 1 });
    assert.deepEqual(seenArgv, ['base:query', 'path=QA/lib.base', 'view=Table', 'format=json']);
    assert.deepEqual(res.columns, [{ key: '名称', label: '名称' }, { key: 'status', label: 'status' }]);
    assert.deepEqual(res.rows, [{ '名称': 'B', status: 'done' }]);
    assert.equal(res.total, 3);
  } finally {
    delete global.window;
  }
});

test('bases.query reports 503 PLUGIN_NOT_ENABLED when neither api.query nor the base:query CLI handler exists', async () => {
  const app = fakeApp({ internalPlugins: { getPluginById: () => ({ instance: { id: 'bases' } }) } });
  const instance = makeInstance(app);
  await assert.rejects(
    () => instance.dispatch('bases.query', { path: 'QA/lib.base', view: 'Table' }),
    (e) => /\[PLUGIN_NOT_ENABLED\]/.test(e.message) && e.statusCode === 503,
  );
});

test('bases.query prefers a runtime api.query when one is provided', async () => {
  global.window = { handleCli: async () => { throw new Error('CLI must not be used when api.query exists'); } };
  try {
    const app = fakeApp({
      internalPlugins: {
        getPluginById: (id) => (id === 'bases'
          ? { instance: { api: { query: async () => ({ columns: [{ key: 'file.name' }], rows: [{ 'file.name': 'x.md' }], total: 1 }) } } }
          : null),
      },
      cli: { handlers: new Map() },
    });
    const instance = makeInstance(app);
    const res = await instance.dispatch('bases.query', { path: 'QA/lib.base', view: 'Table', limit: 10, offset: 0 });
    assert.deepEqual(res, { columns: [{ key: 'file.name' }], rows: [{ 'file.name': 'x.md' }], total: 1 });
  } finally {
    delete global.window;
  }
});
