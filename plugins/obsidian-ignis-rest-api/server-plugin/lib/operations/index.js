'use strict';

// Registers every operation in the catalog exactly once.
const { registerCoreOps } = require('./core');
const { registerSemanticOps } = require('./semantic');
const { registerPluginAndExtensionOps } = require('./plugins');
const { registerServerOps } = require('./server');

let registered = false;

function registerAll() {
  if (registered) return;
  registered = true;
  registerCoreOps();
  registerSemanticOps();
  registerPluginAndExtensionOps();
  registerServerOps();
}

registerAll();

module.exports = require('../ops/catalog');
