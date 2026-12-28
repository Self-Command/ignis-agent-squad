'use strict';

const crypto = require('crypto');
const catalog = require('../ops/catalog');
const { makeError, isApiError, isVaultNameValid } = require('../api-error');
const { checkPath } = require('./paths');
const { evaluateConfirm } = require('./confirm');

function newRequestId() {
  return crypto.randomUUID();
}

// §1.3 vault resolution — ctx.getEnabledVaults() is the only trusted source.
function resolveVault(plugin, req, explicit) {
  const enabled = plugin.ctx.getEnabledVaults();
  const headerVault = req && typeof req.get === 'function' ? req.get('X-Ignis-Vault') : undefined;
  const queryVault = req && req.query ? req.query.vault : undefined;
  const requestedRaw = explicit !== undefined && explicit !== null && explicit !== ''
    ? explicit
    : (headerVault || queryVault || plugin.config.defaultVault);
  if (requestedRaw !== undefined && requestedRaw !== null && requestedRaw !== '') {
    const requested = Array.isArray(requestedRaw) ? requestedRaw[0] : String(requestedRaw);
    if (!enabled.includes(requested)) {
      throw makeError('VAULT_NOT_FOUND', `Vault '${requested}' is not enabled for this plugin.`);
    }
    return requested;
  }
  if (enabled.length === 1) return enabled[0];
  if (!enabled.length) throw makeError('NO_VAULT_ENABLED');
  throw makeError('VAULT_AMBIGUOUS', undefined, { hint: 'Supply the vault via X-Ignis-Vault, ?vault=, or the MCP vault argument.' });
}

// Ops declared `explicitVault` (server.plugins.enable/disable) take an explicit target vault
// that does not have to be in this plugin's enabled list yet. Omitted → normal §1.3 resolution.
function explicitVaultTarget(req, input) {
  const candidates = [input.vaultArg, input.params && input.params.vault, req && req.query ? req.query.vault : undefined];
  for (const raw of candidates) {
    if (raw === undefined || raw === null || raw === '') continue;
    return Array.isArray(raw) ? String(raw[0]) : String(raw);
  }
  return undefined;
}

function logLine(plugin, fields) {
  if (!plugin.ctx || typeof plugin.ctx.log !== 'function') return;
  try {
    plugin.ctx.log(JSON.stringify({
      ts: new Date().toISOString(),
      level: fields.outcome === 'ok' ? 'info' : 'warn',
      requestId: fields.requestId,
      op: fields.op,
      cells: fields.cells,
      transport: fields.transport,
      vault: fields.vault || null,
      outcome: fields.outcome,
      errorCode: fields.errorCode === undefined ? null : fields.errorCode,
      durationMs: fields.durationMs,
    }));
  } catch {
    // logging must never break a request
  }
}

// Runs one catalog op through the fixed guard pipeline (§2):
// auth (transport) → vault → op → readOnly → params/schema → path → confirm → policy → audit intent → handler → audit result.
async function runOp(plugin, opId, input = {}) {
  const started = Date.now();
  const requestId = input.requestId || newRequestId();
  const transport = input.transport || 'rest';
  const op = catalog.get(opId);
  const config = plugin.config;
  const audit = plugin.audit;
  const req = input.req || null;
  let vaultId = input.vaultId !== undefined && input.vaultId !== null ? input.vaultId : null;
  let params = {};
  let target = input.target || '';
  let confirmUsed = false;
  let phase = 'resolve';

  if (!op) throw makeError('NOT_FOUND', `Unknown operation: ${opId}`);

  const baseRecord = () => ({
    ts: new Date().toISOString(),
    requestId,
    op: op.op,
    cells: op.cells,
    vault: vaultId || null,
    target: target || '',
    confirmUsed: false,
    transport,
    auth: 'bearer',
    ...(input.extensionId ? { extensionId: input.extensionId } : {}),
    ...(input.remoteIp ? { remoteIp: input.remoteIp } : {}),
  });

  try {
    // 2. vault resolution
    if (op.requiresVault) {
      const explicit = op.explicitVault ? explicitVaultTarget(req, input) : undefined;
      if (explicit !== undefined) {
        if (!isVaultNameValid(explicit)) throw makeError('VAULT_NOT_FOUND');
        vaultId = explicit;
      } else if (input.vaultName !== undefined) {
        if (!isVaultNameValid(input.vaultName)) {
          throw makeError('INVALID_NAME', 'Vault name is not valid.', { details: { kind: 'vault_name' } });
        }
        vaultId = resolveVault(plugin, req, input.vaultName);
      } else if (!vaultId) {
        vaultId = resolveVault(plugin, req, input.vaultArg);
      }
    }

    // 4. read-only gate — runs before parameter validation so the result is deterministic.
    phase = 'readOnly';
    if (op.mutating && config.readOnly) {
      throw makeError('READ_ONLY_MODE', undefined, { details: { op: op.op, cells: op.cells } });
    }

    // Target resolution that must happen after the read-only gate (e.g. /active alias, /vault path).
    let resolved = null;
    if (typeof input.resolveTarget === 'function') {
      resolved = await input.resolveTarget({ vaultId });
    }

    // 5. parameters / schema
    phase = 'params';
    if (input.params !== undefined) {
      params = { ...(input.params || {}) };
    } else if (typeof input.parse === 'function') {
      params = (await input.parse({ vaultId, op, resolved })) || {};
    }
    if (resolved && typeof resolved === 'object') {
      if (resolved.path !== undefined) params = { ...params, path: resolved.path };
      params = { ...params, __resolved: resolved };
    }
    if (input.extraParams) params = { ...params, ...input.extraParams };
    if (!target && params.path !== undefined) target = String(params.path);

    // 6. path gate (structural + reserved + whitelist + allow/deny + symlink escape)
    phase = 'path';
    const vaultRoot = op.requiresVault && vaultId && plugin.ctx.config && typeof plugin.ctx.config.getVaultPath === 'function'
      ? plugin.ctx.config.getVaultPath(vaultId)
      : null;
    const normalized = {};
    for (const scope of op.pathScopes) {
      const raw = params[scope];
      if (raw === undefined || raw === null) continue;
      normalized[scope] = await checkPath(raw, {
        opId: op.op,
        scope,
        config,
        vaultRoot,
        mutating: op.mutating,
      });
    }
    if (Object.keys(normalized).length) {
      params = { ...params, ...normalized };
      if (!target) target = normalized.path || normalized.destination || normalized.pathPrefix || normalized.trashPath || '';
    }
    if (!target) {
      if (params.trashPath !== undefined) target = String(params.trashPath);
      else target = vaultId || '';
    }

    // 7. confirm gate
    phase = 'confirm';
    confirmUsed = evaluateConfirm({ opId: op.op, params, config, vaultId }).confirmUsed;

    // 8. functional policy gate (command allowlist, admin switch, …)
    phase = 'policy';
    if (op.policyGate) op.policyGate({ params, config, vaultId, plugin });
    if (op.admin && config.admin && config.admin.enabled === false) {
      throw makeError('ADMIN_DISABLED');
    }

    const context = {
      plugin,
      op,
      params,
      vaultId,
      vaultRoot,
      config,
      req,
      res: input.res || null,
      transport,
      requestId,
      audit,
      started,
      extension: input.extension || null,
    };

    // 9. audit intent (write ops, fail-closed)
    if (op.mutating && audit) {
      await audit.intent({ ...baseRecord(), confirmUsed, outcome: 'attempt', errorCode: null, durationMs: null });
    }

    // 10. handler
    phase = 'handler';
    const result = await op.handler(context);
    const durationMs = Date.now() - started;

    // 11. audit result
    if (audit && (op.mutating || (audit.reads && op.op !== 'audit.read'))) {
      await audit.result({ ...baseRecord(), confirmUsed, outcome: 'ok', errorCode: null, durationMs });
    }
    logLine(plugin, { requestId, op: op.op, cells: op.cells, transport, vault: vaultId, outcome: 'ok', errorCode: null, durationMs });
    return result;
  } catch (e) {
    const durationMs = Date.now() - started;
    const errorCode = isApiError(e) ? e.errorCode : (e && Number.isInteger(e.errorCode) ? e.errorCode : 50000);
    if (audit) {
      // Rejections and handler failures are recorded best-effort; the rejection itself is unchanged.
      await audit.result({ ...baseRecord(), confirmUsed, outcome: 'error', errorCode, durationMs });
    }
    logLine(plugin, { requestId, op: op.op, cells: op.cells, transport, vault: vaultId, outcome: 'error', errorCode, durationMs });
    void phase;
    throw e;
  }
}

// Runs a dynamic extension route/tool through the same audit + read-only + timeout rules.
async function runExtension(plugin, opId, input = {}) {
  const started = Date.now();
  const requestId = input.requestId || newRequestId();
  const transport = input.transport || 'rest';
  const baseOp = catalog.get(opId);
  const op = { op: opId, cells: baseOp ? baseOp.cells : ['O13-X'], mutating: input.mutating === true };
  const config = plugin.config;
  const audit = plugin.audit;
  let vaultId = input.vaultId || null;
  let confirmUsed = false;
  const baseRecord = () => ({
    ts: new Date().toISOString(),
    requestId,
    op: op.op,
    cells: op.cells,
    vault: vaultId || null,
    target: input.target || '',
    confirmUsed,
    transport,
    auth: 'bearer',
    extensionId: input.extensionId || null,
  });
  try {
    if (op.mutating && config.readOnly) {
      throw makeError('READ_ONLY_MODE', undefined, {
        details: opId === 'extension.route' ? { op: op.op, cells: op.cells, reason: 'extension_route_not_readonly' } : { op: op.op, cells: op.cells },
      });
    }
    if (op.mutating && audit) await audit.intent({ ...baseRecord(), outcome: 'attempt', errorCode: null, durationMs: null });
    const result = await input.execute();
    const durationMs = Date.now() - started;
    if (audit) await audit.result({ ...baseRecord(), outcome: 'ok', errorCode: null, durationMs });
    logLine(plugin, { requestId, op: op.op, cells: op.cells, transport, vault: vaultId, outcome: 'ok', errorCode: null, durationMs });
    return result;
  } catch (e) {
    const durationMs = Date.now() - started;
    const errorCode = isApiError(e) ? e.errorCode : 50000;
    if (audit) await audit.result({ ...baseRecord(), outcome: 'error', errorCode, durationMs });
    logLine(plugin, { requestId, op: op.op, cells: op.cells, transport, vault: vaultId, outcome: 'error', errorCode, durationMs });
    throw e;
  }
}

module.exports = { runOp, runExtension, resolveVault, newRequestId, logLine };
