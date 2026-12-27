'use strict';

const NODE_TYPES = new Set(['text', 'file', 'link', 'group']);
const SIDES = new Set(['top', 'right', 'bottom', 'left']);

// Structural validation for JSON Canvas 1.0 documents (contract §6.8, AC-O8E).
function validateCanvas(doc) {
  const errors = [];
  const warnings = [];
  const push = (list, code, p, message) => list.push({ code, path: p, message });
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    push(errors, 'invalid_document', '$', 'Canvas document must be a JSON object.');
    return { valid: false, nodeCount: 0, edgeCount: 0, errors, warnings };
  }
  const nodes = doc.nodes;
  const edges = doc.edges;
  if (!Array.isArray(nodes)) push(errors, 'invalid_nodes', '$.nodes', 'nodes must be an array.');
  if (!Array.isArray(edges)) push(errors, 'invalid_edges', '$.edges', 'edges must be an array.');
  const nodeList = Array.isArray(nodes) ? nodes : [];
  const edgeList = Array.isArray(edges) ? edges : [];
  const nodeIds = new Set();
  nodeList.forEach((node, i) => {
    const base = `$.nodes[${i}]`;
    if (node === null || typeof node !== 'object' || Array.isArray(node)) {
      push(errors, 'invalid_node', base, 'Node must be an object.');
      return;
    }
    if (typeof node.id !== 'string' || !node.id) {
      push(errors, 'missing_node_id', `${base}.id`, 'Node id must be a non-empty string.');
    } else if (nodeIds.has(node.id)) {
      push(errors, 'duplicate_node_id', `${base}.id`, `Duplicate node id: ${node.id}`);
    } else {
      nodeIds.add(node.id);
    }
    if (typeof node.type !== 'string') {
      push(errors, 'missing_node_type', `${base}.type`, 'Node type must be a string.');
    } else if (!NODE_TYPES.has(node.type)) {
      push(warnings, 'unknown_node_type', `${base}.type`, `Unknown node type: ${node.type}`);
    }
    if (node.type === 'text' && typeof node.text !== 'string') push(errors, 'missing_node_text', `${base}.text`, 'Text node requires a string text.');
    if (node.type === 'file' && typeof node.file !== 'string') push(errors, 'missing_node_file', `${base}.file`, 'File node requires a string file.');
    if (node.type === 'link' && typeof node.url !== 'string') push(errors, 'missing_node_url', `${base}.url`, 'Link node requires a string url.');
    for (const key of ['x', 'y', 'width', 'height']) {
      if (node[key] !== undefined && typeof node[key] !== 'number') {
        push(errors, 'invalid_coordinate', `${base}.${key}`, `${key} must be a number.`);
      }
    }
  });
  const edgeIds = new Set();
  edgeList.forEach((edge, i) => {
    const base = `$.edges[${i}]`;
    if (edge === null || typeof edge !== 'object' || Array.isArray(edge)) {
      push(errors, 'invalid_edge', base, 'Edge must be an object.');
      return;
    }
    if (typeof edge.id !== 'string' || !edge.id) {
      push(errors, 'missing_edge_id', `${base}.id`, 'Edge id must be a non-empty string.');
    } else if (edgeIds.has(edge.id)) {
      push(errors, 'duplicate_edge_id', `${base}.id`, `Duplicate edge id: ${edge.id}`);
    } else {
      edgeIds.add(edge.id);
    }
    for (const [sideKey, nodeKey] of [['fromNode', 'fromNode'], ['toNode', 'toNode']]) {
      const ref = edge[sideKey];
      if (typeof ref !== 'string' || !nodeIds.has(ref)) {
        push(errors, 'missing_edge_endpoint', `${base}.${nodeKey}`, `${nodeKey} must reference an existing node id.`);
      }
    }
    for (const sideKey of ['fromSide', 'toSide']) {
      if (edge[sideKey] !== undefined && !SIDES.has(edge[sideKey])) {
        push(errors, 'invalid_edge_side', `${base}.${sideKey}`, `${sideKey} must be one of top, right, bottom, left.`);
      }
    }
  });
  return { valid: errors.length === 0, nodeCount: nodeList.length, edgeCount: edgeList.length, errors, warnings };
}

module.exports = { validateCanvas };
