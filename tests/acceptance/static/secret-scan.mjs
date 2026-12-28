#!/usr/bin/env node
// S-G4-secret-scan / G-C — repository-wide secret scan.
// Never prints a matched value in full: only a masked preview.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT, walkFiles, normalizeEol } from '../lib/repo.mjs';

export const ID = 'S-G4-secret-scan';

const RULES = [
  {
    id: 'github-token',
    re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{30,}\b/g,
  },
  { id: 'aws-access-key', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { id: 'private-key-block', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g },
  { id: 'sk-api-key', re: /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}\b/g },
  { id: 'slack-token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { id: 'google-api-key', re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  {
    id: 'authorization-bearer-literal',
    re: /Authorization["'\s:]+Bearer\s+(?!\$\{)(?!<)(?!\*{2,})(?!your-)(?!example)[A-Za-z0-9._~+/-]{16,}/g,
  },
  {
    id: 'ignis-key-assignment',
    re: /(?:IGNIS_LOCAL_REST_API_KEY|IGNIS_API_KEY)["'\s]*[=:]\s*["']?(?!\$\{)(?!<)(?!\*{2,})(?!your-)(?!changeme)(?!example)[A-Za-z0-9_-]{16,}/g,
  },
  {
    id: 'dotenv-secret-line',
    re: /^(?:export\s+)?[A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD)[A-Z0-9_]*\s*=\s*["']?(?!\$\{)(?!<)(?!\*{2,})(?!your-)(?!changeme)(?!example)(?![A-Z_]+$)[A-Za-z0-9_\-./+]{20,}/gm,
  },
];

const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf', '.zip', '.gz', '.tgz', '.woff',
  '.woff2', '.ttf', '.eot', '.mp3', '.mp4', '.mov', '.wasm', '.exe', '.dll', '.so', '.dylib',
  '.node', '.sqlite', '.db',
]);

const SENSITIVE_NAMES = [
  /^\.env$/,
  /^\.env\.(?!example$|sample$|template$)/,
  /\.pem$/,
  /\.key$/,
  /^id_rsa$/,
  /^id_ed25519$/,
  /^credentials\.json$/,
];

function mask(value) {
  const head = value.slice(0, 4);
  return `${head}…[len=${value.length}]`;
}

export function scanText(text, { file = '<memory>' } = {}) {
  const findings = [];
  for (const rule of RULES) {
    rule.re.lastIndex = 0;
    let m;
    while ((m = rule.re.exec(text)) !== null) {
      const value = m[0];
      const line = text.slice(0, m.index).split('\n').length;
      findings.push({
        rule: rule.id,
        file,
        line,
        preview: mask(value),
      });
      if (value.length === 0) rule.re.lastIndex += 1;
    }
  }
  return findings;
}

function isBinary(buf) {
  const sample = buf.subarray(0, 8192);
  return sample.includes(0);
}

/**
 * Files kept byte-identical to the pinned upstream release are skipped: they
 * are not our content and upstream's own scan is clean. Any modification
 * breaks the hash and the file is scanned normally.
 */
function loadUpstreamVerbatimHashes(repoRoot) {
  const manifestPath = path.join(repoRoot, 'tests', 'acceptance', 'data', 'upstream-tests-manifest.json');
  if (!fs.existsSync(manifestPath)) return new Map();
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const map = new Map();
    for (const [rel, entry] of Object.entries(manifest.files || {})) {
      map.set(`plugins/obsidian-ignis-rest-api/${rel}`, entry.sha256);
    }
    return map;
  } catch {
    return new Map();
  }
}

export function scanRepo({ repoRoot = REPO_ROOT } = {}) {
  const allFiles = walkFiles('', { excludeDirs: ['.git', 'node_modules', '.multica'] }).map((rel) => rel);
  const upstreamVerbatim = loadUpstreamVerbatimHashes(repoRoot);
  const findings = [];
  let scanned = 0;
  let verbatimSkipped = 0;
  const skippedBinary = [];
  for (const rel of allFiles) {
    const base = path.basename(rel);
    if (SENSITIVE_NAMES.some((re) => re.test(base))) {
      findings.push({ rule: 'sensitive-filename', file: rel, line: 0, preview: base });
    }
    if (BINARY_EXTS.has(path.extname(rel).toLowerCase())) {
      skippedBinary.push(rel);
      continue;
    }
    let buf;
    try {
      buf = fs.readFileSync(path.join(repoRoot, ...rel.split('/')));
    } catch {
      continue;
    }
    if (buf.length > 2 * 1024 * 1024 || isBinary(buf)) {
      skippedBinary.push(rel);
      continue;
    }
    const text = buf.toString('utf8');
    const expected = upstreamVerbatim.get(rel);
    if (expected) {
      const actual = crypto.createHash('sha256').update(normalizeEol(text)).digest('hex');
      if (actual === expected) {
        verbatimSkipped += 1;
        continue;
      }
    }
    scanned += 1;
    findings.push(...scanText(text, { file: rel }));
  }
  const status = findings.length === 0 ? 'pass' : 'fail';
  return {
    id: ID,
    acs: ['AC-G4'],
    status,
    summary:
      status === 'pass'
        ? `0 findings across ${scanned} text files (${skippedBinary.length} binary, ${verbatimSkipped} unmodified upstream files skipped).`
        : `${findings.length} finding(s) across ${scanned} text files.`,
    scannedFiles: scanned,
    skippedBinaryFiles: skippedBinary.length,
    upstreamVerbatimSkipped: verbatimSkipped,
    findings,
  };
}

function main() {
  const json = process.argv.includes('--json');
  const result = scanRepo();
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`[${result.id}] ${result.status.toUpperCase()} — ${result.summary}`);
    for (const f of result.findings) {
      console.log(`  ${f.file}:${f.line} ${f.rule} ${f.preview}`);
    }
  }
  process.exit(result.status === 'pass' ? 0 : 1);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main();
}
