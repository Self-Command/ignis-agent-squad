'use strict';

const DESCRIPTOR = Object.freeze({
  id: 'dataview',
  name: 'Dataview',
  sourcePlugin: 'dataview',
  requiresBridge: true,
  ops: ['dataview.detect', 'dataview.query'],
});

// Availability probe used by capabilities and vault.info (short timeout, never throws).
async function dataviewState(plugin, vaultId, { timeoutMs = 800 } = {}) {
  if (!plugin.rpc || !plugin.rpc.isOnline(vaultId)) {
    return { available: false, unavailableReason: 'bridge_offline', detect: null };
  }
  try {
    const res = await plugin.rpc.call(vaultId, 'adapter.invoke', { adapterId: 'dataview', op: 'detect', args: {} }, timeoutMs);
    if (res && res.hasApi) return { available: true, unavailableReason: null, detect: res };
    return { available: false, unavailableReason: res && res.installed === false ? 'plugin_not_installed' : 'plugin_not_enabled', detect: res || null };
  } catch (e) {
    const message = String((e && e.message) || '');
    if (/\[PLUGIN_NOT_INSTALLED\]/.test(message)) return { available: false, unavailableReason: 'plugin_not_installed', detect: null };
    if (/\[PLUGIN_NOT_ENABLED\]/.test(message)) return { available: false, unavailableReason: 'plugin_not_enabled', detect: null };
    return { available: false, unavailableReason: 'bridge_offline', detect: null };
  }
}

module.exports = { DESCRIPTOR, dataviewState };
