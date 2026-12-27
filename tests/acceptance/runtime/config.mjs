// Acceptance runtime configuration + safety guard.
// Destructive ACs (delete/purge/vault lifecycle) must only ever run against a
// dedicated QA vault. The guard refuses any vault id that does not carry the
// `ignis-qa` canary prefix unless an explicit, spelled-out override is set.

export const ENV_NAMES = {
  origin: 'IGNIS_ORIGIN',
  apiKey: 'IGNIS_API_KEY',
  qaVault: 'IGNIS_QA_VAULT',
  allowVaultOverride: 'IGNIS_QA_ALLOW_VAULT_OVERRIDE',
};

export const QA_VAULT_PREFIX = 'ignis-qa';
export const BASE_PATH = '/api/ext/local-rest-api';
export const MCP_PATH = `${BASE_PATH}/mcp/`;

export function maskSecret(value) {
  if (!value) return 'absent';
  return `**** (len=${value.length})`;
}

/**
 * @returns {{ ok: boolean, config: object|null, missing: string[], errors: string[] }}
 */
export function loadRuntimeConfig(env = process.env) {
  const missing = [];
  const errors = [];
  const rawOrigin = (env[ENV_NAMES.origin] || '').trim();
  const apiKey = (env[ENV_NAMES.apiKey] || '').trim();
  const qaVault = (env[ENV_NAMES.qaVault] || '').trim();
  const productionVault = (env.IGNIS_VAULT || '').trim();

  if (!rawOrigin) missing.push(ENV_NAMES.origin);
  if (!apiKey) missing.push(ENV_NAMES.apiKey);
  if (!qaVault) missing.push(ENV_NAMES.qaVault);

  let origin = '';
  if (rawOrigin) {
    try {
      const url = new URL(rawOrigin);
      if (!/^https?:$/.test(url.protocol)) errors.push(`${ENV_NAMES.origin} must be http(s)`);
      origin = rawOrigin.replace(/\/+$/, '');
    } catch {
      errors.push(`${ENV_NAMES.origin} is not a valid URL`);
    }
  }

  if (qaVault) {
    const override = (env[ENV_NAMES.allowVaultOverride] || '').trim();
    const hasPrefix = qaVault === QA_VAULT_PREFIX || qaVault.startsWith(`${QA_VAULT_PREFIX}-`);
    if (!hasPrefix && override !== 'confirmed') {
      errors.push(
        `${ENV_NAMES.qaVault}="${qaVault}" is not a dedicated QA vault (prefix "${QA_VAULT_PREFIX}-"); ` +
          `refusing destructive acceptance runs. Set ${ENV_NAMES.allowVaultOverride}=confirmed only with explicit Operator approval.`,
      );
    }
    if (productionVault && qaVault === productionVault) {
      errors.push(`${ENV_NAMES.qaVault} equals IGNIS_VAULT; refusing to run acceptance tests against the production vault.`);
    }
  }

  const ok = missing.length === 0 && errors.length === 0;
  return {
    ok,
    missing,
    errors,
    config: ok ? { origin, apiKey, qaVault, basePath: BASE_PATH, mcpPath: MCP_PATH } : null,
  };
}
