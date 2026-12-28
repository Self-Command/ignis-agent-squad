#!/usr/bin/env node
// S-G1-admin-plane / S-E1-skill-constraints — static guard for AC-G1, AC-G4,
// AC-O14X, AC-E8 and the E1 skill constraints (contract §9.1, §11).
//
// Rules:
//   1. The only runtime file allowed to name the Ignis admin plane is the
//      loopback whitelist adapter (…/lib/admin.js).
//   2. admin.js may reference only the fixed whitelist entries from
//      architecture D5 / contract §11 — never /api/exec, /api/proxy, or any
//      other /api/fs path.
//   3. No plugin runtime file may expose a /exec or /proxy surface path.
//   4. Skills (skills/**/*.md) may not mention Ignis admin-plane URLs.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT, FORK_DIR, SKILLS_DIR, exists, walkFiles } from '../lib/repo.mjs';

export const ID = 'S-G1-admin-plane';

const ADMIN_PREFIX_RE = /\/api\/(?:fs|vault|settings|plugins|exec|proxy)\b/g;
const ADMIN_LITERAL_RE = /\/api\/[^\s'"`\\]+/g;
const TEST_DIR_RE = /^(?:tests?(?:[-_].*)?|__tests__|fixtures)$/i;

export function isTestPath(rel) {
  return rel.split('/').some((segment) => TEST_DIR_RE.test(segment));
}
const ALLOWED_ADMIN_PATHS = [
  /^\/api\/settings$/,
  /^\/api\/plugins$/,
  /^\/api\/plugins\/[^/]+\/(?:enable|disable)$/,
  /^\/api\/vault\/(?:info|refresh|create|rename|remove)$/,
  /^\/api\/fs\/download-zip$/,
];
const FORBIDDEN_SURFACE_LITERALS = [
  { rule: 'negative-surface-exec', re: /['"`]\/exec(?:['"`/?]|$)/g },
  { rule: 'negative-surface-proxy', re: /['"`]\/proxy(?:['"`/?]|$)/g },
];
const SKILL_ADMIN_URL_RE = /\/api\/(?:fs|vault|settings|plugins|exec|proxy)\b/g;

export function stripJsComments(src) {
  let out = '';
  let i = 0;
  let state = 'code';
  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];
    if (state === 'code') {
      if (ch === '/' && next === '/') {
        state = 'line';
        out += '  ';
        i += 2;
      } else if (ch === '/' && next === '*') {
        state = 'block';
        out += '  ';
        i += 2;
      } else if (ch === "'" || ch === '"' || ch === '`') {
        state = ch === "'" ? 'single' : ch === '"' ? 'double' : 'template';
        out += ch;
        i += 1;
      } else {
        out += ch;
        i += 1;
      }
      continue;
    }
    if (state === 'line') {
      if (ch === '\n') {
        state = 'code';
        out += ch;
      } else {
        out += ' ';
      }
      i += 1;
      continue;
    }
    if (state === 'block') {
      if (ch === '*' && next === '/') {
        state = 'code';
        out += '  ';
        i += 2;
      } else {
        out += ch === '\n' ? '\n' : ' ';
        i += 1;
      }
      continue;
    }
    // string / template literal: keep contents (we scan string literals), handle escapes
    if (ch === '\\') {
      out += ch + (next ?? '');
      i += 2;
      continue;
    }
    const quote = state === 'single' ? "'" : state === 'double' ? '"' : '`';
    if (ch === quote) state = 'code';
    out += ch;
    i += 1;
  }
  return out;
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

function normalizeAdminPath(p) {
  return p.replace(/\$\{[^}]*\}/g, ':id').replace(/[.,;]+$/, '').replace(/\)+$/, '');
}

export function isAllowedAdminPath(p) {
  return ALLOWED_ADMIN_PATHS.some((re) => re.test(p));
}

export function scanAdminFile(rel, src) {
  const clean = stripJsComments(src);
  const findings = [];
  const paths = [];
  for (const m of clean.matchAll(ADMIN_LITERAL_RE)) {
    const p = normalizeAdminPath(m[0]);
    paths.push(p);
    if (!isAllowedAdminPath(p)) {
      findings.push({
        rule: 'admin-path-not-whitelisted',
        file: rel,
        line: lineOf(clean, m.index),
        detail: p,
      });
    }
  }
  for (const rule of ['/api/exec', '/api/proxy']) {
    const idx = clean.indexOf(rule);
    if (idx >= 0) {
      findings.push({
        rule: 'negative-surface-in-admin',
        file: rel,
        line: lineOf(clean, idx),
        detail: rule,
      });
    }
  }
  return { findings, paths: [...new Set(paths)] };
}

export function scanRuntimeFile(rel, src) {
  const clean = stripJsComments(src);
  const findings = [];
  for (const m of clean.matchAll(ADMIN_PREFIX_RE)) {
    findings.push({
      rule: 'admin-plane-outside-admin-js',
      file: rel,
      line: lineOf(clean, m.index),
      detail: m[0],
    });
  }
  for (const { rule, re } of FORBIDDEN_SURFACE_LITERALS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(clean)) !== null) {
      findings.push({ rule, file: rel, line: lineOf(clean, m.index), detail: m[0].trim() });
    }
  }
  return findings;
}

export function scanSkillFile(rel, src) {
  const findings = [];
  for (const m of src.matchAll(SKILL_ADMIN_URL_RE)) {
    findings.push({
      rule: 'skill-admin-plane-url',
      file: rel,
      line: lineOf(src, m.index),
      detail: m[0],
    });
  }
  return findings;
}

export function scanG1({ repoRoot = REPO_ROOT } = {}) {
  void repoRoot;
  const findings = [];
  const parts = {};
  const scanned = { runtimeFiles: 0, skillFiles: 0, adminJs: null, adminPaths: [] };

  if (!exists(FORK_DIR)) {
    parts.plugin = 'blocked (fork absent: DEV-152 pending)';
  } else {
    const runtimeFiles = walkFiles(FORK_DIR, {
      exts: ['.js', '.mjs', '.cjs'],
      excludeDirs: ['node_modules', '.git', 'tests', 'tests-v1'],
    }).filter((rel) => !isTestPath(rel));
    let sawAdmin = false;
    for (const rel of runtimeFiles) {
      const src = fs.readFileSync(path.join(REPO_ROOT, ...rel.split('/')), 'utf8');
      scanned.runtimeFiles += 1;
      if (/(^|\/)lib\/admin\.js$/.test(rel)) {
        sawAdmin = true;
        scanned.adminJs = rel;
        const { findings: adminFindings, paths } = scanAdminFile(rel, src);
        findings.push(...adminFindings);
        scanned.adminPaths = paths;
      } else {
        findings.push(...scanRuntimeFile(rel, src));
      }
    }
    if (!sawAdmin) {
      findings.push({
        rule: 'admin-js-missing',
        file: `${FORK_DIR}/server-plugin/lib/admin.js`,
        line: 0,
        detail: 'loopback whitelist adapter not found in fork runtime',
      });
    }
    parts.plugin = 'scanned';
  }

  if (!exists(SKILLS_DIR)) {
    parts.skills = 'blocked (skills absent: DEV-154 pending)';
  } else {
    const skillFiles = walkFiles(SKILLS_DIR, { exts: ['.md'] });
    for (const rel of skillFiles) {
      const src = fs.readFileSync(path.join(REPO_ROOT, ...rel.split('/')), 'utf8');
      scanned.skillFiles += 1;
      findings.push(...scanSkillFile(rel, src));
    }
    parts.skills = 'scanned';
  }

  const blockedParts = Object.values(parts).filter((v) => String(v).startsWith('blocked'));
  const status =
    findings.length > 0 ? 'fail' : blockedParts.length === Object.keys(parts).length ? 'blocked' : blockedParts.length > 0 ? 'incomplete' : 'pass';
  return {
    id: ID,
    acs: ['AC-G1', 'AC-G4', 'AC-O14X', 'AC-E8', 'AC-E1'],
    status,
    summary:
      status === 'pass'
        ? `clean: ${scanned.runtimeFiles} runtime files, ${scanned.skillFiles} skill files.`
        : status === 'fail'
          ? `${findings.length} finding(s).`
          : `target(s) absent — ${Object.entries(parts).map(([k, v]) => `${k}: ${v}`).join('; ')}`,
    parts,
    scanned,
    findings,
  };
}

function main() {
  const json = process.argv.includes('--json');
  const result = scanG1();
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`[${result.id}] ${result.status.toUpperCase()} — ${result.summary}`);
    for (const f of result.findings) {
      console.log(`  ${f.file}:${f.line} ${f.rule} ${f.detail ?? ''}`);
    }
    console.log(`  parts: ${JSON.stringify(result.parts)}`);
  }
  process.exit(result.status === 'fail' ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main();
}
