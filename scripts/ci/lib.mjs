import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const PLUGIN_REL = 'plugins/obsidian-ignis-rest-api';

// Upstream baseline pinned at a0e793f (v1.0.0), tests/ 8 files — AC-G5.
export const UPSTREAM_TESTS = Object.freeze([
  'tests/config-security.test.js',
  'tests/extensions-mcp.test.js',
  'tests/markdown.test.js',
  'tests/mcp-rpc.test.js',
  'tests/raw-body.test.js',
  'tests/release-layout.test.js',
  'tests/status-privacy.test.js',
  'tests/vault-search.test.js',
]);

export const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'release',
  'build',
  'coverage',
  '.cache',
  'tmp',
  'temp',
]);

const inActions = process.env.GITHUB_ACTIONS === 'true';

export function parseArgs(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) {
      out._.push(token);
      continue;
    }
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      out[key] = true;
    } else {
      out[key] = next;
      i += 1;
    }
  }
  return out;
}

export function repoRootFrom(args) {
  return path.resolve(args['repo-root'] || REPO_ROOT);
}

export function pluginDirFrom(repoRoot) {
  return path.join(repoRoot, ...PLUGIN_REL.split('/'));
}

/** 'absent' = fork not landed yet (pre-fork); 'invalid' = dir exists but is not a plugin fork; 'present' = usable. */
export function pluginState(pluginDir) {
  if (!fs.existsSync(pluginDir)) return 'absent';
  if (!fs.statSync(pluginDir).isDirectory()) return 'invalid';
  if (!fs.existsSync(path.join(pluginDir, 'package.json'))) return 'invalid';
  return 'present';
}

/**
 * Resolves the plugin fork for a gate. Returns null after printing a pre-fork notice
 * when the fork has not landed yet; exits non-zero when the directory exists but is broken.
 */
export function requirePlugin(pluginDir, gate) {
  const state = pluginState(pluginDir);
  if (state === 'absent') {
    notice(`${gate}: ${PLUGIN_REL}/ is not present yet (pre-fork state) — gate skipped. It runs once the plugin fork lands.`);
    return null;
  }
  if (state === 'invalid') {
    error(`${gate}: ${PLUGIN_REL}/ exists but package.json is missing — the plugin fork is incomplete.`);
    process.exit(1);
  }
  return pluginDir;
}

export function notice(message) {
  console.log(inActions ? `::notice::${message}` : `SKIP: ${message}`);
}

export function warn(message) {
  console.log(inActions ? `::warning::${message}` : `WARN: ${message}`);
}

export function error(message) {
  // Keep annotations single-line; detail lines stay plain stderr output.
  const text = inActions ? message.replace(/\r?\n/g, ' ') : message;
  console.error(inActions ? `::error::${text}` : `ERROR: ${message}`);
}

export function pass(message) {
  console.log(`PASS: ${message}`);
}

export function toPosix(p) {
  return p.split(path.sep).join('/');
}

export function walkFiles(dir, { exts = null, skipDirs = SKIP_DIRS } = {}) {
  const out = [];
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name === '.git') continue; // also skip the .git pointer file in git worktrees
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!skipDirs.has(entry.name)) stack.push(full);
      } else if (entry.isFile()) {
        if (exts === null || exts.has(path.extname(entry.name).toLowerCase())) out.push(full);
      }
    }
  }
  return out.sort();
}

export function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function shortSha(buffer) {
  return sha256(buffer).slice(0, 12);
}

// A gate run from inside `node --test` would inherit NODE_TEST_CONTEXT and make the
// nested `node --test` silently skip every file (exit 0). Strip it for child runners.
export function childEnv() {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  return env;
}
