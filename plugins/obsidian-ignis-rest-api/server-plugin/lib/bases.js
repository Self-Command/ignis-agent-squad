'use strict';

// Bases-grade YAML subset parser (fork-local). Upstream lib/yaml.js is a
// frontmatter-oriented parser that drops multi-key sequence entries; Bases
// files rely on them heavily (contract §12 note: to be validated in DEV-152).
class BasesYamlError extends Error {}

function stripInlineComment(line) {
  let quote = null;
  let depth = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === '\\' && quote === '"') { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '[' || ch === '{') depth++;
    else if (ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
    else if (ch === '#' && depth === 0 && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function splitFlow(text) {
  const out = [];
  let start = 0;
  let depth = 0;
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\' && quote === '"') { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '[' || ch === '{') depth++;
    else if (ch === ']' || ch === '}') depth--;
    else if (ch === ',' && depth === 0) {
      out.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (text.slice(start).trim()) out.push(text.slice(start).trim());
  return out;
}

function findKeyColon(text) {
  let quote = null;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\' && quote === '"') { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '[' || ch === '{') depth++;
    else if (ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
    else if (ch === ':' && depth === 0) {
      const next = text[i + 1];
      if (next === undefined || /\s/.test(next)) return i;
    }
  }
  return -1;
}

function unquoteKey(key) {
  const k = key.trim();
  if (k.startsWith('"') && k.endsWith('"')) {
    try { return JSON.parse(k); } catch { return k.slice(1, -1); }
  }
  if (k.startsWith("'") && k.endsWith("'")) return k.slice(1, -1).replace(/''/g, "'");
  return k;
}

function parseScalar(raw) {
  const s = String(raw).trim();
  if (s === '') return '';
  if (s === 'null' || s === '~') return null;
  if (/^(true|false)$/i.test(s)) return s.toLowerCase() === 'true';
  if (/^[-+]?\d+$/.test(s)) return Number(s);
  if (/^[-+]?(?:\d+\.\d*|\d*\.\d+)(?:[eE][-+]?\d+)?$/.test(s)) return Number(s);
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    try { return JSON.parse(s); } catch { return s.slice(1, -1); }
  }
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return [];
    return splitFlow(inner).map((part) => parseValue(part));
  }
  if (s.startsWith('{') && s.endsWith('}')) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return {};
    const obj = {};
    for (const part of splitFlow(inner)) {
      const idx = findKeyColon(part);
      if (idx < 0) throw new BasesYamlError(`Cannot parse flow mapping entry: ${part}`);
      obj[unquoteKey(part.slice(0, idx))] = parseValue(part.slice(idx + 1).trim());
    }
    return obj;
  }
  if (s.startsWith('[') || s.startsWith('{')) throw new BasesYamlError(`Unterminated flow collection: ${s}`);
  return s;
}

function parseValue(text) {
  return parseScalar(text);
}

function parseBasesYaml(text) {
  const rawLines = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const lines = [];
  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    if (/^\s*(#.*)?$/.test(raw)) continue;
    if (/^\s*(---|\.\.\.)\s*$/.test(raw) && lines.length === 0) continue;
    if (/^\t/.test(raw)) throw new BasesYamlError(`Tabs are not allowed for indentation (line ${i + 1})`);
    const indent = raw.match(/^ */)[0].length;
    const cleaned = stripInlineComment(raw.slice(indent)).trimEnd();
    if (!cleaned.trim()) continue;
    lines.push({ raw, indent, text: cleaned.trim(), lineNo: i + 1 });
  }
  if (!lines.length) return {};
  let pos = 0;
  const peek = () => lines[pos];

  function parseBlockScalar(parentIndent, marker) {
    const folded = marker[0] === '>';
    const chomp = marker.slice(1);
    const parts = [];
    const baseIndent = peek() ? peek().indent : parentIndent + 2;
    while (pos < lines.length && lines[pos].indent >= baseIndent) {
      parts.push(lines[pos].raw.slice(baseIndent));
      pos++;
    }
    let value = folded ? parts.join(' ').replace(/\s+/g, ' ').trim() : parts.join('\n');
    if (chomp !== '-' && !value.endsWith('\n')) value += '\n';
    if (chomp === '+') value += '';
    return value;
  }

  function parseNode(indent) {
    const first = peek();
    if (!first || first.indent < indent) return null;
    if (first.text === '-' || first.text.startsWith('- ')) return parseSeq(first.indent);
    return parseMap(first.indent, null);
  }

  function assignKeyValue(obj, key, rest, indent, line) {
    if (rest === '' || rest === undefined) {
      const next = peek();
      if (next && next.indent > indent) {
        obj[key] = parseNode(next.indent);
      } else if (next && next.indent === indent && (next.text === '-' || next.text.startsWith('- '))) {
        obj[key] = parseSeq(indent);
      } else {
        obj[key] = null;
      }
    } else if (/^[|>][+-]?$/.test(rest.trim())) {
      obj[key] = parseBlockScalar(indent, rest.trim());
    } else {
      obj[key] = parseScalar(rest);
    }
  }

  function parseSeq(indent) {
    const arr = [];
    while (pos < lines.length) {
      const line = lines[pos];
      if (line.indent < indent) break;
      if (line.indent > indent) throw new BasesYamlError(`Unexpected indentation at line ${line.lineNo}`);
      if (!(line.text === '-' || line.text.startsWith('- '))) break;
      const rest = line.text === '-' ? '' : line.text.slice(2).trim();
      pos++;
      if (rest === '') {
        const next = peek();
        if (next && next.indent > indent) arr.push(parseNode(next.indent));
        else arr.push(null);
        continue;
      }
      const colon = findKeyColon(rest);
      if (colon > 0) {
        const obj = {};
        const key = unquoteKey(rest.slice(0, colon));
        const tail = rest.slice(colon + 1).trim();
        const itemIndent = indent + 2;
        assignKeyValue(obj, key, tail, itemIndent, line);
        if (peek() && peek().indent > indent) {
          const nextIndent = peek().indent;
          if (nextIndent < itemIndent) throw new BasesYamlError(`Unexpected indentation at line ${peek().lineNo}`);
          if (peek().text === '-' || peek().text.startsWith('- ')) {
            if (!Array.isArray(obj[key])) obj[key] = obj[key] === null ? parseSeq(nextIndent) : obj[key];
          } else {
            parseMap(nextIndent, obj);
          }
        }
        arr.push(obj);
        continue;
      }
      arr.push(parseScalar(rest));
    }
    return arr;
  }

  function parseMap(indent, target) {
    const obj = target || {};
    while (pos < lines.length) {
      const line = lines[pos];
      if (line.indent < indent) break;
      if (line.indent > indent) throw new BasesYamlError(`Unexpected indentation at line ${line.lineNo}`);
      if (line.text === '-' || line.text.startsWith('- ')) break;
      const colon = findKeyColon(line.text);
      if (colon <= 0) throw new BasesYamlError(`Cannot parse YAML at line ${line.lineNo}: ${line.text}`);
      const key = unquoteKey(line.text.slice(0, colon));
      const rest = line.text.slice(colon + 1).trim();
      pos++;
      assignKeyValue(obj, key, rest, indent, line);
    }
    return obj;
  }

  const root = parseNode(lines[0].indent);
  if (pos < lines.length) throw new BasesYamlError(`Unexpected content at line ${lines[pos].lineNo}`);
  return root;
}

function viewsOf(parsed) {
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.views)) return [];
  return parsed.views.map((view, i) => {
    const out = { name: view && typeof view.name === 'string' ? view.name : `view-${i + 1}` };
    if (view && typeof view.type === 'string') out.type = view.type;
    return out;
  });
}

function collectPropertyRefs(parsed) {
  const refs = [];
  if (!parsed || typeof parsed !== 'object') return refs;
  const push = (property, location) => {
    if (typeof property !== 'string' || !property) return;
    refs.push({ property, location });
  };
  if (Array.isArray(parsed.views)) {
    parsed.views.forEach((view, vi) => {
      if (!view || typeof view !== 'object') return;
      const vname = typeof view.name === 'string' ? view.name : `view-${vi + 1}`;
      if (Array.isArray(view.order)) view.order.forEach((p) => push(p, `views[${vname}].order`));
      if (Array.isArray(view.sort)) {
        view.sort.forEach((s) => {
          if (typeof s === 'string') push(s.replace(/^[-+]/, ''));
          else if (s && typeof s === 'object' && typeof s.property === 'string') push(s.property, `views[${vname}].sort`);
        });
      }
      if (view.groupBy && typeof view.groupBy === 'object' && typeof view.groupBy.property === 'string') {
        push(view.groupBy.property, `views[${vname}].groupBy`);
      }
    });
  }
  if (parsed.properties && typeof parsed.properties === 'object' && !Array.isArray(parsed.properties)) {
    for (const key of Object.keys(parsed.properties)) push(key, 'properties');
  }
  return refs;
}

function unknownPropertyWarnings(parsed, knownKeys) {
  const formulaNames = new Set(parsed && parsed.formulas && typeof parsed.formulas === 'object' ? Object.keys(parsed.formulas) : []);
  const warnings = [];
  const seen = new Set();
  for (const ref of collectPropertyRefs(parsed)) {
    const prop = ref.property;
    if (prop.startsWith('file.') || prop.startsWith('formula.') || prop.startsWith('this.')) continue;
    const bare = prop.replace(/^note\./, '');
    if (formulaNames.has(bare)) continue;
    if (knownKeys.has(bare) || knownKeys.has(prop)) continue;
    const key = `${prop}@${ref.location}`;
    if (seen.has(key)) continue;
    seen.add(key);
    warnings.push({ code: 'unknown_property', property: prop, location: ref.location });
  }
  return warnings;
}

module.exports = { BasesYamlError, parseBasesYaml, viewsOf, collectPropertyRefs, unknownPropertyWarnings };
