#!/usr/bin/env node
// Repo-wide secret scan (AC-G4: secret scan 0 hits). Zero dependencies, offline.
// Pattern set adapted from the upstream plugin's scripts/secret-scan.js (MIT, Sxin0v0/obsidian-ignis-rest-api).
import fs from 'node:fs';
import path from 'node:path';
import { error, parseArgs, pass, repoRootFrom, toPosix, walkFiles } from './lib.mjs';

const SKIP_FILES = new Set(['package-lock.json']);
const TEXT_EXTENSIONS = new Set([
  '', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json', '.md', '.markdown', '.txt',
  '.yaml', '.yml', '.toml', '.xml', '.sh', '.bash', '.zsh', '.env', '.example', '.ini',
  '.conf', '.properties', '.html', '.css', '.svg',
]);

const SAFE_VALUES = new Set([
  'YOUR_API_KEY', 'YOUR_ACCESS_TOKEN', 'YOUR_TOKEN', 'YOUR_SECRET', 'YOUR_PASSWORD', 'YOUR_CLIENT_SECRET',
  'YOUR_SERVER_URL', 'YOUR_API_ENDPOINT', 'replace-me', 'changeme', 'example', 'example-value', '<redacted>',
]);

const CHECKS = [
  ['GitHub classic token', /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g],
  ['GitHub fine-grained token', /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g],
  ['OpenAI-style key', /\bsk-[A-Za-z0-9_-]{20,}\b/g],
  ['PEM private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g],
  ['JWT', /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g],
  ['Private IPv4', /\b(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})\b/g],
  ['User home path', /(?:\/home\/|\/Users\/)[A-Za-z0-9._-]+\//g],
];

const ASSIGNMENT = /\b(API[_-]?KEY|TOKEN|ACCESS[_-]?TOKEN|REFRESH[_-]?TOKEN|SECRET|SECRET[_-]?KEY|CLIENT[_-]?SECRET|PASSWORD|WEBHOOK[_-]?SECRET)\b\s*[:=]\s*["']?([^\s"'`#]+)/g;
const BEARER = /\bBearer\s+((?=[A-Za-z0-9._~+/-]{12,}\b)(?=[A-Za-z0-9._~+/-]*[0-9._~+/-])[A-Za-z0-9._~+/-]+)\b/g;

function isProbablyText(file) {
  const base = path.basename(file);
  if (base === '.gitignore' || base === 'Dockerfile' || base.startsWith('.env')) return true;
  return TEXT_EXTENSIONS.has(path.extname(file).toLowerCase());
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

function isSafeValue(value) {
  return (
    SAFE_VALUES.has(value) ||
    /^YOUR_[A-Z0-9_]+$/.test(value) ||
    /^\$\{[A-Z0-9_]+(?::-[^}]*)?\}$/.test(value) ||
    /^(true|false|null|undefined|\d+)$/i.test(value)
  );
}

function scanFile(rel, text, findings) {
  for (const [label, regex] of CHECKS) {
    regex.lastIndex = 0;
    let match;
    while ((match = regex.exec(text)) !== null) {
      findings.push(`${rel}:${lineOf(text, match.index)} ${label}`);
    }
  }

  ASSIGNMENT.lastIndex = 0;
  let match;
  while ((match = ASSIGNMENT.exec(text)) !== null) {
    const value = match[2].replace(/[;,]+$/, '');
    if (isSafeValue(value)) continue;
    findings.push(`${rel}:${lineOf(text, match.index)} suspicious ${match[1]} assignment`);
  }

  BEARER.lastIndex = 0;
  while ((match = BEARER.exec(text)) !== null) {
    const value = match[1];
    const bare = value.replace(/[.,;:!?]+$/, '');
    if (SAFE_VALUES.has(value) || /^YOUR_[A-Z0-9_]+$/.test(value) || value.includes('$') || /^[A-Za-z]+$/.test(bare)) continue;
    findings.push(`${rel}:${lineOf(text, match.index)} suspicious Bearer credential`);
  }
}

const args = parseArgs();
const repoRoot = repoRootFrom(args);
const files = walkFiles(repoRoot).filter((file) => !SKIP_FILES.has(path.basename(file)) && isProbablyText(file));

const findings = [];
for (const file of files) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    continue;
  }
  if (text.includes('\u0000')) continue;
  scanFile(toPosix(path.relative(repoRoot, file)), text, findings);
}

if (findings.length > 0) {
  console.error(`Secret scan FAILED: ${findings.length} finding(s) (AC-G4 requires 0 hits):`);
  for (const finding of findings) console.error(`- ${finding}`);
  error(`Secret scan found ${findings.length} hit(s); AC-G4 requires 0.`);
  process.exit(1);
}

pass(`Secret scan: 0 findings across ${files.length} text file(s).`);
