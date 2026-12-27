'use strict';

const catalog = require('./ops/catalog');
const { describeAdapters } = require('./adapters/registry');

async function buildCapabilities(plugin, vaultId) {
  const adapters = await describeAdapters(plugin, vaultId, { timeoutMs: 800 });
  const extensions = plugin.extensions ? plugin.extensions.summary().filter((e) => e.vaultId === vaultId) : [];
  return {
    apiVersion: '1',
    plugin: { id: 'local-rest-api', version: plugin.version },
    vault: vaultId,
    policy: {
      readOnly: plugin.config.readOnly === true,
      allowVaultDelete: plugin.config.allowVaultDelete === true,
      confirmDestructive: plugin.config.confirmDestructive !== false,
      adminEnabled: !(plugin.config.admin && plugin.config.admin.enabled === false),
      allowPublicRoutes: plugin.config.allowPublicRoutes === true,
    },
    coreOps: catalog.capabilitiesCoreOps(),
    adapters,
    extensions,
  };
}

module.exports = { buildCapabilities };
