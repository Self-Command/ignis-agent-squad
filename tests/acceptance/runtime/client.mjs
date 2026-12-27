// Minimal REST + MCP (JSON-RPC 2.0 over Streamable HTTP) client for the
// acceptance suite. Zero dependencies; the transport is injectable so the
// client itself is unit-tested against a local mock server (client.test.mjs).

export class McpError extends Error {
  constructor(code, message, data) {
    super(`MCP error ${code}: ${message}`);
    this.name = 'McpError';
    this.code = code;
    this.data = data;
  }
}

export class IgnisClient {
  constructor({
    origin,
    apiKey,
    vault = null,
    basePath = '/api/ext/local-rest-api',
    fetchImpl = globalThis.fetch,
    timeoutMs = 15000,
  }) {
    this.origin = String(origin).replace(/\/+$/, '');
    this.apiKey = apiKey;
    this.vault = vault;
    this.basePath = basePath;
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.sessionId = null;
    this.protocolVersion = null;
    this.nextId = 1;
    this.initialized = false;
  }

  _headers(extra = {}, { auth = true, json = true } = {}) {
    const headers = { ...extra };
    if (auth) headers.Authorization = `Bearer ${this.apiKey}`;
    if (this.vault) headers['X-Ignis-Vault'] = this.vault;
    if (json && !Object.keys(headers).some((h) => h.toLowerCase() === 'content-type')) {
      headers['Content-Type'] = 'application/json';
    }
    return headers;
  }

  _url(relPath, base = this.basePath) {
    const path = relPath.startsWith('/') ? relPath : `/${relPath}`;
    return `${this.origin}${base}${path}`;
  }

  async _fetch(url, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? this.timeoutMs);
    try {
      return await this.fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Low-level REST call. `relPath` is relative to the plugin BASE.
   * Returns { status, headers, requestId, json, text, bytes }.
   * Never throws on HTTP status — callers assert on `status` / `json.errorCode`.
   */
  async rest(method, relPath, { body, headers = {}, raw = false, timeoutMs, auth = true, base = this.basePath, vault } = {}) {
    const reqHeaders = this._headers(headers, { auth, json: true });
    if (vault !== undefined) {
      if (vault === null) delete reqHeaders['X-Ignis-Vault'];
      else reqHeaders['X-Ignis-Vault'] = vault;
    }
    let payload;
    if (body !== undefined && body !== null) {
      if (typeof body === 'string' || body instanceof Uint8Array || Buffer.isBuffer(body)) {
        payload = body;
      } else {
        payload = JSON.stringify(body);
      }
    }
    const res = await this._fetch(this._url(relPath, base), {
      method,
      headers: reqHeaders,
      body: payload,
      timeoutMs,
    });
    const resHeaders = Object.fromEntries(res.headers.entries());
    const requestId = res.headers.get('x-request-id') || null;
    const contentType = res.headers.get('content-type') || '';
    if (raw) {
      const bytes = new Uint8Array(await res.arrayBuffer());
      return { status: res.status, headers: resHeaders, requestId, bytes, contentType };
    }
    const text = await res.text();
    let json = null;
    if (text && /json/i.test(contentType)) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    return { status: res.status, headers: resHeaders, requestId, text, json, contentType };
  }

  async _readMcpResponse(res, expectedId) {
    const contentType = res.headers.get('content-type') || '';
    const text = await res.text();
    const candidates = [];
    if (/text\/event-stream/i.test(contentType)) {
      for (const block of text.split(/\r?\n\r?\n/)) {
        const dataLines = block
          .split(/\r?\n/)
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim());
        if (dataLines.length === 0) continue;
        try {
          candidates.push(JSON.parse(dataLines.join('\n')));
        } catch {
          // ignore non-JSON SSE frames
        }
      }
    } else if (text.trim()) {
      try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) candidates.push(...parsed);
        else candidates.push(parsed);
      } catch {
        // fall through; caller sees the empty candidates
      }
    }
    const matched = candidates.find((m) => m && m.id === expectedId) || candidates[candidates.length - 1];
    if (!matched) throw new Error(`No JSON-RPC response parsed (content-type=${contentType})`);
    if (matched.error) throw new McpError(matched.error.code, matched.error.message, matched.error.data);
    return matched.result;
  }

  async _mcpPost(payload) {
    const headers = this._headers(
      {
        Accept: 'application/json, text/event-stream',
        ...(this.sessionId ? { 'Mcp-Session-Id': this.sessionId } : {}),
        ...(this.protocolVersion ? { 'MCP-Protocol-Version': this.protocolVersion } : {}),
      },
      { json: true },
    );
    const res = await this._fetch(this._url('/mcp/', this.basePath), {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const session = res.headers.get('mcp-session-id');
    if (session) this.sessionId = session;
    return res;
  }

  async initialize() {
    if (this.initialized) return;
    const id = this.nextId++;
    const res = await this._mcpPost({
      jsonrpc: '2.0',
      id,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'ignis-acceptance', version: '1.0.0' },
      },
    });
    const result = await this._readMcpResponse(res, id);
    this.protocolVersion = result?.protocolVersion || '2025-06-18';
    // MCP lifecycle: notifications/initialized must follow initialize.
    await this._mcpPost({ jsonrpc: '2.0', method: 'notifications/initialized' });
    this.initialized = true;
    this.serverInfo = result?.serverInfo || null;
    this.capabilities = result?.capabilities || null;
  }

  async mcpRequest(method, params = {}) {
    if (!this.initialized) await this.initialize();
    const id = this.nextId++;
    const res = await this._mcpPost({ jsonrpc: '2.0', id, method, params });
    return this._readMcpResponse(res, id);
  }

  async listTools() {
    const result = await this.mcpRequest('tools/list', {});
    return result?.tools || [];
  }

  /** Raw MCP tools/call result: { content, structuredContent, isError, _meta }. */
  async callTool(name, args = {}) {
    return this.mcpRequest('tools/call', { name, arguments: args });
  }

  async close() {
    if (!this.sessionId) return;
    try {
      await this._fetch(`${this.origin}${this.basePath}/mcp/`, {
        method: 'DELETE',
        headers: this._headers({ 'Mcp-Session-Id': this.sessionId }, { json: false }),
      });
    } finally {
      this.sessionId = null;
      this.initialized = false;
    }
  }
}

/** Normalize a tools/call result into { isError, body, requestId, raw }. */
export function parseToolResult(result) {
  const isError = Boolean(result?.isError);
  const text = result?.content?.find((c) => c.type === 'text')?.text;
  let body = result?.structuredContent ?? null;
  if (body === null && text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  const requestId =
    result?._meta?.requestId ??
    (body && typeof body === 'object' && !Array.isArray(body) ? body.requestId : undefined) ??
    null;
  return { isError, body, requestId, raw: result };
}
