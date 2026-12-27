'use strict';

const fs = require('fs');
const path = require('path');
const { makeError } = require('./api-error');

const DEFAULTS = Object.freeze({ enabled: true, reads: false, maxBytes: 10 * 1024 * 1024, maxFiles: 10, failClosed: true });

class AuditLog {
  constructor(dataDir, options = {}) {
    this.dataDir = dataDir;
    this.enabled = options.enabled !== false;
    this.reads = options.reads === true;
    this.maxBytes = Number.isFinite(options.maxBytes) && options.maxBytes > 0 ? options.maxBytes : DEFAULTS.maxBytes;
    this.maxFiles = Number.isFinite(options.maxFiles) && options.maxFiles >= 1 ? options.maxFiles : DEFAULTS.maxFiles;
    this.failClosed = options.failClosed !== false;
  }

  filePath(index = 0) {
    return path.join(this.dataDir, index === 0 ? 'audit.jsonl' : `audit.${index}.jsonl`);
  }

  async _rotateIfNeeded(nextBytes) {
    let stat = null;
    try {
      stat = await fs.promises.stat(this.filePath(0));
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    if (!stat) return;
    if (stat.size + nextBytes <= this.maxBytes) return;
    for (let i = this.maxFiles - 2; i >= 1; i--) {
      try {
        await fs.promises.rename(this.filePath(i), this.filePath(i + 1));
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
      }
    }
    try {
      await fs.promises.rename(this.filePath(0), this.filePath(1));
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }

  async write(record) {
    if (!this.enabled) return;
    const line = `${JSON.stringify(record)}\n`;
    await fs.promises.mkdir(this.dataDir, { recursive: true });
    await this._rotateIfNeeded(Buffer.byteLength(line, 'utf8'));
    await fs.promises.appendFile(this.filePath(0), line, 'utf8');
  }

  async intent(fields) {
    if (!this.enabled) return;
    try {
      await this.write({ ...fields, phase: 'intent', outcome: 'attempt', errorCode: null, durationMs: null });
    } catch (e) {
      if (this.failClosed) throw makeError('AUDIT_UNAVAILABLE');
    }
  }

  async result(fields) {
    if (!this.enabled) return;
    try {
      await this.write({ ...fields, phase: 'result' });
    } catch (e) {
      // Best effort: a failed result record never changes the operation outcome.
    }
  }

  async _loadLines() {
    const lines = [];
    // oldest → newest: highest rotation index first, then current file
    const sources = [];
    for (let i = this.maxFiles - 1; i >= 0; i--) sources.push(this.filePath(i));
    for (const source of sources) {
      let text;
      try {
        text = await fs.promises.readFile(source, 'utf8');
      } catch (e) {
        if (e.code === 'ENOENT') continue;
        throw e;
      }
      for (const raw of text.split('\n')) {
        const trimmed = raw.trim();
        if (!trimmed) continue;
        try {
          lines.push(JSON.parse(trimmed));
        } catch {
          // skip a torn line rather than fail the whole audit read
        }
      }
    }
    return lines;
  }

  async read(filters = {}) {
    const limit = filters.limit;
    const offset = filters.offset;
    if (!this.enabled) return { items: [], total: 0, limit, offset, hasMore: false };
    let items = await this._loadLines();
    const match = (v, expected) => expected === undefined || expected === null || expected === '' || v === expected;
    if (filters.op !== undefined) items = items.filter((r) => r.op === filters.op);
    if (filters.vault !== undefined && filters.vault !== null && filters.vault !== '') items = items.filter((r) => r.vault === filters.vault);
    if (filters.phase !== undefined) items = items.filter((r) => r.phase === filters.phase);
    if (filters.outcome !== undefined) items = items.filter((r) => r.outcome === filters.outcome);
    if (filters.requestId !== undefined) items = items.filter((r) => r.requestId === filters.requestId);
    if (filters.from !== undefined) {
      const fromMs = Date.parse(filters.from);
      items = items.filter((r) => Date.parse(r.ts) >= fromMs);
    }
    if (filters.to !== undefined) {
      const toMs = Date.parse(filters.to);
      items = items.filter((r) => Date.parse(r.ts) <= toMs);
    }
    items.reverse(); // newest → oldest
    void match;
    const total = items.length;
    const page = items.slice(offset, offset + limit);
    return { items: page, total, limit, offset, hasMore: offset + limit < total };
  }
}

module.exports = { AuditLog, DEFAULTS };
