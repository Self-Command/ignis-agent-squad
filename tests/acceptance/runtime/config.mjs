// Acceptance runtime configuration + safety guard.
// Destructive ACs (delete/purge/vault lifecycle) must only ever run against a
// dedicated QA vault. The guard refuses any vault id that does not carry the
// `ignis-qa` canary prefix unless an explicit, spelled-out override is set.
//
// Values come from process env or from a local QA env file named by
// IGNIS_QA_ENV_FILE (JSON object or dotenv lines). The file must live outside
// the repository: secrets never enter the repo, logs, or comments.
import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '../lib/repo.mjs';

export const ENV_NAMES = {
  origin: 'IGNIS_ORIGIN',
  apiKey: 'IGNIS_API_KEY',
  qaVault: 'IGNIS_QA_VAULT',
  allowVaultOverride: 'IGNIS_QA_ALLOW_VAULT_OVERRIDE',
  envFile: 'IGNIS_QA_ENV_FILE',
};

export const QA_VAULT_PREFIX = 'ignis-qa';
export const BASE_PATH = '/api/ext/local-rest-api';
export const MCP_PATH = `${BASE_PATH}/mcp/`;

export function maskSecret(value) {
  if (!value) return 'absent';
  return `**** (len=${value.length})`;
}

/** Parse a QA env file: JSON object or dotenv-style KEY=VALUE lines. */
export function parseQaEnvText(text, source = 'env-file') {
  const trimmed = String(text ?? '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) return {};
  if (trimmed.startsWith('{')) {
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error(`${source} is not valid JSON`);
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`${source} JSON must be an object`);
    }
    const out = {};
    for (const key of [ENV_NAMES.origin, ENV_NAMES.apiKey, ENV_NAMES.qaVault]) {
      if (parsed[key] !== undefined && parsed[key] !== null) {
        const value = String(parsed[key]).trim();
        if (value) out[key] = value;
      }
    }
    return out;
  }
  const out = {};
  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let value = m[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (value && ![ENV_NAMES.origin, ENV_NAMES.apiKey, ENV_NAMES.qaVault].includes(m[1])) continue;
    if (value) out[m[1]] = value;
  }
  return out;
}

function isInside(parentDir, candidate) {
  const rel = path.relative(path.resolve(parentDir), path.resolve(candidate));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Resolve configuration from process env plus an optional local QA env file.
 * Precedence: explicit process env > QA env file. Values are never echoed in
 * errors; `resolved` is returned for masking/probing only.
 */
export function loadRuntimeConfig(env = process.env, { repoRoot = REPO_ROOT, cwd = process.cwd() } = {}) {
  const missing = [];
  const errors = [];
  const fileValues = {};
  const sources = { origin: null, apiKey: null, qaVault: null };
  let envFile = null;

  const rawEnvFile = (env[ENV_NAMES.envFile] || '').trim();
  if (rawEnvFile) {
    const candidate = path.isAbsolute(rawEnvFile) ? rawEnvFile : path.resolve(cwd, rawEnvFile);
    envFile = candidate;
    if (isInside(repoRoot, candidate)) {
      errors.push(
        `${ENV_NAMES.envFile} must live outside the repository (secrets must not enter the repo): ${candidate}`,
      );
    } else if (!fs.existsSync(candidate)) {
      errors.push(`${ENV_NAMES.envFile} not found: ${candidate}`);
    } else {
      try {
        Object.assign(fileValues, parseQaEnvText(fs.readFileSync(candidate, 'utf8'), path.basename(candidate)));
      } catch (err) {
        errors.push(`cannot read ${ENV_NAMES.envFile}: ${String(err.message || err).split(/\r?\n/)[0]}`);
      }
    }
  }

  const pick = (key, sourceName) => {
    const fromEnv = (env[key] || '').trim();
    if (fromEnv) {
      sources[sourceName] = 'process-env';
      return fromEnv;
    }
    if (fileValues[key]) {
      sources[sourceName] = 'env-file';
      return fileValues[key];
    }
    return '';
  };

  const rawOrigin = pick(ENV_NAMES.origin, 'origin');
  const apiKey = pick(ENV_NAMES.apiKey, 'apiKey');
  const qaVault = pick(ENV_NAMES.qaVault, 'qaVault');
  const allowVaultOverride = (env[ENV_NAMES.allowVaultOverride] || '').trim();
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
    const hasPrefix = qaVault === QA_VAULT_PREFIX || qaVault.startsWith(`${QA_VAULT_PREFIX}-`);
    if (!hasPrefix && allowVaultOverride !== 'confirmed') {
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
  const resolved = { origin, apiKey, qaVault };
  return {
    ok,
    missing,
    errors,
    sources,
    envFile,
    resolved,
    config: ok ? { origin, apiKey, qaVault, basePath: BASE_PATH, mcpPath: MCP_PATH } : null,
  };
}
