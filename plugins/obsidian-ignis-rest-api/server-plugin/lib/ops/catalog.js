'use strict';

// Operation Catalog — the single source of truth for every op (RFC-0001 / ADR-001).
const ops = new Map();
const byMcp = new Map();

function define(op) {
  if (!op || typeof op.op !== 'string') throw new Error('Catalog op requires an op id');
  if (ops.has(op.op)) throw new Error(`Duplicate op id: ${op.op}`);
  if (!Array.isArray(op.cells)) throw new Error(`Op ${op.op} requires cells[]`);
  if (op.mcp) {
    if (byMcp.has(op.mcp)) throw new Error(`Duplicate MCP tool name: ${op.mcp}`);
    byMcp.set(op.mcp, op.op);
  }
  const record = {
    ...op,
    mutating: op.mutating === true,
    confirmGate: op.confirmGate === true,
    mcpDestructiveHint: op.mcpDestructiveHint !== undefined ? op.mcpDestructiveHint === true : op.mutating === true,
    idempotent: op.idempotent !== false,
    dynamic: op.dynamic === true,
    requiresVault: op.requiresVault !== false,
    pathScopes: Array.isArray(op.pathScopes) ? op.pathScopes : [],
    cells: op.cells.slice(),
  };
  ops.set(record.op, record);
  return record;
}

function get(opId) {
  return ops.get(opId) || null;
}

function getByMcp(toolName) {
  const opId = byMcp.get(toolName);
  return opId ? ops.get(opId) : null;
}

function all() {
  return [...ops.values()];
}

function coreOps() {
  return all().filter((op) => !op.dynamic);
}

// Upstream 18 MCP tools keep their names and annotations in mcp.js (§1.10); input schemas are extended additively (FORK.md #8).
const UPSTREAM_TOOL_NAMES = Object.freeze(new Set([
  'vault_list', 'vault_read', 'vault_write', 'vault_read_binary', 'vault_write_binary', 'vault_append',
  'vault_patch', 'vault_delete', 'vault_move', 'vault_copy', 'vault_get_document_map', 'active_file_get_path',
  'search_query', 'search_simple', 'tag_list', 'command_list', 'command_execute', 'open_file',
]));

function mcpTools() {
  return coreOps().filter((op) => op.mcp && op.mcpSchema && !UPSTREAM_TOOL_NAMES.has(op.mcp)).map((op) => ({
    name: op.mcp,
    description: op.mcpDescription || op.op,
    inputSchema: op.mcpSchema,
    annotations: {
      readOnlyHint: !op.mutating,
      destructiveHint: op.mcpDestructiveHint,
      idempotentHint: op.idempotent,
      openWorldHint: false,
    },
  }));
}

function describe(op) {
  return {
    op: op.op,
    cells: op.cells,
    mutating: op.mutating,
    confirmGate: op.confirmGate,
    mcpDestructiveHint: op.mcpDestructiveHint,
    rest: op.rest || null,
    mcp: op.mcp || null,
  };
}

function capabilitiesCoreOps() {
  return coreOps().map((op) => ({
    ...describe(op),
    ...(op.ac ? { ac: op.ac } : {}),
  }));
}

module.exports = { define, get, getByMcp, all, coreOps, mcpTools, describe, capabilitiesCoreOps, UPSTREAM_TOOL_NAMES };
