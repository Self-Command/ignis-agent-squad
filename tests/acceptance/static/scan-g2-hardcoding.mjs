#!/usr/bin/env node
// S-G2-hardcoding — AC-G2: core plugin code and core skills must not embed
// acceptance-test vault / directory / user names (PRD §7.1 G2, AC-G2).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT, FORK_DIR, SKILLS_DIR, exists, walkFiles } from '../lib/repo.mjs';

export const ID = 'S-G2-hardcoding';

/** Names used exclusively by the acceptance fixtures (see runtime/config.mjs). */
export const CANARIES = [
  { value: 'ignis-qa-vault', kind: 'test-vault-name' },
  { value: 'ignis-qa', kind: 'test-vault-prefix' },
  { value: 'QA-Acceptance', kind: 'test-directory-name' },
  { value: 'qa-acceptance', kind: 'test-directory-name' },
  { value: 'hualuo9700', kind: 'operator-user-name' },
  { value: 'by9700', kind: 'operator-workspace-name' },
  { value: 'hualuo9700@gmail.com', kind: 'operator-email' },
];

export function scanTextForCanaries(text, file) {
  const findings = [];
  const lower = text.toLowerCase();
  for (const canary of CANARIES) {
    const needle = canary.value.toLowerCase();
    let from = 0;
    while (true) {
      const idx = lower.indexOf(needle, from);
      if (idx < 0) break;
      // word-ish boundary: avoid matching inside longer identifiers
      const before = idx === 0 ? '' : lower[idx - 1];
      const after = lower[idx + needle.length] ?? '';
      const boundaryBefore = !/[a-z0-9_-]/.test(before);
      const boundaryAfter = !/[a-z0-9_-]/.test(after);
      if (boundaryBefore && boundaryAfter) {
        findings.push({
          rule: 'hardcoded-canary',
          kind: canary.kind,
          file,
          line: text.slice(0, idx).split('\n').length,
          detail: canary.value,
        });
      }
      from = idx + needle.length;
    }
  }
  return findings;
}

export function scanG2() {
  const findings = [];
  const parts = {};
  const scanned = { runtimeFiles: 0, skillFiles: 0 };

  if (!exists(FORK_DIR)) {
    parts.plugin = 'blocked (fork absent: DEV-152 pending)';
  } else {
    const runtimeFiles = walkFiles(FORK_DIR, {
      exts: ['.js', '.mjs', '.cjs'],
      excludeDirs: ['node_modules', '.git', 'tests', 'tests-v1'],
    }).filter((rel) => !/(^|\/)(?:tests?(?:[-_].*)?|__tests__|fixtures)\//i.test(rel));
    for (const rel of runtimeFiles) {
      const src = fs.readFileSync(path.join(REPO_ROOT, ...rel.split('/')), 'utf8');
      scanned.runtimeFiles += 1;
      findings.push(...scanTextForCanaries(src, rel));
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
      findings.push(...scanTextForCanaries(src, rel));
    }
    parts.skills = 'scanned';
  }

  const blockedParts = Object.values(parts).filter((v) => String(v).startsWith('blocked'));
  const status =
    findings.length > 0
      ? 'fail'
      : blockedParts.length === Object.keys(parts).length
        ? 'blocked'
        : blockedParts.length > 0
          ? 'incomplete'
          : 'pass';
  return {
    id: ID,
    acs: ['AC-G2'],
    status,
    summary:
      status === 'pass'
        ? `clean: ${scanned.runtimeFiles} runtime files, ${scanned.skillFiles} skill files.`
        : status === 'fail'
          ? `${findings.length} hardcoded canary finding(s).`
          : `target(s) absent — ${Object.entries(parts).map(([k, v]) => `${k}: ${v}`).join('; ')}`,
    parts,
    scanned,
    canaries: CANARIES.map((c) => c.value),
    findings,
  };
}

function main() {
  const json = process.argv.includes('--json');
  const result = scanG2();
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`[${result.id}] ${result.status.toUpperCase()} — ${result.summary}`);
    for (const f of result.findings) {
      console.log(`  ${f.file}:${f.line} ${f.rule} (${f.kind}) ${f.detail}`);
    }
    console.log(`  parts: ${JSON.stringify(result.parts)}`);
  }
  process.exit(result.status === 'fail' ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main();
}
