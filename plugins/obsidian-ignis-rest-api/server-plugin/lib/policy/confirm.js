'use strict';

const { normalizeRelativePath } = require('../vault');
const { makeError } = require('../api-error');

function isTrue(v) {
  return v === true || v === 'true';
}

// Target identifier for confirmation, or null when the operation is recoverable.
function confirmTarget({ opId, params, vaultId }) {
  if (opId === 'vault.delete') return vaultId || null;
  if ((opId === 'file.delete' || opId === 'folder.delete') && isTrue(params.permanent)) {
    return normalizeRelativePath(params.path || '');
  }
  if (opId === 'trash.purge') {
    if (isTrue(params.all)) return vaultId || null;
    if (params.trashPath !== undefined && params.trashPath !== null && params.trashPath !== '') {
      return normalizeRelativePath(String(params.trashPath));
    }
  }
  return null;
}

// Returns { confirmUsed }. Throws 40303 / 40092 / 40093.
function evaluateConfirm({ opId, params, config, vaultId }) {
  if (opId === 'vault.delete' && !config.allowVaultDelete) {
    throw makeError('VAULT_DELETE_DISABLED');
  }
  const target = confirmTarget({ opId, params, vaultId });
  if (target === null) return { confirmUsed: false };
  if (config.confirmDestructive === false) return { confirmUsed: false };
  const submitted = params.confirm;
  if (submitted === undefined || submitted === null || submitted === '') {
    throw makeError('CONFIRM_REQUIRED', undefined, { details: { op: opId, target } });
  }
  if (String(submitted) !== target) {
    throw makeError('CONFIRM_MISMATCH', undefined, { details: { op: opId, target } });
  }
  return { confirmUsed: true };
}

module.exports = { confirmTarget, evaluateConfirm };
