#!/usr/bin/env node
// AC-G2 (no hardcoded vault/directory/user names in core code or core skills) and
// contract §9.1 (skill text must not reference the Ignis admin plane directly).
import fs from 'node:fs';
import path from 'node:path';
import {
  PLUGIN_REL,
  error,
  notice,
  parseArgs,
  pass,
  pluginDirFrom,
  pluginState,
  repoRootFrom,
  toPosix,
  walkFiles,
} from './lib.mjs';

const CODE_EXTS = new Set(['.js', '.mjs', '.cjs']);
const SKILL_EXTS = new Set(['.md', '.markdown', '.txt', '.yaml', '.yml', '.json', '.js', '.mjs', '.cjs', '.sh']);
const CODE_SKIP_DIRS = new Set(['node_modules', '.git', 'tests', 'test', '__tests__', 'fixtures', 'release', 'build', 'coverage']);
const SKILL_SKIP_DIRS = new Set(['node_modules', '.git']);

const ADMIN_PLANE = /\/api\/(?:fs|vault|settings|plugins|exec|proxy)\b/i;
const NEGATION = /(不得|禁止|不要|勿用|不使用|不直接|绝不|不应|never|do not|don't|must not|no direct)/i;

function loadDenylist(file) {
  if (!fs.existsSync(file)) {
    error(`Hardcode denylist not found: ${file}`);
    return null;
  }
  const entries = fs
    .readFileSync(file, 'utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
  if (entries.length === 0) {
    error(`Hardcode denylist is empty: ${file}. An empty denylist would make the AC-G2 gate vacuous.`);
    return null;
  }
  return entries;
}

function scanLiterals(rel, lines, entries, findings) {
  lines.forEach((line, index) => {
    const lower = line.toLowerCase();
    for (const entry of entries) {
      if (lower.includes(entry.toLowerCase())) {
        findings.push(`${rel}:${index + 1} contains denied literal "${entry}"`);
      }
    }
    if (rel.startsWith('skills/') && ADMIN_PLANE.test(line) && !NEGATION.test(line)) {
      findings.push(`${rel}:${index + 1} references an Ignis admin-plane path (use MCP tool names or plugin routes)`);
    }
  });
}

const args = parseArgs();
const repoRoot = repoRootFrom(args);

const pluginDir = pluginDirFrom(repoRoot);
const state = pluginState(pluginDir);
if (state === 'invalid') {
  error(`${PLUGIN_REL}/ exists but package.json is missing — the plugin fork is incomplete.`);
  process.exit(1);
}

const codeRoot = path.join(pluginDir, 'server-plugin');
const skillsRoot = path.join(repoRoot, 'skills');
const hasCode = state === 'present' && fs.existsSync(codeRoot);
const hasSkills = fs.existsSync(skillsRoot) && fs.statSync(skillsRoot).isDirectory();

if (state === 'present' && !hasCode) {
  error(`${PLUGIN_REL}/server-plugin/ is missing — cannot scan core plugin code.`);
  process.exit(1);
}
if (!hasCode && !hasSkills) {
  notice('Hardcode scan: neither the plugin fork nor skills/ is present yet (pre-fork state) — gate skipped.');
  process.exit(0);
}

const denylistFile = path.resolve(repoRoot, args.denylist || 'scripts/ci/hardcode-denylist.txt');
const entries = loadDenylist(denylistFile);
if (!entries) process.exit(1);

const findings = [];
let scannedFiles = 0;
const scannedRoots = [];

if (hasCode) {
  scannedRoots.push(`${PLUGIN_REL}/server-plugin`);
  for (const file of walkFiles(codeRoot, { exts: CODE_EXTS, skipDirs: CODE_SKIP_DIRS })) {
    const rel = toPosix(path.relative(repoRoot, file));
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    scanLiterals(rel, lines, entries, findings);
    scannedFiles += 1;
  }
}

if (hasSkills) {
  scannedRoots.push('skills');
  for (const file of walkFiles(skillsRoot, { exts: SKILL_EXTS, skipDirs: SKILL_SKIP_DIRS })) {
    const rel = toPosix(path.relative(repoRoot, file));
    const text = fs.readFileSync(file, 'utf8');
    if (text.includes('\u0000')) continue;
    scanLiterals(rel, text.split(/\r?\n/), entries, findings);
    scannedFiles += 1;
  }
} else {
  notice('Hardcode scan: skills/ is not present yet — scanned core plugin code only.');
}

if (findings.length > 0) {
  console.error(`Hardcode scan FAILED: ${findings.length} finding(s) (AC-G2 / contract §9.1 require 0):`);
  for (const finding of findings) console.error(`- ${finding}`);
  error(`Hardcode scan found ${findings.length} hit(s) across ${scannedFiles} file(s).`);
  process.exit(1);
}

pass(`Hardcode scan: 0 hits across ${scannedFiles} file(s) in ${scannedRoots.join(', ')} (${entries.length} denylisted literal(s)).`);
