// Shared harness for the per-cell runtime acceptance suite (R-AC-*).
// Runs against the dedicated QA vault only (config guard in ../config.mjs).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { IgnisClient, parseToolResult } from '../client.mjs';

export const WORKSPACE = 'QA-Acceptance';

export function createCtx({ config, fetchImpl = globalThis.fetch }) {
  const client = new IgnisClient({
    origin: config.origin,
    apiKey: config.apiKey,
    vault: config.qaVault,
    fetchImpl,
    timeoutMs: 20000,
  });
  const results = [];
  const chain = [];
  const reqIds = [];

  function noteRequest(res, label) {
    if (res && res.requestId) reqIds.push({ label, requestId: res.requestId, status: res.status });
    return res;
  }

  const rest = async (method, relPath, opts) => noteRequest(await client.rest(method, relPath, opts), `${method} ${relPath}`);
  const mcp = async (name, args = {}) => {
    const raw = await client.callTool(name, args);
    const parsed = parseToolResult(raw);
    return parsed;
  };

  function withQuery(path, query) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(query || {})) {
      if (v !== undefined && v !== null) qs.set(k, String(v));
    }
    const s = qs.toString();
    return s ? `${path}${path.includes('?') ? '&' : '?'}${s}` : path;
  }

  async function json(method, relPath, body, headers = {}) {
    const res = await rest(method, relPath, { body, headers });
    return res;
  }

  /**
   * Structured search using the contract's canonical JsonLogic media type.
   * If it comes back empty, retry with application/json to isolate a
   * transport-level regression from a rule/logic mismatch.
   */
  async function searchStructured(rule) {
    const primary = await rest('POST', '/search', {
      body: rule,
      headers: { 'Content-Type': 'application/vnd.olrapi.jsonlogic+json' },
    });
    let alt = null;
    if (primary.status === 200 && Array.isArray(primary.json) && primary.json.length === 0) {
      alt = await rest('POST', '/search', { body: rule, headers: { 'Content-Type': 'application/json' } });
    }
    return { primary, alt };
  }

  function assertStatus(res, expected, label = '') {
    assert.equal(
      res.status,
      expected,
      `${label} expected HTTP ${expected}, got ${res.status} (errorCode=${res.json?.errorCode}, requestId=${res.requestId}, body=${String(res.text).slice(0, 200)})`,
    );
  }

  function assertError(res, expectedStatus, expectedCode, label = '') {
    assertStatus(res, expectedStatus, label);
    assert.equal(
      res.json?.errorCode,
      expectedCode,
      `${label} expected errorCode ${expectedCode}, got ${res.json?.errorCode} (body=${String(res.text).slice(0, 200)})`,
    );
  }

  function assertOk(res, label = '') {
    assert.ok(
      res.status >= 200 && res.status < 300,
      `${label} expected 2xx, got ${res.status} (errorCode=${res.json?.errorCode}, requestId=${res.requestId}, body=${String(res.text).slice(0, 200)})`,
    );
  }

  /** Register one cell result. `fn` returns { result?, evidence } or throws ⇒ FAIL. */
  async function cell(cellId, fn) {
    const entry = { cell: cellId, result: 'FAIL', evidence: '', durationMs: 0 };
    const started = Date.now();
    try {
      const out = await fn();
      entry.result = out?.result || 'PASS';
      entry.evidence = out?.evidence || '';
    } catch (err) {
      entry.result = 'FAIL';
      entry.evidence = `FAIL: ${String(err.message || err).split('\n')[0]}`;
    }
    entry.durationMs = Date.now() - started;
    results.push(entry);
    return entry;
  }

  /**
   * Register a cell that follows part of the contract but whose acceptance
   * needs an unavailable capability (e.g. browser tab). `fn` verifies what
   * can be verified; the cell stays BLOCKED with the evidence.
   */
  async function blockedCell(cellId, reason, fn) {
    const entry = { cell: cellId, result: 'BLOCKED', evidence: '', durationMs: 0 };
    const started = Date.now();
    try {
      const out = (await fn()) || {};
      entry.evidence = `${reason}${out.evidence ? `; ${out.evidence}` : ''}`;
    } catch (err) {
      entry.result = 'FAIL';
      entry.evidence = `FAIL: ${String(err.message || err).split('\n')[0]}`;
    }
    entry.durationMs = Date.now() - started;
    results.push(entry);
    return entry;
  }

  return {
    config,
    client,
    rest,
    mcp,
    json,
    searchStructured,
    withQuery,
    assertStatus,
    assertError,
    assertOk,
    cell,
    blockedCell,
    results,
    requestIds: reqIds,
    close: () => client.close().catch(() => {}),
  };
}

export function uid(prefix = 'qa') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function bytesToBase64(bytes) {
  return Buffer.from(bytes).toString('base64');
}

export function sha256Hex(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

/** List entry names inside a zip buffer by reading its central directory. */
export function zipEntries(bytes) {
  const buf = Buffer.from(bytes);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const entries = [];
  for (let n = 0; n < count; n += 1) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) return null;
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    entries.push(buf.subarray(off + 46, off + 46 + nameLen).toString('utf8'));
    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}
