'use strict';

// Fork-local error taxonomy. Upstream errors.js stays untouched; new codes live here
// and reuse upstream ApiError so both transports map them the same way.
const { ApiError, ERROR_CODES, ERROR_MESSAGES } = require('./errors');

const CODES = Object.freeze({
  // upstream codes referenced by the fork (names mirror errors.js)
  INVALID_FRONTMATTER: 40005,
  TEXT_CONTENT_TYPE_REQUIRED: 40010,
  CONTENT_TYPE_REQUIRED: 40011,
  INVALID_CONTENT_TYPE: 40012,
  INVALID_CONTENT_FOR_CONTENT_TYPE: 40015,
  MISSING_DESTINATION: 40020,
  PATH_TRAVERSAL_NOT_ALLOWED: 40021,
  INVALID_DESTINATION: 40022,
  INVALID_WITHIN: 40023,
  MISSING_TARGET_TYPE: 40053,
  INVALID_TARGET_TYPE: 40054,
  MISSING_TARGET: 40055,
  MISSING_OPERATION: 40056,
  INVALID_OPERATION: 40057,
  INVALID_TARGET: 40058,
  INVALID_TARGET_SCOPE: 40059,
  INVALID_FILTER_QUERY: 40070,
  PATCH_FAILED: 40080,
  INVALID_PATCH_INSTRUCTION: 40081,
  INVALID_PATCH_VERSION: 40082,
  HEADER_TARGETING_REQUIRES_V1: 40083,
  PATCH_HEADER_TARGETING_REQUIRES_EXPLICIT_VERSION: 40084,
  INVALID_SEARCH: 40090,
  API_KEY_AUTHORIZATION_REQUIRED: 40101,
  NOT_FOUND: 40400,
  METHOD_NOT_ALLOWED: 40500,
  METHOD_VALID_ONLY_FOR_FILES: 40510,
  CONFLICT: 40900,
  DESTINATION_ALREADY_EXISTS: 40920,
  TLS_CERT_NOT_SUPPORTED: 41000,
  REQUEST_TOO_LARGE: 41300,
  CONFLICTING_TARGET_SPECIFICATION: 42200,
  SIMPLE_SEARCH_PREP_FAILED: 50010,
  FILE_OPERATION_FAILED: 50020,
  // fork codes
  VALIDATION_FAILED: 40091,
  CONFIRM_REQUIRED: 40092,
  CONFIRM_MISMATCH: 40093,
  INVALID_JSON: 40094,
  INVALID_YAML: 40095,
  INVALID_NAME: 40096,
  VAULT_AMBIGUOUS: 40097,
  READ_ONLY_MODE: 40301,
  PATH_FORBIDDEN: 40302,
  VAULT_DELETE_DISABLED: 40303,
  COMMAND_NOT_ALLOWED: 40304,
  PUBLIC_ROUTE_DISABLED: 40305,
  ADMIN_DISABLED: 40306,
  VAULT_NOT_FOUND: 40401,
  TARGET_NOT_FOUND: 40402,
  PLUGIN_NOT_FOUND: 40403,
  FOLDER_NOT_EMPTY: 40921,
  VAULT_ALREADY_EXISTS: 40922,
  STALE_VERSION: 40930,
  PAYLOAD_TOO_LARGE: 41310,
  REFRESH_COOLDOWN: 42900,
  INTERNAL_ERROR: 50000,
  BACKUP_FAILED: 50050,
  NO_VAULT_ENABLED: 50300,
  BRIDGE_OFFLINE: 50301,
  UPSTREAM_UNAVAILABLE: 50302,
  PLUGIN_NOT_ENABLED: 50303,
  PLUGIN_NOT_INSTALLED: 50304,
  AUDIT_UNAVAILABLE: 50305,
  BRIDGE_TIMEOUT: 50401,
  UPSTREAM_TIMEOUT: 50402,
});

const MESSAGES = Object.freeze({
  [CODES.VALIDATION_FAILED]: 'Request validation failed.',
  [CODES.CONFIRM_REQUIRED]: 'This operation requires an explicit confirm value equal to the target identifier.',
  [CODES.CONFIRM_MISMATCH]: 'The confirm value does not match the target identifier.',
  [CODES.INVALID_JSON]: 'Request body is not valid JSON.',
  [CODES.INVALID_YAML]: 'YAML content is not valid.',
  [CODES.INVALID_NAME]: 'Name syntax is not valid.',
  [CODES.VAULT_AMBIGUOUS]: 'Multiple vaults are enabled; specify a vault.',
  [CODES.READ_ONLY_MODE]: 'The plugin is in read-only mode; mutating operations are rejected.',
  [CODES.PATH_FORBIDDEN]: 'Path is forbidden by the path policy.',
  [CODES.VAULT_DELETE_DISABLED]: 'Vault deletion is disabled (allowVaultDelete=false).',
  [CODES.COMMAND_NOT_ALLOWED]: 'The command is not in the configured commandAllowlist.',
  [CODES.PUBLIC_ROUTE_DISABLED]: 'Public extension routes are disabled (allowPublicRoutes=false).',
  [CODES.ADMIN_DISABLED]: 'The Ignis loopback admin adapter is disabled (admin.enabled=false).',
  [CODES.VAULT_NOT_FOUND]: 'Vault not found or not enabled.',
  [CODES.TARGET_NOT_FOUND]: 'Target not found.',
  [CODES.PLUGIN_NOT_FOUND]: 'Plugin not found.',
  [CODES.FOLDER_NOT_EMPTY]: 'Folder is not empty; pass recursive=true to delete it.',
  [CODES.VAULT_ALREADY_EXISTS]: 'A vault with that name already exists.',
  [CODES.STALE_VERSION]: 'Document version does not match ifMatch.',
  [CODES.PAYLOAD_TOO_LARGE]: 'Payload is larger than the allowed limit.',
  [CODES.REFRESH_COOLDOWN]: 'Vault was refreshed recently; retry after the cooldown.',
  [CODES.INTERNAL_ERROR]: 'Internal error.',
  [CODES.BACKUP_FAILED]: 'Could not write the pre-change backup; the write was refused.',
  [CODES.NO_VAULT_ENABLED]: 'No vaults are enabled.',
  [CODES.BRIDGE_OFFLINE]: 'The Ignis browser tab for this vault is not connected.',
  [CODES.UPSTREAM_UNAVAILABLE]: 'The Ignis loopback management API is unavailable.',
  [CODES.PLUGIN_NOT_ENABLED]: 'The required Obsidian plugin is not enabled or exposes no API.',
  [CODES.PLUGIN_NOT_INSTALLED]: 'The required Obsidian plugin is not installed.',
  [CODES.AUDIT_UNAVAILABLE]: 'Audit log is unavailable; mutating operation refused (fail-closed).',
  [CODES.BRIDGE_TIMEOUT]: 'The Ignis browser tab did not answer in time.',
  [CODES.UPSTREAM_TIMEOUT]: 'The Ignis loopback management API did not answer in time.',
});

function resolveCode(codeOrName) {
  if (typeof codeOrName === 'number') return codeOrName;
  if (Object.prototype.hasOwnProperty.call(CODES, codeOrName)) return CODES[codeOrName];
  if (Object.prototype.hasOwnProperty.call(ERROR_CODES, codeOrName)) return ERROR_CODES[codeOrName];
  throw new Error(`Unknown error code: ${codeOrName}`);
}

function makeError(codeOrName, message, extra = {}) {
  const errorCode = resolveCode(codeOrName);
  const statusCode = Math.floor(errorCode / 100);
  const err = new ApiError(message || MESSAGES[errorCode] || ERROR_MESSAGES[errorCode] || 'Request failed', {
    statusCode,
    errorCode,
    details: extra.details,
  });
  if (extra.hint !== undefined) err.hint = extra.hint;
  if (extra.retryAfterMs !== undefined) {
    err.retryAfterMs = extra.retryAfterMs;
    err.retryAfterSec = Math.max(1, Math.ceil(extra.retryAfterMs / 1000));
  }
  return err;
}

function isApiError(e) {
  return e instanceof ApiError;
}

function errorPayload(e, requestId) {
  let err = e;
  if (!isApiError(err)) {
    const code = err && typeof err.statusCode === 'number' ? err.statusCode * 100 : null;
    if (code && [40400, 40500, 40510, 41200, 42200].includes(code) === false && err.statusCode >= 400 && err.statusCode < 500 && err.errorCode) {
      // upstream ApiError is already covered; other 4xx errors from upstream helpers keep status
    }
    const status = err && Number.isInteger(err.statusCode) ? err.statusCode : 500;
    const errorCode = err && Number.isInteger(err.errorCode) ? err.errorCode : (status === 404 ? 40400 : (status === 500 ? CODES.INTERNAL_ERROR : status * 100));
    err = new ApiError(err && err.message ? String(err.message) : MESSAGES[errorCode] || 'Request failed', { statusCode: status, errorCode });
  }
  const body = { message: err.message, errorCode: err.errorCode };
  if (err.details !== undefined && err.details !== null) body.details = err.details;
  if (err.hint !== undefined) body.hint = err.hint;
  body.requestId = requestId;
  return body;
}

function sendApiError(res, e, requestId) {
  const body = errorPayload(e, requestId);
  const status = Math.floor(body.errorCode / 100) || 500;
  if (e && e.retryAfterSec) res.setHeader('Retry-After', String(e.retryAfterSec));
  if (requestId) res.setHeader('X-Request-Id', requestId);
  return res.status(status).json(body);
}

function isVaultNameValid(name) {
  if (typeof name !== 'string' || name.length === 0 || name.length > 255) return false;
  if (/[/\\:*?"<>|]/.test(name)) return false;
  if (name.startsWith('.')) return false;
  return !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(name);
}

module.exports = {
  CODES,
  MESSAGES,
  ApiError,
  makeError,
  errorPayload,
  sendApiError,
  isApiError,
  isVaultNameValid,
};
