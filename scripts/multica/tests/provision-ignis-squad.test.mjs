import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

import {
  DEFAULTS,
  REPO_ROOT,
  ROSTER,
  SKILL_NAMES,
  UsageError,
  buildAgentMcpConfig,
  buildMcpConfig,
  buildSkillArchive,
  main,
  normalizeIgnisOrigin,
  parseArgs,
  parseSkillFrontmatter,
  readKeyFile,
} from '../provision-ignis-squad.mjs';

const RUNTIME_ID = 'rt-fake-1';
const WORKSPACE_ID = 'ws-fake-1';
const KEY = 'qa-key-7f3b1c';
const IGNIS_ORIGIN = 'https://ignis.example.test';

function parseTokens(args) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < args.length; i += 1) {
    const token = String(args[i]);
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq > 0) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
        continue;
      }
      const key = token.slice(2);
      const next = args[i + 1];
      if (next === undefined || String(next).startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = String(next);
        i += 1;
      }
    } else {
      positional.push(token);
    }
  }
  return { flags, positional };
}

function readZip(buffer) {
  const entries = [];
  let offset = 0;
  while (offset + 4 <= buffer.length && buffer.readUInt32LE(offset) === 0x04034b50) {
    const method = buffer.readUInt16LE(offset + 8);
    const compSize = buffer.readUInt32LE(offset + 18);
    const uncompSize = buffer.readUInt32LE(offset + 22);
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const name = buffer.subarray(offset + 30, offset + 30 + nameLen).toString('utf8');
    const dataStart = offset + 30 + nameLen + extraLen;
    const compressed = buffer.subarray(dataStart, dataStart + compSize);
    const data = method === 8 ? zlib.inflateRawSync(compressed) : Buffer.from(compressed);
    assert.equal(data.length, uncompSize);
    entries.push({ name, data });
    offset = dataStart + compSize;
  }
  return entries;
}

function createFakeMultica(initial = {}) {
  const state = {
    workspace: { id: WORKSPACE_ID, name: 'Fake Workspace' },
    runtimes: [{ id: RUNTIME_ID, name: 'Fake Claude', status: 'online' }],
    skills: [],
    mcps: [],
    agents: [],
    squads: [],
    autopilots: [],
    triggers: new Map(),
    env: new Map(),
    agentMcpConfigs: new Map(),
    envCreates: [],
    mcpCreateFiles: [],
    permissions: { workspaceMcp: true, agentEnv: true, agentCreate: true },
    loggedIn: true,
    calls: [],
    mutations: [],
    envWrites: [],
    nextId: 1,
    ...initial,
  };
  const newId = (prefix) => `${prefix}-${state.nextId++}`;
  const ok = (value) => ({ status: 0, stdout: value === undefined ? '' : JSON.stringify(value), stderr: '' });
  const fail = (status, message) => ({ status, stdout: '', stderr: message });
  const deny = () => fail(3, 'You do not have permission to access this resource.');

  function handleSkill(pos, flags) {
    const action = pos[1];
    if (action === 'list') {
      return ok(state.skills.map((s) => ({ id: s.id, name: s.name, description: s.description })));
    }
    if (action === 'import') {
      const entries = readZip(fs.readFileSync(flags.file));
      const skillMd = entries.find((e) => e.name.endsWith('/SKILL.md'));
      if (!skillMd) return fail(1, 'archive has no SKILL.md');
      const content = skillMd.data.toString('utf8');
      const meta = parseSkillFrontmatter(content);
      const skill = { id: newId('skill'), name: meta.name, description: meta.description || '', content, revision: 1 };
      state.skills.push(skill);
      state.mutations.push(`skill import ${skill.name}`);
      return ok({ id: skill.id, name: skill.name });
    }
    const skill = state.skills.find((s) => s.id === pos[2]);
    if (!skill) return fail(1, 'skill not found');
    if (action === 'get') {
      const out = { id: skill.id, name: skill.name, description: skill.description, revision: skill.revision };
      if (flags['with-content']) out.content = skill.content;
      return ok(out);
    }
    if (action === 'update') {
      if (flags['base-revision'] !== undefined && Number(flags['base-revision']) !== skill.revision) return fail(1, 'revision conflict');
      if (flags['content-file']) skill.content = fs.readFileSync(flags['content-file'], 'utf8');
      if (flags.description) skill.description = flags.description;
      skill.revision += 1;
      state.mutations.push(`skill update ${skill.name}`);
      return ok({ id: skill.id, name: skill.name, revision: skill.revision });
    }
    return fail(1, `fake: skill ${action}`);
  }

  function handleWorkspace(pos, flags) {
    const action = pos[1] === 'mcp' ? pos[2] : pos[1];
    if (pos[1] === 'get') return ok(state.workspace);
    if (pos[1] !== 'mcp') return fail(1, `fake: workspace ${pos[1]}`);
    if (action === 'list') {
      return ok(state.mcps.map((m) => ({ id: m.id, name: m.name, transport: m.type })));
    }
    if (!state.permissions.workspaceMcp) return deny();
    if (action === 'add') {
      const name = pos[3];
      const config = JSON.parse(fs.readFileSync(flags['server-config-file'], 'utf8'));
      const server = { id: newId('mcp'), name, type: config.type, config };
      state.mcps.push(server);
      state.mutations.push(`workspace mcp add ${name}`);
      return ok({ id: server.id, name, transport: server.type });
    }
    if (action === 'update') {
      const server = state.mcps.find((m) => m.id === pos[3]);
      if (!server) return fail(1, 'mcp server not found');
      server.config = JSON.parse(fs.readFileSync(flags['server-config-file'], 'utf8'));
      state.mutations.push(`workspace mcp update ${server.id}`);
      return ok({ id: server.id, name: server.name, transport: server.type });
    }
    return fail(1, `fake: workspace mcp ${action}`);
  }

  function handleAgent(pos, flags) {
    const action = pos[1];
    if (action === 'list') {
      const rows = state.agents.filter((a) => flags['include-archived'] || (!a.archived_at && !a.archived_by));
      return ok(rows.map((a) => ({ ...a })));
    }
    if (action === 'create') {
      if (!state.permissions.agentCreate) return deny();
      const agent = {
        id: newId('agent'),
        name: flags.name,
        runtime_id: flags['runtime-id'],
        description: flags.description || '',
        instructions: flags.instructions || '',
        visibility: flags.visibility || 'private',
        permission_mode: (flags.visibility || 'private') === 'workspace' ? 'public_to' : 'private',
        skills: [],
        mcp: [],
        has_custom_env: false,
        custom_env_key_count: 0,
        mcp_config_redacted: false,
        mcp_config: null,
        archived_at: null,
        archived_by: null,
      };
      if (flags['custom-env-file']) {
        const incoming = JSON.parse(fs.readFileSync(flags['custom-env-file'], 'utf8'));
        const keys = Object.keys(incoming);
        state.env.set(agent.id, { ...incoming });
        state.envCreates.push({ agentId: agent.id, name: agent.name, filePath: flags['custom-env-file'], map: { ...incoming } });
        agent.has_custom_env = keys.length > 0;
        agent.custom_env_key_count = keys.length;
      }
      if (flags['mcp-config-file']) {
        const cfg = JSON.parse(fs.readFileSync(flags['mcp-config-file'], 'utf8'));
        state.agentMcpConfigs.set(agent.id, cfg);
        state.mcpCreateFiles.push({ agentId: agent.id, name: agent.name, filePath: flags['mcp-config-file'] });
        agent.mcp_config_redacted = true;
      }
      state.agents.push(agent);
      state.mutations.push(`agent create ${agent.name}`);
      return ok(agent);
    }
    if (action === 'archive' || action === 'restore') {
      const agent = state.agents.find((a) => a.id === pos[2]);
      if (!agent) return fail(1, 'agent not found');
      if (action === 'archive') {
        agent.archived_at = '2026-12-28T00:00:00Z';
        agent.archived_by = 'tester';
      } else {
        agent.archived_at = null;
        agent.archived_by = null;
      }
      state.mutations.push(`agent ${action} ${agent.name}`);
      return ok(agent);
    }
    if (action === 'update') {
      const agent = state.agents.find((a) => a.id === pos[2]);
      if (!agent) return fail(1, 'agent not found');
      if (flags['mcp-config-file'] !== undefined || flags['custom-env-file'] !== undefined) {
        return deny();
      }
      if (flags.description !== undefined) agent.description = flags.description;
      if (flags.instructions !== undefined) agent.instructions = flags.instructions;
      if (flags['runtime-id'] !== undefined) agent.runtime_id = flags['runtime-id'];
      if (flags.visibility !== undefined) {
        agent.visibility = flags.visibility;
        agent.permission_mode = flags.visibility === 'workspace' ? 'public_to' : 'private';
      }
      state.mutations.push(`agent update ${agent.name}`);
      return ok(agent);
    }
    if (action === 'skills') {
      const agent = state.agents.find((a) => a.id === pos[3]);
      if (!agent) return fail(1, 'agent not found');
      if (pos[2] === 'list') {
        return ok(
          agent.skills.map((id) => {
            const skill = state.skills.find((s) => s.id === id);
            return { id, name: skill?.name, enabled: true };
          }),
        );
      }
      if (pos[2] === 'add') {
        const ids = String(flags['skill-ids'] || '').split(',').filter(Boolean);
        for (const id of ids) if (!agent.skills.includes(id)) agent.skills.push(id);
        state.mutations.push(`agent skills add ${agent.name} ${ids.join(',')}`);
        return ok({ ok: true });
      }
    }
    if (action === 'mcp') {
      const agent = state.agents.find((a) => a.id === pos[3]);
      if (!agent) return fail(1, 'agent not found');
      if (pos[2] === 'list') {
        return ok(
          agent.mcp.map((entry) => {
            const server = state.mcps.find((m) => m.id === entry.id);
            return { id: entry.id, name: server?.name, transport: server?.type, enabled: entry.enabled };
          }),
        );
      }
      if (pos[2] === 'add') {
        if (!agent.mcp.some((m) => m.id === pos[4])) agent.mcp.push({ id: pos[4], enabled: true });
        state.mutations.push(`agent mcp add ${agent.name} ${pos[4]}`);
        return ok({ ok: true });
      }
      if (pos[2] === 'enable') {
        const entry = agent.mcp.find((m) => m.id === pos[4]);
        if (entry) entry.enabled = true;
        state.mutations.push(`agent mcp enable ${agent.name}`);
        return ok({ ok: true });
      }
    }
    if (action === 'env') {
      const agent = state.agents.find((a) => a.id === pos[3]);
      if (!agent) return fail(1, 'agent not found');
      if (!state.permissions.agentEnv) return deny();
      if (pos[2] === 'get') {
        const masked = {};
        for (const k of Object.keys(state.env.get(agent.id) || {})) masked[k] = '****';
        return ok(masked);
      }
      if (pos[2] === 'set') {
        const incoming = JSON.parse(fs.readFileSync(flags['custom-env-file'], 'utf8'));
        const current = { ...(state.env.get(agent.id) || {}) };
        for (const [k, v] of Object.entries(incoming)) {
          if (v === '****') {
            if (!(k in current)) current[k] = '****';
          } else {
            current[k] = v;
          }
        }
        state.env.set(agent.id, current);
        state.envWrites.push({ agentId: agent.id, name: agent.name, filePath: flags['custom-env-file'], map: { ...incoming } });
        state.mutations.push(`agent env set ${agent.name}`);
        return ok({});
      }
    }
    return fail(1, `fake: agent ${pos.slice(1).join(' ')}`);
  }

  function handleSquad(pos, flags) {
    const action = pos[1];
    if (action === 'list') {
      return ok(
        state.squads.map((s) => ({
          id: s.id,
          name: s.name,
          description: s.description,
          leader_id: s.leader_id,
          instructions: s.instructions,
          member_count: s.members.length,
        })),
      );
    }
    if (action === 'create') {
      const leaderId = flags.leader;
      if (!state.agents.some((a) => a.id === leaderId)) return fail(1, 'leader agent not found');
      const squad = {
        id: newId('squad'),
        name: flags.name,
        description: flags.description || '',
        leader_id: leaderId,
        instructions: '',
        members: [{ member_id: leaderId, member_type: 'agent', role: 'leader' }],
      };
      state.squads.push(squad);
      state.mutations.push(`squad create ${squad.name}`);
      return ok({ id: squad.id, name: squad.name });
    }
    if (action === 'member') {
      const squad = state.squads.find((s) => s.id === pos[3]);
      if (!squad) return fail(1, 'squad not found');
      if (pos[2] === 'list') return ok(squad.members.map((m) => ({ ...m, squad_id: squad.id })));
      if (pos[2] === 'add') {
        const memberId = flags['member-id'];
        if (!squad.members.some((m) => m.member_id === memberId)) {
          squad.members.push({ member_id: memberId, member_type: flags.type || 'agent', role: flags.role || 'member' });
        }
        state.mutations.push(`squad member add ${memberId}`);
        return ok({ ok: true });
      }
      if (pos[2] === 'set-role') {
        const row = squad.members.find((m) => m.member_id === flags['member-id']);
        if (row) row.role = flags.role;
        state.mutations.push(`squad member set-role ${flags['member-id']}`);
        return ok({ ok: true });
      }
      if (pos[2] === 'remove') {
        const index = squad.members.findIndex((m) => m.member_id === flags['member-id'] && m.member_type === (flags.type || 'agent'));
        if (index >= 0) squad.members.splice(index, 1);
        state.mutations.push(`squad member remove ${flags['member-id']}`);
        return ok({ ok: true });
      }
    }
    const squad = state.squads.find((s) => s.id === pos[2]);
    if (!squad) return fail(1, 'squad not found');
    if (action === 'get') {
      return ok({
        id: squad.id,
        name: squad.name,
        description: squad.description,
        leader_id: squad.leader_id,
        instructions: squad.instructions,
        member_count: squad.members.length,
      });
    }
    if (action === 'update') {
      if (flags.instructions !== undefined) squad.instructions = flags.instructions;
      if (flags.description !== undefined) squad.description = flags.description;
      if (flags.leader !== undefined) squad.leader_id = flags.leader;
      state.mutations.push(`squad update ${squad.name}`);
      return ok({ id: squad.id, name: squad.name });
    }
    return fail(1, `fake: squad ${pos.slice(1).join(' ')}`);
  }

  function handleAutopilot(pos, flags) {
    const action = pos[1];
    if (action === 'list') return ok({ autopilots: state.autopilots.map((a) => ({ ...a })) });
    if (action === 'create') {
      const ap = {
        id: newId('autopilot'),
        title: flags.title,
        description: flags.description || '',
        assignee_type: 'squad',
        assignee_id: flags['squad-id'],
        execution_mode: flags.mode,
        issue_title_template: flags['issue-title-template'] || null,
        project_id: flags.project || null,
        status: 'active',
      };
      state.autopilots.push(ap);
      state.triggers.set(ap.id, []);
      state.mutations.push(`autopilot create ${ap.title}`);
      return ok({ id: ap.id, autopilot: ap });
    }
    if (action === 'trigger-list') {
      return ok({ total: (state.triggers.get(pos[2]) || []).length, triggers: state.triggers.get(pos[2]) || [] });
    }
    if (action === 'trigger-add') {
      const apId = pos[2];
      if (!state.autopilots.some((a) => a.id === apId)) return fail(1, 'autopilot not found');
      const trigger = {
        id: newId('trigger'),
        autopilot_id: apId,
        kind: flags.kind || 'schedule',
        cron_expression: flags.cron || null,
        timezone: flags.timezone || 'UTC',
        enabled: true,
      };
      state.triggers.get(apId).push(trigger);
      state.mutations.push(`autopilot trigger-add ${apId}`);
      return ok({ id: trigger.id, trigger });
    }
    if (action === 'trigger-update') {
      const trigger = (state.triggers.get(pos[2]) || []).find((t) => t.id === pos[3]);
      if (!trigger) return fail(1, 'trigger not found');
      if (flags.cron) trigger.cron_expression = flags.cron;
      if (flags.timezone) trigger.timezone = flags.timezone;
      if (flags.enabled !== undefined) trigger.enabled = flags.enabled === true || flags.enabled === 'true';
      state.mutations.push(`autopilot trigger-update ${trigger.id}`);
      return ok({ id: trigger.id, trigger });
    }
    const ap = state.autopilots.find((a) => a.id === pos[2]);
    if (!ap) return fail(1, 'autopilot not found');
    if (action === 'get') return ok({ autopilot: { ...ap }, triggers: state.triggers.get(ap.id) || [] });
    if (action === 'update') {
      if (flags.description !== undefined) ap.description = flags.description;
      if (flags.mode !== undefined) ap.execution_mode = flags.mode;
      if (flags['issue-title-template'] !== undefined) ap.issue_title_template = flags['issue-title-template'];
      if (flags['squad-id'] !== undefined) {
        ap.assignee_type = 'squad';
        ap.assignee_id = flags['squad-id'];
      }
      if (flags.project !== undefined) ap.project_id = flags.project;
      if (flags.status !== undefined) ap.status = flags.status;
      state.mutations.push(`autopilot update ${ap.id}`);
      return ok({ id: ap.id, autopilot: ap });
    }
    return fail(1, `fake: autopilot ${pos.slice(1).join(' ')}`);
  }

  function exec(rawArgs) {
    const args = rawArgs.map(String);
    state.calls.push(args);
    let i = 0;
    while (i < args.length && args[i].startsWith('--')) {
      i += args[i].includes('=') ? 1 : 2;
    }
    const { flags, positional } = parseTokens(args.slice(i));
    const [cmd] = positional;

    if (cmd === 'version') return { status: 0, stdout: 'multica 0.14.1 (fake)\n', stderr: '' };
    if (cmd === 'auth') {
      if (!state.loggedIn) return fail(1, 'not logged in; run multica login');
      return { status: 0, stdout: '', stderr: 'Server:  https://multica.example.test\nUser:    tester (tester@example.test)\n' };
    }
    if (cmd === 'runtime' && positional[1] === 'list') return ok(state.runtimes);
    if (cmd === 'workspace') return handleWorkspace(positional, flags);
    if (cmd === 'skill') return handleSkill(positional, flags);
    if (cmd === 'agent') return handleAgent(positional, flags);
    if (cmd === 'squad') return handleSquad(positional, flags);
    if (cmd === 'autopilot') return handleAutopilot(positional, flags);
    return fail(1, `fake multica: unhandled command: ${args.join(' ')}`);
  }

  return { state, exec };
}

function runWith(fake, argv, env = {}) {
  const lines = [];
  const code = main(argv, { exec: fake.exec, env, log: (line = '') => lines.push(line) });
  return { code, lines, output: lines.join('\n') };
}

function makeKeyFile(t, content = `IGNIS_API_KEY=${KEY}\n`) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ignis-key-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'ignis.env');
  fs.writeFileSync(file, content, { mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // Windows: mode bits are not POSIX
  }
  return file;
}

const BASE_ARGV = ['--runtime-id', RUNTIME_ID, '--ignis-url', IGNIS_ORIGIN, '--vault', 'sample-vault'];

test('parseArgs: defaults, required flags, URL normalization, conflicts, help', () => {
  const defaults = parseArgs(['--runtime-id', 'rt-1', '--ignis-url', 'https://ignis.example.test/']);
  assert.equal(defaults.mode, 'dry-run');
  assert.equal(defaults.ignisUrl, 'https://ignis.example.test');
  assert.equal(defaults.withAutopilot, false);
  assert.equal(defaults.visibility, 'workspace');
  assert.equal(parseArgs(['--apply', '--runtime-id', 'r', '--ignis-url', 'http://localhost:8080']).mode, 'apply');
  assert.equal(parseArgs(['--help']).help, true);
  assert.throws(() => parseArgs(['--apply', '--dry-run', '--runtime-id', 'r', '--ignis-url', 'http://localhost:8080']), UsageError);
  assert.throws(() => parseArgs(['--ignis-url', 'http://localhost:8080']), UsageError);
  assert.throws(() => parseArgs(['--runtime-id', 'r']), UsageError);
  assert.throws(() => parseArgs(['--runtime-id', 'r', '--ignis-url', 'http://localhost:8080', '--bogus']), UsageError);
  assert.throws(() => normalizeIgnisOrigin('https://ignis.example.test/api/ext/local-rest-api/mcp/'), UsageError);
  assert.throws(() => normalizeIgnisOrigin('ftp://ignis.example.test'), UsageError);
  assert.equal(normalizeIgnisOrigin('http://localhost:8080'), 'http://localhost:8080');
});

test('buildMcpConfig writes only the ${IGNIS_API_KEY} placeholder header', () => {
  const withVault = buildMcpConfig('https://ignis.example.test', 'sample-vault');
  assert.deepEqual(withVault, {
    type: 'http',
    url: 'https://ignis.example.test/api/ext/local-rest-api/mcp/',
    headers: { Authorization: 'Bearer ${IGNIS_API_KEY}', 'X-Ignis-Vault': 'sample-vault' },
  });
  const withoutVault = buildMcpConfig('http://localhost:8080', null);
  assert.deepEqual(withoutVault, {
    type: 'http',
    url: 'http://localhost:8080/api/ext/local-rest-api/mcp/',
    headers: { Authorization: 'Bearer ${IGNIS_API_KEY}' },
  });
});

test('buildSkillArchive produces a standard zip containing <skill>/SKILL.md', () => {
  for (const name of SKILL_NAMES) {
    const sourceDir = path.join(REPO_ROOT, 'skills', name);
    const entries = readZip(buildSkillArchive(name, sourceDir));
    assert.deepEqual(entries.map((e) => e.name), [`${name}/SKILL.md`]);
    assert.equal(entries[0].data.toString('utf8'), fs.readFileSync(path.join(sourceDir, 'SKILL.md'), 'utf8'));
    const meta = parseSkillFrontmatter(entries[0].data.toString('utf8'));
    assert.equal(meta.name, name);
    assert.ok(meta.description && meta.description.length > 10, `${name} has a description`);
  }
});

test('readKeyFile accepts raw and env-file keys and rejects unsafe or invalid files', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ignis-key-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const rawFile = path.join(dir, 'raw.env');
  fs.writeFileSync(rawFile, `${KEY}\n`, { mode: 0o600 });
  assert.equal(readKeyFile(rawFile), KEY);

  const envFile = path.join(dir, 'multi.env');
  fs.writeFileSync(envFile, `IGNIS_ORIGIN=${IGNIS_ORIGIN}\nexport IGNIS_API_KEY="${KEY}"\n`, { mode: 0o600 });
  assert.equal(readKeyFile(envFile), KEY);

  assert.throws(() => readKeyFile(path.join(dir, 'missing.env')), UsageError);

  const bad = path.join(dir, 'bad.env');
  fs.writeFileSync(bad, 'value with spaces\n', { mode: 0o600 });
  assert.throws(() => readKeyFile(bad), UsageError);

  if (process.platform !== 'win32') {
    const wide = path.join(dir, 'wide.env');
    fs.writeFileSync(wide, `${KEY}\n`);
    fs.chmodSync(wide, 0o644);
    assert.throws(() => readKeyFile(wide), UsageError);
  }
});

test('dry-run prints the full plan and does not mutate the workspace', () => {
  const fake = createFakeMultica();
  const run = runWith(fake, ['--dry-run', ...BASE_ARGV, '--with-autopilot']);
  assert.equal(run.code, 0, run.output);
  assert.equal(fake.state.mutations.length, 0);
  assert.equal(fake.state.calls.filter((call) => /import|create|update|add|set/.test(call.join(' '))).length, 0);
  assert.match(run.output, /计划 19/);
  assert.match(run.output, /dry-run 完成/);
  assert.match(run.output, /RESULT: PASS/);
  assert.match(run.output, /创建 skill ignis-operations/);
  assert.match(run.output, /创建 workspace MCP ignis/);
  assert.match(run.output, /创建 agent ignis-admin/);
  assert.match(run.output, /创建 autopilot「Ignis vault 健康巡检」/);
});

test('dry-run with existing agents and a missing workspace MCP reports planned, not blocked, and exits 0', () => {
  const fake = createFakeMultica();
  // Reach the real-world partial state: skills, agents, squad and autopilot exist while workspace MCP does not
  // (its creation needs a workspace owner/admin session).
  fake.state.permissions.workspaceMcp = false;
  const seed = runWith(fake, ['--apply', ...BASE_ARGV, '--skip-env', '--with-autopilot']);
  assert.equal(seed.code, 1, seed.output);
  assert.equal(fake.state.agents.length, 4);
  assert.equal(fake.state.skills.length, 3);
  assert.equal(fake.state.mcps.length, 0);
  assert.equal(fake.state.squads.length, 1);
  assert.equal(fake.state.autopilots.length, 1);
  const mutationsBefore = fake.state.mutations.length;

  const run = runWith(fake, ['--dry-run', ...BASE_ARGV, '--with-autopilot']);
  assert.equal(run.code, 0, run.output);
  assert.equal(fake.state.mutations.length, mutationsBefore, 'dry-run must not mutate');
  assert.match(run.output, /RESULT: PASS/);
  assert.match(run.output, /失败 0 · 受阻 0/);
  assert.doesNotMatch(run.output, /\[x\]/);
  assert.match(run.output, /\[>\] 创建 workspace MCP ignis/);
  for (const member of ROSTER) {
    assert.match(run.output, new RegExp(`\\[>\\] agent ${member.name}：挂载 MCP ignis（workspace MCP 创建后执行 multica agent mcp add）`));
  }
});

test('apply creates skills, MCP, 4 agents, bindings, squad, autopilot and verifies them', (t) => {
  const fake = createFakeMultica();
  const keyFile = makeKeyFile(t);
  const argv = ['--apply', ...BASE_ARGV, '--ignis-key-file', keyFile, '--with-autopilot'];
  const run = runWith(fake, argv);
  assert.equal(run.code, 0, run.output);
  assert.match(run.output, /RESULT: PASS/);
  assert.match(run.output, /校验结果：PASS/);

  assert.deepEqual(fake.state.skills.map((s) => s.name).sort(), [...SKILL_NAMES].sort());
  assert.equal(fake.state.mcps.length, 1);
  assert.deepEqual(fake.state.mcps[0].config, buildMcpConfig(IGNIS_ORIGIN, 'sample-vault'));
  assert.equal(fake.state.agents.length, 4);
  assert.equal(fake.state.squads.length, 1);
  assert.equal(fake.state.squads[0].leader_id, fake.state.agents.find((a) => a.name === 'ignis-lead').id);
  assert.equal(fake.state.squads[0].instructions.trim(), fs.readFileSync(path.join(REPO_ROOT, DEFAULTS.squadInstructionsFile), 'utf8').trim());
  assert.equal(fake.state.squads[0].members.length, 4);
  assert.equal(fake.state.autopilots.length, 1);
  assert.equal(fake.state.autopilots[0].assignee_id, fake.state.squads[0].id);
  assert.equal(fake.state.autopilots[0].execution_mode, 'create_issue');
  assert.equal(fake.state.autopilots[0].issue_title_template, DEFAULTS.autopilotIssueTitleTemplate);
  const triggers = fake.state.triggers.get(fake.state.autopilots[0].id);
  assert.equal(triggers.length, 1);
  assert.equal(triggers[0].cron_expression, DEFAULTS.autopilotCron);
  assert.equal(triggers[0].timezone, DEFAULTS.autopilotTimezone);

  for (const member of ROSTER) {
    const agent = fake.state.agents.find((a) => a.name === member.name);
    assert.ok(agent, `agent ${member.name} created`);
    assert.equal(agent.runtime_id, RUNTIME_ID);
    assert.equal(agent.visibility, 'workspace');
    assert.equal(agent.description, member.description);
    assert.equal(agent.instructions.trim(), fs.readFileSync(path.join(REPO_ROOT, member.instructionsFile), 'utf8').trim());
    const boundNames = agent.skills.map((id) => fake.state.skills.find((s) => s.id === id).name).sort();
    assert.deepEqual(boundNames, [...member.skills].sort(), `${member.name} skill bindings`);
    assert.deepEqual(agent.mcp.map((m) => m.id), [fake.state.mcps[0].id]);
    assert.equal(fake.state.env.get(agent.id).IGNIS_API_KEY, KEY);
    const squadMember = fake.state.squads[0].members.find((m) => m.member_id === agent.id);
    assert.equal(squadMember.role, member.squadRole);
  }

  // The key never appears on any command line, in any temp file left behind, or in output.
  for (const call of fake.state.calls) {
    assert.ok(!call.some((arg) => String(arg).includes(KEY)), `key leaked into CLI args: ${call.join(' ')}`);
  }
  assert.ok(!run.output.includes(KEY), 'key leaked into output');
  assert.match(run.output, /来源 --ignis-key-file 文件（路径与值不显示）/);
  assert.ok(!run.output.includes(keyFile), 'key file path is not printed');
  for (const write of fake.state.envWrites) {
    assert.equal(fs.existsSync(write.filePath), false, 'temp env file removed after set');
  }
  assert.ok(!JSON.stringify(fake.state.mcps[0].config).includes(KEY));

  // Verification output names the commands AC3 compares against.
  assert.match(run.output, /multica squad member list/);
  assert.match(run.output, /multica agent skills list/);
  assert.match(run.output, /multica agent mcp list/);
  assert.match(run.output, /multica agent env get/);
  assert.match(run.output, /\[PASS\] agent ignis-lead skill 绑定（multica agent skills list）/);
  assert.match(run.output, /\[PASS\] agent ignis-lead MCP 挂载（multica agent mcp list）/);
  assert.match(run.output, /\[PASS\] squad 成员（multica squad member list）：4 名/);
});

test('a second apply is a no-op: no duplicate skills, MCP, agents, members or triggers', (t) => {
  const fake = createFakeMultica();
  const keyFile = makeKeyFile(t);
  const argv = ['--apply', ...BASE_ARGV, '--ignis-key-file', keyFile, '--with-autopilot'];

  const first = runWith(fake, argv);
  assert.equal(first.code, 0, first.output);
  const mutationsAfterFirst = fake.state.mutations.length;
  const callsAfterFirst = fake.state.calls.length;

  const second = runWith(fake, argv);
  assert.equal(second.code, 0, second.output);
  assert.match(second.output, /校验结果：PASS/);
  assert.deepEqual(fake.state.mutations.slice(mutationsAfterFirst), [], 'second run must not mutate');
  assert.equal(fake.state.skills.length, 3);
  assert.equal(fake.state.mcps.length, 1);
  assert.equal(fake.state.agents.length, 4);
  assert.equal(fake.state.squads.length, 1);
  assert.equal(fake.state.squads[0].members.length, 4);
  assert.equal(fake.state.autopilots.length, 1);
  assert.equal(fake.state.triggers.get(fake.state.autopilots[0].id).length, 1);
  assert.ok(fake.state.calls.length > callsAfterFirst);

  // Unchanged objects are reported as reused / up to date.
  assert.match(second.output, /\[=\] skill ignis-operations 已存在 → 复用/);
  assert.match(second.output, /\[\.\] agent ignis-lead 已是最新/);
  assert.match(second.output, /\[\.\] agent ignis-lead skill 绑定已齐全/);
  assert.match(second.output, /\[\.\] agent ignis-lead 已挂载 MCP ignis/);
  assert.match(second.output, /\[\.\] agent ignis-lead 已有 IGNIS_API_KEY/);
  assert.match(second.output, /\[\.\] squad ignis-agent-squad 已是最新/);
  assert.match(second.output, /\[\.\] autopilot「Ignis vault 健康巡检」已是最新/);
  assert.match(second.output, /\[\.\] autopilot schedule 触发器已一致/);
});

test('drifted existing objects are updated in place instead of duplicated', (t) => {
  const fake = createFakeMultica();
  const keyFile = makeKeyFile(t);
  const argv = ['--apply', ...BASE_ARGV, '--ignis-key-file', keyFile, '--with-autopilot'];
  assert.equal(runWith(fake, argv).code, 0);

  const lead = fake.state.agents.find((a) => a.name === 'ignis-lead');
  lead.instructions = 'stale instructions';
  const ops = fake.state.agents.find((a) => a.name === 'ignis-vault-ops');
  ops.skills = [];
  const skill = fake.state.skills.find((s) => s.name === 'ignis-operations');
  skill.content = 'stale skill';
  const squad = fake.state.squads[0];
  squad.instructions = 'stale squad policy';
  const autopilot = fake.state.autopilots[0];
  const trigger = fake.state.triggers.get(autopilot.id)[0];
  trigger.cron_expression = '0 0 * * *';

  const before = fake.state.mutations.length;
  const run = runWith(fake, [...argv, '--update-skills', '--update-mcp', '--autopilot-cron', '0 8 * * *']);
  assert.equal(run.code, 0, run.output);
  const mutations = fake.state.mutations.slice(before);
  assert.ok(mutations.some((m) => m === 'agent update ignis-lead'), 'agent instructions updated');
  assert.ok(mutations.some((m) => m.startsWith('agent skills add ignis-vault-ops')), 'missing skill binding restored');
  assert.ok(mutations.some((m) => m === 'skill update ignis-operations'), 'skill updated');
  assert.ok(mutations.some((m) => m.startsWith('workspace mcp update')), 'MCP config replaced');
  assert.ok(mutations.some((m) => m === 'squad update ignis-agent-squad'), 'squad instructions updated');
  assert.ok(mutations.some((m) => m.startsWith('autopilot trigger-update')), 'trigger updated');

  assert.notEqual(lead.instructions, 'stale instructions');
  assert.equal(skill.content, fs.readFileSync(path.join(REPO_ROOT, 'skills', 'ignis-operations', 'SKILL.md'), 'utf8'));
  assert.equal(squad.instructions.trim(), fs.readFileSync(path.join(REPO_ROOT, DEFAULTS.squadInstructionsFile), 'utf8').trim());
  assert.equal(trigger.cron_expression, '0 8 * * *');
  assert.equal(fake.state.skills.length, 3);
  assert.equal(fake.state.mcps.length, 1);
  assert.equal(fake.state.agents.length, 4);
  assert.equal(fake.state.squads.length, 1);
  assert.equal(fake.state.squads[0].members.length, 4);
  assert.equal(fake.state.autopilots.length, 1);
  assert.equal(fake.state.triggers.get(autopilot.id).length, 1);
});

test('permission failures are reported per step, independent steps still run, exit is 1', (t) => {
  const fake = createFakeMultica({ permissions: { workspaceMcp: false, agentEnv: false, agentCreate: true } });
  const keyFile = makeKeyFile(t);
  const run = runWith(fake, ['--apply', ...BASE_ARGV, '--ignis-key-file', keyFile, '--with-autopilot']);
  assert.equal(run.code, 1, run.output);
  assert.match(run.output, /RESULT: FAIL/);

  // Independent steps completed.
  assert.equal(fake.state.skills.length, 3);
  assert.equal(fake.state.agents.length, 4);
  assert.equal(fake.state.squads.length, 1);
  assert.equal(fake.state.squads[0].members.length, 4);
  assert.equal(fake.state.autopilots.length, 1);
  for (const agent of fake.state.agents) {
    assert.equal(agent.skills.length > 0, true, `${agent.name} skill bindings still applied`);
  }
  // Dependent steps failed or were blocked.
  assert.equal(fake.state.mcps.length, 0);
  assert.equal(fake.state.env.size, 0);
  assert.match(run.output, /\[!\] 创建 workspace MCP ignis/);
  assert.match(run.output, /\[x\] agent ignis-lead 挂载 MCP ignis（依赖 workspace MCP 创建）/);
  assert.match(run.output, /\[!\] agent ignis-lead custom_env IGNIS_API_KEY/);
  assert.match(run.output, /permission|权限/i);
  // Verification reflects reality.
  assert.match(run.output, /\[FAIL\] workspace MCP ignis/);
  assert.match(run.output, /\[FAIL\] agent ignis-lead MCP 挂载/);
  assert.match(run.output, /\[FAIL\] agent ignis-lead custom_env IGNIS_API_KEY/);
  assert.match(run.output, /\[PASS\] squad 成员（multica squad member list）：4 名/);
  assert.ok(!run.output.includes(KEY), 'key leaked into output');
});

test('apply without a key fails in preflight before any mutation', () => {
  const fake = createFakeMultica();
  const run = runWith(fake, ['--apply', ...BASE_ARGV]);
  assert.equal(run.code, 2, run.output);
  assert.equal(fake.state.mutations.length, 0);
  assert.match(run.output, /IGNIS_API_KEY/);
  assert.match(run.output, /未修改工作区/);
});

test('--skip-env provisions everything except custom_env and reports SKIP', () => {
  const fake = createFakeMultica();
  const run = runWith(fake, ['--apply', ...BASE_ARGV, '--skip-env']);
  assert.equal(run.code, 0, run.output);
  assert.equal(fake.state.agents.length, 4);
  assert.equal(fake.state.env.size, 0);
  assert.match(run.output, /\[SKIP\] agent ignis-lead custom_env IGNIS_API_KEY/);
  assert.match(run.output, /RESULT: PASS（custom_env 注入已按 --skip-env 跳过）/);
});

test('preflight rejects an unknown runtime and an unauthenticated CLI without mutating', () => {
  const fake = createFakeMultica();
  const missingRuntime = runWith(fake, ['--apply', '--runtime-id', 'rt-missing', '--ignis-url', IGNIS_ORIGIN, '--skip-env']);
  assert.equal(missingRuntime.code, 2, missingRuntime.output);
  assert.equal(fake.state.mutations.length, 0);
  assert.match(missingRuntime.output, /runtime 不存在：rt-missing/);

  const loggedOut = createFakeMultica({ loggedIn: false });
  const notLoggedIn = runWith(loggedOut, ['--dry-run', ...BASE_ARGV]);
  assert.equal(notLoggedIn.code, 2, notLoggedIn.output);
  assert.match(notLoggedIn.output, /未登录/);
  assert.equal(loggedOut.state.mutations.length, 0);
});

test('--agent-provision: flag parsing and mcpServers wrapper shape', () => {
  const opts = parseArgs(['--apply', '--agent-provision', '--runtime-id', 'r', '--ignis-url', 'http://localhost:8080']);
  assert.equal(opts.agentProvision, true);
  assert.equal(parseArgs(['--apply', '--runtime-id', 'r', '--ignis-url', 'http://localhost:8080']).agentProvision, false);
  assert.deepEqual(buildAgentMcpConfig('ignis', 'http://localhost:8080', 'ignis-qa-vault'), {
    mcpServers: {
      ignis: {
        type: 'http',
        url: 'http://localhost:8080/api/ext/local-rest-api/mcp/',
        headers: { Authorization: 'Bearer ${IGNIS_API_KEY}', 'X-Ignis-Vault': 'ignis-qa-vault' },
      },
    },
  });
});

test('--agent-provision creates agents with --custom-env-file and --mcp-config-file only', (t) => {
  const fake = createFakeMultica({ permissions: { workspaceMcp: false, agentEnv: false, agentCreate: true } });
  const keyFile = makeKeyFile(t);
  const run = runWith(fake, ['--apply', '--agent-provision', ...BASE_ARGV, '--ignis-key-file', keyFile]);
  assert.equal(run.code, 0, run.output);
  assert.match(run.output, /RESULT: PASS/);
  assert.match(run.output, /校验结果：PASS/);
  assert.match(run.output, /\[SKIP\] workspace MCP ignis — --agent-provision/);
  assert.match(run.output, /\[-\] agent ignis-lead MCP 挂载 ignis（--agent-provision/);
  assert.match(run.output, /\[-\] agent ignis-lead custom_env IGNIS_API_KEY（--agent-provision/);
  assert.match(run.output, /\[PASS\] agent ignis-lead mcp_config（ignis）/);
  assert.match(run.output, /\[PASS\] agent ignis-lead custom_env IGNIS_API_KEY（multica agent list）/);
  assert.match(run.output, /\[PASS\] 无重复 active ignis-\* agent/);
  assert.equal(fake.state.mcps.length, 0);
  assert.equal(fake.state.agents.length, 4);
  for (const member of ROSTER) {
    const agent = fake.state.agents.find((a) => a.name === member.name);
    assert.ok(agent, `agent ${member.name} created`);
    assert.equal(agent.has_custom_env, true);
    assert.equal(agent.custom_env_key_count, 1);
    assert.equal(agent.mcp_config_redacted, true);
    assert.equal(fake.state.env.get(agent.id).IGNIS_API_KEY, KEY);
    assert.deepEqual(fake.state.agentMcpConfigs.get(agent.id), buildAgentMcpConfig('ignis', IGNIS_ORIGIN, 'sample-vault'));
    const boundNames = agent.skills.map((id) => fake.state.skills.find((s) => s.id === id).name).sort();
    assert.deepEqual(boundNames, [...member.skills].sort(), `${member.name} skill bindings`);
  }
  const calls = fake.state.calls.map((call) => call.join(' '));
  assert.ok(!calls.some((c) => /workspace mcp (add|update)/.test(c)));
  assert.ok(!calls.some((c) => /agent env (get|set)/.test(c)));
  assert.ok(!calls.some((c) => /agent mcp (add|enable|list)/.test(c)));
  const creates = fake.state.calls.filter((call) => call.includes('agent') && call.includes('create'));
  assert.equal(creates.length, 4);
  for (const call of creates) {
    assert.ok(call.includes('--custom-env-file'));
    assert.ok(call.includes('--mcp-config-file'));
  }
  for (const call of fake.state.calls) assert.ok(!call.some((arg) => String(arg).includes(KEY)), 'key leaked into CLI args');
  assert.ok(!run.output.includes(KEY), 'key leaked into output');
  assert.ok(!run.output.includes(keyFile), 'key file path is not printed');
  for (const write of fake.state.envCreates) assert.equal(fs.existsSync(write.filePath), false, 'temp env file removed');
  for (const write of fake.state.mcpCreateFiles) assert.equal(fs.existsSync(write.filePath), false, 'temp mcp file removed');
  assert.ok(!JSON.stringify([...fake.state.agentMcpConfigs.values()]).includes(KEY));

  // Re-running without a key is a no-op: every agent already has env + mcp_config.
  const beforeSecond = fake.state.mutations.length;
  const second = runWith(fake, ['--apply', '--agent-provision', ...BASE_ARGV]);
  assert.equal(second.code, 0, second.output);
  assert.deepEqual(fake.state.mutations.slice(beforeSecond), []);
  assert.match(second.output, /\[\.\] agent ignis-lead 已是最新/);
});

test('--agent-provision replaces legacy agents: archives old, rebuilds, migrates squad/skills, then is idempotent', (t) => {
  const fake = createFakeMultica({ permissions: { workspaceMcp: false, agentEnv: false, agentCreate: true } });
  const seed = runWith(fake, ['--apply', ...BASE_ARGV, '--skip-env', '--with-autopilot']);
  assert.equal(seed.code, 1, seed.output);
  const legacy = fake.state.agents.map((a) => ({ ...a }));
  assert.equal(legacy.length, 4);
  const legacyIds = new Set(legacy.map((a) => a.id));
  const legacyLead = legacy.find((a) => a.name === 'ignis-lead');
  assert.equal(fake.state.squads[0].leader_id, legacyLead.id);
  for (const agent of legacy) {
    assert.equal(agent.has_custom_env, false);
    assert.equal(agent.mcp_config_redacted, false);
  }

  const beforeDry = fake.state.mutations.length;
  const dry = runWith(fake, ['--dry-run', '--agent-provision', ...BASE_ARGV]);
  assert.equal(dry.code, 0, dry.output);
  assert.equal(fake.state.mutations.length, beforeDry);
  assert.match(dry.output, /\[>\] 替换 agent ignis-lead：归档旧 agent/);

  const keyFile = makeKeyFile(t);
  const callsBeforeRun = fake.state.calls.length;
  const run = runWith(fake, ['--apply', '--agent-provision', ...BASE_ARGV, '--ignis-key-file', keyFile]);
  assert.equal(run.code, 0, run.output);
  assert.match(run.output, /RESULT: PASS/);
  assert.match(run.output, /校验结果：PASS/);
  assert.match(run.output, /无重复 active ignis-\* agent/);

  const active = fake.state.agents.filter((a) => !a.archived_at);
  const archived = fake.state.agents.filter((a) => a.archived_at);
  assert.equal(active.length, 4);
  assert.equal(archived.length, 4);
  assert.deepEqual(new Set(archived.map((a) => a.id)), legacyIds);
  for (const old of legacy) {
    const row = fake.state.agents.find((a) => a.id === old.id);
    assert.ok(row, 'legacy agent is archived, not deleted');
    assert.ok(row.archived_at);
  }
  const byName = new Map(active.map((a) => [a.name, a]));
  for (const member of ROSTER) {
    const agent = byName.get(member.name);
    assert.ok(agent, `replacement ${member.name} exists`);
    assert.ok(!legacyIds.has(agent.id));
    assert.equal(agent.has_custom_env, true);
    assert.equal(agent.mcp_config_redacted, true);
    assert.equal(fake.state.env.get(agent.id).IGNIS_API_KEY, KEY);
    assert.deepEqual(fake.state.agentMcpConfigs.get(agent.id), buildAgentMcpConfig('ignis', IGNIS_ORIGIN, 'sample-vault'));
    const boundNames = agent.skills.map((id) => fake.state.skills.find((s) => s.id === id).name).sort();
    assert.deepEqual(boundNames, [...member.skills].sort(), `${member.name} skill bindings`);
  }
  const squad = fake.state.squads[0];
  assert.equal(squad.members.length, 4);
  assert.equal(squad.leader_id, byName.get('ignis-lead').id);
  for (const member of ROSTER) {
    const row = squad.members.find((m) => m.member_id === byName.get(member.name).id);
    assert.ok(row, `${member.name} is a squad member`);
    assert.equal(row.role, member.squadRole);
  }
  for (const row of squad.members) assert.ok(!legacyIds.has(row.member_id), 'legacy squad members removed');
  assert.match(run.output, /\[PASS\] squad 成员（multica squad member list）：4 名/);
  const runCalls = fake.state.calls.slice(callsBeforeRun).map((call) => call.join(' '));
  assert.ok(!runCalls.some((c) => /agent env (get|set)/.test(c)));
  assert.ok(!runCalls.some((c) => /workspace mcp (add|update)/.test(c)));
  assert.ok(!runCalls.some((c) => /agent mcp (add|enable)/.test(c)));
  for (const call of fake.state.calls.slice(callsBeforeRun)) {
    assert.ok(!call.some((arg) => String(arg).includes(KEY)), 'key leaked into CLI args');
  }
  assert.ok(!run.output.includes(KEY), 'key leaked into output');
  for (const write of fake.state.envCreates) assert.equal(fs.existsSync(write.filePath), false);
  for (const write of fake.state.mcpCreateFiles) assert.equal(fs.existsSync(write.filePath), false);

  const beforeSecond = fake.state.mutations.length;
  const second = runWith(fake, ['--apply', '--agent-provision', ...BASE_ARGV]);
  assert.equal(second.code, 0, second.output);
  assert.deepEqual(fake.state.mutations.slice(beforeSecond), []);
  assert.match(second.output, /\[\.\] agent ignis-lead 已是最新/);
  assert.match(second.output, /\[\.\] squad ignis-agent-squad 已是最新/);
  assert.match(second.output, /\[\.\] squad 成员 ignis-lead 已存在/);
});

test('--agent-provision apply without a key fails in preflight without calling agent env endpoints', () => {
  const fake = createFakeMultica({ permissions: { workspaceMcp: false, agentEnv: false, agentCreate: true } });
  const seed = runWith(fake, ['--apply', ...BASE_ARGV, '--skip-env']);
  assert.equal(seed.code, 1, seed.output);
  const before = fake.state.mutations.length;
  const run = runWith(fake, ['--apply', '--agent-provision', ...BASE_ARGV]);
  assert.equal(run.code, 2, run.output);
  assert.equal(fake.state.mutations.length, before);
  assert.ok(!fake.state.calls.some((call) => /agent env get/.test(call.join(' '))));
  assert.match(run.output, /IGNIS_API_KEY/);
  assert.match(run.output, /未修改工作区/);
});

test('main --help exits 0 and prints usage without touching the CLI', () => {
  const fake = createFakeMultica();
  const run = runWith(fake, ['--help']);
  assert.equal(run.code, 0);
  assert.equal(fake.state.calls.length, 0);
  assert.match(run.output, /--dry-run/);
  assert.match(run.output, /--apply/);
  assert.match(run.output, /--with-autopilot/);
  assert.match(run.output, /--agent-provision/);
});
