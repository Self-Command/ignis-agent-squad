'use strict';

const catalog = require('../ops/catalog');
const dataview = require('./dataview');

const descriptors = new Map();

function register(descriptor) {
  if (!descriptor || typeof descriptor.id !== 'string') throw new Error('Adapter descriptor requires an id');
  descriptors.set(descriptor.id, descriptor);
}
function get(id) { return descriptors.get(id) || null; }
function list() { return [...descriptors.values()]; }

// E2: a new adapter is a descriptor registration + a companion handler; no core routing changes.
register(dataview.DESCRIPTOR);

async function describeAdapters(plugin, vaultId, options = {}) {
  const out = [];
  for (const descriptor of list()) {
    let state;
    if (descriptor.id === 'dataview') state = await dataview.dataviewState(plugin, vaultId, options);
    else state = { available: true, unavailableReason: null };
    out.push({
      id: descriptor.id,
      name: descriptor.name,
      sourcePlugin: descriptor.sourcePlugin,
      available: state.available,
      unavailableReason: state.unavailableReason,
      operations: descriptor.ops.map((opId) => catalog.describe(catalog.get(opId))).filter(Boolean),
    });
  }
  return out;
}

module.exports = { register, get, list, describeAdapters };
