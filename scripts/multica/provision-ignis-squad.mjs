#!/usr/bin/env node
// Idempotent one-command provisioning for the Ignis Agent Squad in a Multica workspace.
// Zero dependencies; Node.js 20+. Contract: templates/squad/README.md.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..');

export const SKILL_NAMES = ['ignis-operations', 'ignis-vault-init', 'ignis-vault-audit'];

export const ROSTER = [
  {
    name: 'ignis-lead',
    description: 'Ignis 小队队长：拆解任务、按操作族分派、汇总交付；只读巡检直接执行',
    instructionsFile: 'templates/squad/agents/ignis-lead.md',
    skills: ['ignis-operations', 'ignis-vault-audit'],
    squadRole: 'leader',
  },
  {
    name: 'ignis-vault-ops',
    description: 'Ignis vault 内容操作：笔记、文件夹、附件、属性、标签、链接、Canvas、Bases、回收站',
    instructionsFile: 'templates/squad/agents/ignis-vault-ops.md',
    skills: ['ignis-operations', 'ignis-vault-init'],
    squadRole: 'Vault content operations',
  },
  {
    name: 'ignis-analyst',
    description: 'Ignis 只读查询与分析：搜索、链接图、Bases/Dataview 报表、vault 巡检',
    instructionsFile: 'templates/squad/agents/ignis-analyst.md',
    skills: ['ignis-operations', 'ignis-vault-audit'],
    squadRole: 'Read-only queries and reports',
  },
  {
    name: 'ignis-admin',
    description: 'Ignis 配置与执行：插件设置与备份、命令、扩展、服务器设置',
    instructionsFile: 'templates/squad/agents/ignis-admin.md',
    skills: ['ignis-operations'],
    squadRole: 'Plugin/server configuration and commands',
  },
];

export const DEFAULTS = {
  mcpName: 'ignis',
  squadName: 'ignis-agent-squad',
  squadDescription: '操作自托管 Ignis/Obsidian vault 的 Multica 小队',
  squadInstructionsFile: 'templates/squad/squad-instructions.md',
  autopilotTitle: 'Ignis vault 健康巡检',
  autopilotRunPromptFile: 'templates/e6-autopilot/run-prompt.md',
  autopilotIssueTitleTemplate: 'Ignis vault 巡检 {{date}}',
  autopilotCron: '0 9 * * 1',
  autopilotTimezone: 'Asia/Shanghai',
  visibility: 'workspace',
};

const MCP_PATH = '/api/ext/local-rest-api/mcp/';
const MCP_AUTH_HEADER = 'Bearer ${IGNIS_API_KEY}';
const ENV_KEY = 'IGNIS_API_KEY';

export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

export class PreflightError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PreflightError';
  }
}

export class CliCallError extends Error {
  constructor(message, { status, hint } = {}) {
    super(message);
    this.name = 'CliCallError';
    this.status = status;
    this.hint = hint || null;
  }
}

export const USAGE = `Ignis Agent Squad 一键编排脚本（Multica）

在目标 Multica 工作区幂等创建 Obsidian 智能体团队：
  1. 导入 skills/ 下的 3 个 skill（ignis-operations / ignis-vault-init / ignis-vault-audit）
  2. 创建或复用 workspace MCP 服务器 ignis（Authorization: Bearer \${IGNIS_API_KEY}）
  3. 创建或更新 4 个 agent（ignis-lead / ignis-vault-ops / ignis-analyst / ignis-admin）
  4. 绑定 skill、挂载 MCP、注入 IGNIS_API_KEY（agent custom_env）
  5. 创建或复用 squad ignis-agent-squad，写入 instructions 与成员 role
  6. 加 --with-autopilot 时创建或更新 E6 巡检 autopilot 与 schedule 触发器
  7. 结束时校验并打印 squad 成员、每个 agent 的 skill 绑定与 MCP 挂载、autopilot

用法:
  node scripts/multica/provision-ignis-squad.mjs --dry-run --runtime-id <runtime-id> --ignis-url <origin> [选项]
  node scripts/multica/provision-ignis-squad.mjs --apply   --runtime-id <runtime-id> --ignis-url <origin> [选项]

模式（未给 --apply 时默认为 --dry-run）:
  --dry-run                     只读取并打印将要执行的动作，不修改工作区
  --apply                       真正执行创建与更新

必填:
  --runtime-id <id>             新建 agent 使用的 runtime id（multica runtime list --output json）
  --ignis-url <origin>          Ignis 源地址，如 https://ignis.example.com 或 http://localhost:8080
                                （脚本拼接 ${MCP_PATH}）

选项:
  --vault <vault-id>            写入 MCP 配置的 X-Ignis-Vault 头（多 vault 时使用）
  --ignis-key-file <path>       读取 IGNIS_API_KEY 的文件：内容为密钥本身，或含 IGNIS_API_KEY=... 行；
                                POSIX 上要求权限 0600。未给时读环境变量 IGNIS_API_KEY
  --with-autopilot              同时创建/校验 E6 巡检 autopilot 与 schedule 触发器
  --autopilot-cron <cron>       autopilot 定时表达式（默认 "0 9 * * 1"）
  --autopilot-timezone <tz>     autopilot 的 IANA 时区（默认 Asia/Shanghai）
  --project-id <id>             autopilot 创建的 issue 归属项目（可选）
  --mcp-name <name>             workspace MCP 名称（默认 ignis）
  --squad-name <name>           squad 名称（默认 ignis-agent-squad）
  --visibility <workspace|private>
                                agent 可见性（默认 workspace：小队成员可被 workspace 内调用）
  --update-mcp                  已存在同名 MCP 时用当前参数替换其配置（默认复用且不改配置）
  --update-skills               已存在同名 skill 时用本地 SKILL.md 更新内容与描述
  --force-key                   即使 agent 已有 IGNIS_API_KEY 也重新写入
  --skip-env                    跳过 custom_env 注入与校验（密钥由 workspace owner 另行设置时使用）
  --agent-provision             仅用 agent 会话可用的路径：不写 workspace MCP 库，也不调用 agent env set /
                                agent update --mcp-config-file（agent 会话均 403）；改为在 multica agent create
                                时用 --custom-env-file 与 --mcp-config-file 下发 IGNIS_API_KEY 与 mcp_config
                                ignis（mcpServers.ignis）。已有 agent 缺少 custom_env 或 mcp_config 时，
                                归档旧 agent（不删除）并为同名新 agent 重建，随后迁移 skill 绑定与 squad 成员。
  --workspace-id <id>           指定 Multica 工作区（默认用 CLI 当前工作区）
  -h, --help                    显示本帮助

退出码:
  0  成功（或在 --dry-run 下预检与计划成功）
  1  有步骤失败或校验失败；独立步骤仍会执行，依赖失败步骤的动作标为 blocked
  2  参数错误或预检失败（未登录、runtime 不存在、模板缺失、apply 缺密钥等），未修改工作区

幂等与失败行为:
  已存在的 skill、MCP、agent、squad、成员、skill 绑定、autopilot 与 schedule 触发器会被复用或更新，
  重复运行不会产生重复对象。某一步失败时，依赖它的后续步骤标为 blocked，其余独立步骤继续；
  修复原因后重新运行即可补齐。

安全:
  密钥只从环境变量或 0600 文件读取，不写入仓库、日志或命令行；输出中的密钥值一律遮盖为 ****。
  MCP 配置只写占位符 Authorization: Bearer \${IGNIS_API_KEY}，不写密钥字面量。
  custom_env 经 0600 临时文件传给 multica agent env set，调用后立即删除。

示例:
  # 1) 预览
  node scripts/multica/provision-ignis-squad.mjs --dry-run \\
    --runtime-id 00000000-0000-0000-0000-000000000000 \\
    --ignis-url https://ignis.example.com --vault my-vault

  # 2) 执行（密钥放在 0600 文件中）
  node scripts/multica/provision-ignis-squad.mjs --apply \\
    --runtime-id 00000000-0000-0000-0000-000000000000 \\
    --ignis-url https://ignis.example.com --vault my-vault \\
    --ignis-key-file ./ignis.env --with-autopilot

  # 3) 仅 agent 会话（workspace MCP / agent env 端点 403）时
  node scripts/multica/provision-ignis-squad.mjs --apply --agent-provision \\
    --runtime-id 00000000-0000-0000-0000-000000000000 \\
    --ignis-url https://ignis.example.com --vault my-vault \\
    --ignis-key-file ./ignis.env
`;

const VALUE_FLAGS = new Map([
  ['--runtime-id', 'runtimeId'],
  ['--ignis-url', 'ignisUrl'],
  ['--vault', 'vault'],
  ['--ignis-key-file', 'ignisKeyFile'],
  ['--autopilot-cron', 'autopilotCron'],
  ['--autopilot-timezone', 'autopilotTimezone'],
  ['--project-id', 'projectId'],
  ['--mcp-name', 'mcpName'],
  ['--squad-name', 'squadName'],
  ['--visibility', 'visibility'],
  ['--workspace-id', 'workspaceId'],
]);

const BOOL_FLAGS = new Map([
  ['--dry-run', 'dryRun'],
  ['--apply', 'apply'],
  ['--with-autopilot', 'withAutopilot'],
  ['--update-mcp', 'updateMcp'],
  ['--update-skills', 'updateSkills'],
  ['--force-key', 'forceKey'],
  ['--skip-env', 'skipEnv'],
  ['--agent-provision', 'agentProvision'],
  ['--help', 'help'],
  ['-h', 'help'],
]);

export function parseArgs(argv) {
  const raw = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    let name = token;
    let inlineValue;
    const eq = token.startsWith('--') ? token.indexOf('=') : -1;
    if (eq > 0) {
      name = token.slice(0, eq);
      inlineValue = token.slice(eq + 1);
    }
    if (BOOL_FLAGS.has(name)) {
      if (inlineValue !== undefined) throw new UsageError(`${name} 不接受取值`);
      raw[BOOL_FLAGS.get(name)] = true;
      continue;
    }
    if (VALUE_FLAGS.has(name)) {
      let value = inlineValue;
      if (value === undefined) {
        value = argv[i + 1];
        if (value === undefined) throw new UsageError(`${name} 需要一个值`);
        i += 1;
      }
      raw[VALUE_FLAGS.get(name)] = value;
      continue;
    }
    throw new UsageError(`未知参数：${token}（--help 查看用法）`);
  }

  if (raw.help) return { help: true };
  if (raw.apply && raw.dryRun) throw new UsageError('--apply 与 --dry-run 不能同时使用');

  if (!raw.runtimeId) throw new UsageError('缺少必填参数 --runtime-id（用 multica runtime list --output json 获取）');
  if (!raw.ignisUrl) throw new UsageError('缺少必填参数 --ignis-url（如 https://ignis.example.com）');
  if (raw.visibility !== undefined && !['workspace', 'private'].includes(raw.visibility)) {
    throw new UsageError('--visibility 只能是 workspace 或 private');
  }

  return {
    mode: raw.apply ? 'apply' : 'dry-run',
    runtimeId: raw.runtimeId,
    ignisUrl: normalizeIgnisOrigin(raw.ignisUrl),
    vault: raw.vault || null,
    ignisKeyFile: raw.ignisKeyFile || null,
    withAutopilot: Boolean(raw.withAutopilot),
    autopilotCron: raw.autopilotCron || DEFAULTS.autopilotCron,
    autopilotTimezone: raw.autopilotTimezone || DEFAULTS.autopilotTimezone,
    projectId: raw.projectId || null,
    mcpName: raw.mcpName || DEFAULTS.mcpName,
    squadName: raw.squadName || DEFAULTS.squadName,
    visibility: raw.visibility || DEFAULTS.visibility,
    updateMcp: Boolean(raw.updateMcp),
    updateSkills: Boolean(raw.updateSkills),
    forceKey: Boolean(raw.forceKey),
    skipEnv: Boolean(raw.skipEnv),
    agentProvision: Boolean(raw.agentProvision),
    workspaceId: raw.workspaceId || null,
    help: false,
  };
}

export function normalizeIgnisOrigin(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new UsageError(`--ignis-url 不是有效 URL：${input}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UsageError(`--ignis-url 只支持 http/https：${input}`);
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new UsageError('--ignis-url 必须是不带凭据、查询串或片段的源地址（scheme://host[:port]）');
  }
  if (url.pathname !== '/' && url.pathname !== '') {
    throw new UsageError(`--ignis-url 只填 Ignis 源地址（scheme://host[:port]）；${MCP_PATH} 由脚本拼接`);
  }
  return url.origin;
}

export function buildMcpConfig(origin, vault) {
  const headers = { Authorization: MCP_AUTH_HEADER };
  if (vault) headers['X-Ignis-Vault'] = vault;
  return { type: 'http', url: `${origin}${MCP_PATH}`, headers };
}

// `multica agent create --mcp-config-file` takes the daemon's mcpServers wrapper,
// unlike workspace mcp --server-config-file which takes the single server entry.
export function buildAgentMcpConfig(mcpName, origin, vault) {
  return { mcpServers: { [mcpName]: buildMcpConfig(origin, vault) } };
}

function isArchivedAgent(agent) {
  return Boolean(agent && (agent.archived_at || agent.archived_by));
}

function agentHasEnv(agent, skipEnv = false) {
  if (skipEnv) return true;
  return Boolean(agent && agent.has_custom_env === true && (agent.custom_env_key_count ?? 0) >= 1);
}

function agentHasAgentMcp(agent) {
  if (!agent) return false;
  if (agent.mcp_config_redacted === true) return true;
  return Boolean(agent.mcp_config && typeof agent.mcp_config === 'object' && Object.keys(agent.mcp_config).length > 0);
}

// ---------------------------------------------------------------------------
// Minimal ZIP writer (deflate) so skills can be imported from the local checkout
// without Python or network access. Layout matches `python -m zipfile -c skill.zip skill-dir`.

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function buildZip(entries, date = new Date()) {
  const dosTime = ((date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2)) & 0xffff;
  const dosDate = (((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()) & 0xffff;
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf8');
    const deflated = zlib.deflateRawSync(raw);
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(deflated.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuf, deflated);

    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(0x031e, 4);
    dir.writeUInt16LE(20, 6);
    dir.writeUInt16LE(0, 8);
    dir.writeUInt16LE(8, 10);
    dir.writeUInt16LE(dosTime, 12);
    dir.writeUInt16LE(dosDate, 14);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(deflated.length, 20);
    dir.writeUInt32LE(raw.length, 24);
    dir.writeUInt16LE(nameBuf.length, 28);
    dir.writeUInt16LE(0, 30);
    dir.writeUInt16LE(0, 32);
    dir.writeUInt16LE(0, 34);
    dir.writeUInt16LE(0, 36);
    dir.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    dir.writeUInt32LE(offset, 42);
    central.push(dir, nameBuf);

    offset += local.length + nameBuf.length + deflated.length;
  }

  const centralBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...chunks, centralBuf, eocd]);
}

function collectEntries(rootDir, prefix) {
  const out = [];
  const walk = (dir, rel) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(full, relPath);
      else if (entry.isFile()) out.push({ name: `${prefix}/${relPath}`, data: fs.readFileSync(full) });
    }
  };
  walk(rootDir, '');
  return out;
}

export function buildSkillArchive(skillName, skillDir) {
  return buildZip(collectEntries(skillDir, skillName));
}

export function parseSkillFrontmatter(text) {
  const match = String(text ?? '').match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return {};
  const out = {};
  for (const line of match[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    let value = kv[2].trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1);
    }
    out[kv[1]] = value;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Secret handling: the key is read from a 0600 file or an env var and never
// logged, echoed in command arguments, or written into the repository.

export function readKeyFile(filePath) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    throw new UsageError(`--ignis-key-file 不存在：${filePath}`);
  }
  if (!stat.isFile()) throw new UsageError(`--ignis-key-file 不是文件：${filePath}`);
  if (process.platform !== 'win32' && (stat.mode & 0o077) !== 0) {
    const mode = (stat.mode & 0o777).toString(8).padStart(4, '0');
    throw new UsageError(`--ignis-key-file 权限过宽（${mode}），必须仅属主可读：chmod 600 ${filePath}`);
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  const match = raw.match(/^\s*(?:export\s+)?IGNIS_API_KEY\s*=\s*(.*?)\s*$/m);
  let value = match ? match[1].trim() : raw.trim();
  if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
    value = value.slice(1, -1);
  }
  if (!value) throw new UsageError(`--ignis-key-file 中没有密钥：${filePath}`);
  if (/\s/.test(value)) throw new UsageError(`--ignis-key-file 中的值含空白字符，不是单个 API key：${filePath}`);
  return value;
}

export function resolveKeySource(options, env = process.env) {
  if (options.ignisKeyFile) return { key: readKeyFile(options.ignisKeyFile), source: 'file' };
  const fromEnv = env[ENV_KEY];
  if (typeof fromEnv === 'string' && fromEnv.trim()) {
    const value = fromEnv.trim();
    if (/\s/.test(value)) throw new UsageError('环境变量 IGNIS_API_KEY 含空白字符，不是单个 API key');
    return { key: value, source: 'env' };
  }
  return { key: null, source: null };
}

export function makeRedactor(secrets = []) {
  const list = secrets.filter((s) => typeof s === 'string' && s.length >= 4);
  return (text) => {
    let out = String(text ?? '');
    for (const secret of list) out = out.split(secret).join('****');
    return out;
  };
}

// ---------------------------------------------------------------------------
// Multica CLI plumbing

export function createSpawnExec(cliPath) {
  return (args) => {
    const res = spawnSync(cliPath, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
    if (res.error) {
      if (res.error.code === 'ENOENT') return { status: 127, stdout: '', stderr: `multica CLI not found (${cliPath}); install the multica CLI or set MULTICA_CLI_PATH` };
      return { status: 126, stdout: '', stderr: `cannot run multica CLI (${cliPath}): ${res.error.message}` };
    }
    return { status: res.status ?? 1, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
  };
}

function stripBom(text) {
  return String(text ?? '').replace(/^\uFEFF/, '');
}

function firstLine(text) {
  return String(text ?? '').trim().split(/\r?\n/)[0] || '';
}

function matchLine(text, regex) {
  const m = String(text ?? '').match(regex);
  return m ? m[1].trim() : null;
}

function displayArgs(args) {
  return args
    .map((arg) => {
      const s = String(arg);
      if (s.length > 60) return JSON.stringify(`${s.slice(0, 57)}...`);
      if (/[\s"'`]/.test(s)) return JSON.stringify(s);
      return s;
    })
    .join(' ');
}

function isPermissionFailure(res) {
  if (res.status === 403) return true;
  return /permission|forbidden|403/i.test(`${res.stderr || ''}\n${res.stdout || ''}`);
}

function createCli({ exec, workspaceId, redact }) {
  const prefix = workspaceId ? ['--workspace-id', workspaceId] : [];
  const raw = (args) => exec([...prefix, ...args]);
  const run = (args, { what, hint } = {}) => {
    const res = raw(args);
    if (res.status !== 0) {
      const stderr = redact((res.stderr || '').trim());
      const stdout = redact((res.stdout || '').trim());
      const label = what || `multica ${displayArgs(args)}`;
      const detail = stderr || stdout || `exit ${res.status}`;
      const permHint = hint || (isPermissionFailure(res)
        ? '该操作需要更高的 Multica 权限（workspace owner/admin 或 agent owner 会话）；换有权限的会话后重试，或参考 --help 的 --skip-env 说明。'
        : null);
      throw new CliCallError(`${label} 失败（exit ${res.status}）：${detail}`, { status: res.status, hint: permHint });
    }
    return res.stdout;
  };
  const runJson = (args, opts = {}) => {
    const out = run(args, opts);
    try {
      return JSON.parse(stripBom(out));
    } catch {
      throw new CliCallError(`${opts.what || `multica ${displayArgs(args)}`} 返回的不是 JSON：${redact(firstLine(out))}`);
    }
  };
  return { raw, run, runJson };
}

function asArray(value, key) {
  if (Array.isArray(value)) return value;
  if (value && key && Array.isArray(value[key])) return value[key];
  if (value && Array.isArray(value.items)) return value.items;
  return [];
}

function pickId(obj) {
  if (!obj || typeof obj !== 'object') return null;
  if (typeof obj.id === 'string' && obj.id) return obj.id;
  for (const key of ['skill', 'agent', 'squad', 'autopilot', 'server', 'mcp_server', 'trigger', 'data']) {
    const nested = obj[key];
    if (nested && typeof nested === 'object' && typeof nested.id === 'string' && nested.id) return nested.id;
  }
  return null;
}

function normalizeText(text) {
  return String(text ?? '').replace(/\r\n/g, '\n').trim();
}

function readRequiredFile(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    throw new PreflightError(`缺少模板文件：${path.relative(REPO_ROOT, file)}`);
  }
  if (!text.trim()) throw new PreflightError(`模板文件为空：${path.relative(REPO_ROOT, file)}`);
  return text;
}

function writePrivateFile(dir, name, data) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, data, { mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // Windows does not apply POSIX modes; the file still lives in a per-run temp dir.
  }
  return file;
}

function safeUnlink(file) {
  try {
    fs.unlinkSync(file);
  } catch {
    // best effort
  }
}

// ---------------------------------------------------------------------------
// Provisioning

const MARKERS = {
  created: '[+]',
  updated: '[~]',
  reused: '[=]',
  unchanged: '[.]',
  skipped: '[-]',
  failed: '[!]',
  blocked: '[x]',
  planned: '[>]',
};

function createReporter(dryRun, log) {
  const counts = { created: 0, updated: 0, reused: 0, unchanged: 0, skipped: 0, failed: 0, blocked: 0, planned: 0 };
  const problems = [];
  const report = (kind, text, error) => {
    counts[kind] += 1;
    log(`  ${MARKERS[kind]} ${text}`);
    if (kind === 'failed' || kind === 'blocked') {
      problems.push({ kind, text, error });
      if (error?.hint) log(`      ↳ ${error.hint}`);
    }
  };
  return { counts, problems, report };
}

export function runProvision(options, deps = {}) {
  const env = deps.env || process.env;
  const log = deps.log || ((line = '') => console.log(line));
  const exec = deps.exec || createSpawnExec(env.MULTICA_CLI_PATH || 'multica');
  const dryRun = options.mode !== 'apply';
  const { key, source } = resolveKeySource(options, env);
  const redact = makeRedactor(key ? [key] : []);
  const cli = createCli({ exec, workspaceId: options.workspaceId, redact });
  const { counts, problems, report } = createReporter(dryRun, log);
  const planKind = (kind) => (dryRun ? 'planned' : kind);

  let tmpDir = null;
  const ensureTmpDir = () => {
    if (!tmpDir) {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ignis-squad-'));
      try {
        fs.chmodSync(tmpDir, 0o700);
      } catch {
        // Windows has no POSIX mode bits.
      }
    }
    return tmpDir;
  };

  try {
    // ---------- preflight ----------
    log('== 预检 ==');
    log(`  模式       ${dryRun ? '--dry-run（只读；不会修改工作区）' : '--apply（将修改工作区）'}`);

    let res = cli.raw(['version']);
    if (res.status !== 0) {
      throw new PreflightError(
        `无法运行 multica CLI：${redact(firstLine(res.stderr) || `exit ${res.status}`)}。\n  请安装 multica CLI，或把环境变量 MULTICA_CLI_PATH 设为它的可执行文件路径。`,
      );
    }
    log(`  CLI        ${firstLine(res.stdout) || 'multica'}`);

    res = cli.raw(['auth', 'status']);
    if (res.status !== 0) {
      throw new PreflightError(
        `Multica CLI 未登录：${redact(firstLine(res.stderr) || `exit ${res.status}`)}。\n  请先运行 multica login（或 multica login --token）。`,
      );
    }
    // `multica auth status` writes its Server/User lines to stderr.
    const authText = `${res.stdout}\n${res.stderr}`;
    const server = matchLine(authText, /^Server:\s*(.+)$/m);
    const user = matchLine(authText, /^User:\s*(.+)$/m);
    log(`  会话       ${user || '（未知用户）'} @ ${server || '（未知服务器）'}`);
    if (server && options.ignisUrl.startsWith('http://') && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(options.ignisUrl)) {
      log('  注意       --ignis-url 使用明文 http；非本机部署请用 https，避免请求头中的密钥在链路上明文传输');
    }

    const ws = cli.runJson(['workspace', 'get', '--output', 'json'], { what: '读取当前工作区（multica workspace get）' });
    log(`  工作区     ${ws.name} (${ws.id})`);

    const runtimes = asArray(cli.runJson(['runtime', 'list', '--output', 'json'], { what: 'multica runtime list' }));
    const runtime = runtimes.find((r) => r.id === options.runtimeId);
    if (!runtime) {
      const available = runtimes.map((r) => `    - ${r.id}  ${r.name}${r.status ? ` [${r.status}]` : ''}`).join('\n');
      throw new PreflightError(`runtime 不存在：${options.runtimeId}\n  用 multica runtime list --output json 取一个可用 runtime id：\n${available}`);
    }
    log(`  Runtime    ${runtime.name} (${runtime.id}) [${runtime.status || 'unknown'}]`);
    if (runtime.status && runtime.status !== 'online') {
      log(`  注意       runtime 当前为 ${runtime.status}；新 agent 在 runtime 上线前不会运行`);
    }

    const instructionsByAgent = new Map();
    for (const member of ROSTER) {
      instructionsByAgent.set(member.name, readRequiredFile(path.join(REPO_ROOT, member.instructionsFile)));
    }
    const squadInstructions = readRequiredFile(path.join(REPO_ROOT, DEFAULTS.squadInstructionsFile));
    let autopilotPrompt = null;
    if (options.withAutopilot) autopilotPrompt = readRequiredFile(path.join(REPO_ROOT, DEFAULTS.autopilotRunPromptFile));
    for (const skillName of SKILL_NAMES) readRequiredFile(path.join(REPO_ROOT, 'skills', skillName, 'SKILL.md'));
    log(`  模板       ${ROSTER.length} 个 agent instructions、squad instructions${options.withAutopilot ? '、E6 run prompt' : ''}、${SKILL_NAMES.length} 个 skill 均存在`);

    const mcpConfig = buildMcpConfig(options.ignisUrl, options.vault);
    log(`  MCP 配置   ${options.mcpName} → ${mcpConfig.url}${options.vault ? `（X-Ignis-Vault: ${options.vault}）` : ''}`);
    log(`  密钥       ${
      options.skipEnv
        ? '--skip-env（跳过 custom_env 注入）'
        : key
          ? `来源 ${source === 'file' ? '--ignis-key-file 文件（路径与值不显示）' : '环境变量 IGNIS_API_KEY（值不显示）'}`
          : '未提供（需要时用 --ignis-key-file 或环境变量 IGNIS_API_KEY）'
    }`);
    if (options.agentProvision) {
      log('  路径       --agent-provision（agent 会话安全：IGNIS_API_KEY 与 mcp_config 随 agent create 下发，不写 workspace MCP）');
    }

    // ---------- discovery ----------
    log('');
    log('== 当前工作区状态 ==');
    const skills = asArray(cli.runJson(['skill', 'list', '--output', 'json'], { what: 'multica skill list' }));
    const mcpServers = asArray(cli.runJson(['workspace', 'mcp', 'list', '--output', 'json'], { what: 'multica workspace mcp list' }));
    const agentsAll = asArray(cli.runJson(['agent', 'list', '--include-archived', '--output', 'json'], { what: 'multica agent list' }));
    const agents = agentsAll.filter((a) => !isArchivedAgent(a));
    const squads = asArray(cli.runJson(['squad', 'list', '--output', 'json'], { what: 'multica squad list' }));
    let autopilots = [];
    if (options.withAutopilot) {
      const apData = cli.runJson(['autopilot', 'list', '--output', 'json'], { what: 'multica autopilot list' });
      autopilots = asArray(apData.autopilots ?? apData);
    }

    const rosterNames = new Set(ROSTER.map((m) => m.name));
    const skillByName = new Map(skills.map((s) => [s.name, s]));
    const existingMcp = mcpServers.find((m) => m.name === options.mcpName) || null;
    const agentMatches = agents.filter((a) => rosterNames.has(a.name));
    const agentByName = new Map();
    for (const agent of agentMatches) {
      if (agentByName.has(agent.name)) {
        throw new PreflightError(`工作区中有多个名为 ${agent.name} 的 agent，无法确定复用哪一个；请先归档或改名多余的 agent。未修改工作区。`);
      }
      agentByName.set(agent.name, agent);
    }
    const squadMatches = squads.filter((s) => s.name === options.squadName);
    if (squadMatches.length > 1) {
      throw new PreflightError(`工作区中有多个名为 ${options.squadName} 的 squad（${squadMatches.map((s) => s.id).join(', ')}），无法确定复用哪一个。未修改工作区。`);
    }
    const existingSquad = squadMatches[0] || null;
    const autopilotMatches = options.withAutopilot ? autopilots.filter((a) => a.title === DEFAULTS.autopilotTitle) : [];
    if (autopilotMatches.length > 1) {
      throw new PreflightError(`工作区中有 ${autopilotMatches.length} 个标题为「${DEFAULTS.autopilotTitle}」的 autopilot，无法确定复用哪一个；请先清理多余的 autopilot。未修改工作区。`);
    }

    log(`  skills     ${SKILL_NAMES.map((n) => `${n}: ${skillByName.has(n) ? '已存在' : '缺失'}`).join(' · ')}`);
    log(`  MCP        ${options.agentProvision ? `${options.mcpName}: --agent-provision（使用每 agent 的 mcp_config）` : `${options.mcpName}: ${existingMcp ? `已存在 (${existingMcp.id})` : '缺失'}`}`);
    log(`  agents     ${ROSTER.map((m) => `${m.name}: ${agentByName.has(m.name) ? '已存在' : '缺失'}`).join(' · ')}`);
    log(`  squad      ${options.squadName}: ${existingSquad ? `已存在 (${existingSquad.id})` : '缺失'}`);
    if (options.withAutopilot) {
      log(`  autopilot  ${DEFAULTS.autopilotTitle}: ${autopilotMatches.length ? `已存在 (${autopilotMatches[0].id})` : '缺失'}`);
    }

    // apply needs a key unless every roster agent already carries IGNIS_API_KEY.
    if (!dryRun && !options.skipEnv && !key) {
      let allHaveKey = true;
      let probeError = null;
      for (const member of ROSTER) {
        const existing = agentByName.get(member.name);
        if (!existing) {
          allHaveKey = false;
          break;
        }
        if (options.agentProvision) {
          if (!agentHasEnv(existing) || !agentHasAgentMcp(existing)) {
            allHaveKey = false;
            break;
          }
          continue;
        }
        try {
          const envMap = cli.runJson(['agent', 'env', 'get', existing.id, '--output', 'json'], {
            what: `读取 ${member.name} 的 custom_env（multica agent env get）`,
          });
          if (!envMap || typeof envMap !== 'object' || !Object.prototype.hasOwnProperty.call(envMap, ENV_KEY)) {
            allHaveKey = false;
            break;
          }
        } catch (err) {
          allHaveKey = false;
          probeError = err;
          break;
        }
      }
      if (!allHaveKey) {
        const reason = probeError ? `\n  读取 agent custom_env 失败：${probeError.message}` : '';
        throw new PreflightError(
          `--apply 需要 ${ENV_KEY} 才能注入 custom_env，但未提供密钥来源。${reason}\n  用环境变量 IGNIS_API_KEY 或 --ignis-key-file <0600 文件> 提供；或用 --skip-env 跳过 custom_env 注入。未修改工作区。`,
        );
      }
      log(`  密钥       未提供，但 ${ROSTER.length} 个 agent 均已有 ${ENV_KEY}，本次跳过写入`);
    }

    log('');
    log(dryRun ? '== 计划（--dry-run，不修改工作区） ==' : '== 执行 ==');

    // ---------- 1. skills ----------
    const skillIds = new Map();
    const failedSkills = new Set();
    for (const skillName of SKILL_NAMES) {
      const existing = skillByName.get(skillName);
      const scriptPath = path.join(REPO_ROOT, 'skills', skillName, 'SKILL.md');
      if (existing) {
        skillIds.set(skillName, existing.id);
        if (!options.updateSkills) {
          report(planKind('reused'), `skill ${skillName} 已存在 → 复用 (${existing.id})`);
          continue;
        }
        if (dryRun) {
          report('planned', `skill ${skillName} 已存在 → 检查本地 SKILL.md 是否需更新 (${existing.id})`);
          continue;
        }
        try {
          const localText = fs.readFileSync(scriptPath, 'utf8');
          const remote = cli.runJson(['skill', 'get', existing.id, '--with-content', '--output', 'json'], {
            what: `读取 skill ${skillName}（multica skill get）`,
          });
          if (normalizeText(remote.content) === normalizeText(localText)) {
            report('unchanged', `skill ${skillName} 内容一致 (${existing.id})`);
          } else {
            const meta = parseSkillFrontmatter(localText);
            const args = ['skill', 'update', existing.id, '--content-file', scriptPath];
            if (meta.description) args.push('--description', meta.description);
            if (remote.revision !== undefined) args.push('--base-revision', String(remote.revision));
            args.push('--output', 'json');
            cli.runJson(args, { what: `更新 skill ${skillName}（multica skill update）` });
            report('updated', `skill ${skillName} 内容已更新 (${existing.id})`);
          }
        } catch (err) {
          report('failed', `更新 skill ${skillName}`, err);
        }
        continue;
      }
      if (dryRun) {
        report('planned', `创建 skill ${skillName}（从 skills/${skillName} 打包 → multica skill import --file）`);
        continue;
      }
      try {
        const archive = buildSkillArchive(skillName, path.join(REPO_ROOT, 'skills', skillName));
        const zipPath = writePrivateFile(ensureTmpDir(), `${skillName}.zip`, archive);
        let out;
        try {
          out = cli.runJson(['skill', 'import', '--file', zipPath, '--output', 'json'], {
            what: `导入 skill ${skillName}（multica skill import）`,
          });
        } finally {
          safeUnlink(zipPath);
        }
        const id = pickId(out);
        if (!id) throw new CliCallError(`skill import ${skillName} 的返回中没有 id`);
        skillIds.set(skillName, id);
        report('created', `skill ${skillName} → ${id}`);
      } catch (err) {
        failedSkills.add(skillName);
        report('failed', `创建 skill ${skillName}`, err);
      }
    }

    // ---------- 2. workspace MCP ----------
    let mcpId = existingMcp ? existingMcp.id : null;
    if (options.agentProvision) {
      mcpId = null;
      report(planKind('skipped'), `workspace MCP ${options.mcpName}（--agent-provision：不写 workspace MCP 库，改用每个 agent 的 mcp_config）`);
    } else if (existingMcp) {
      if (!options.updateMcp) {
        report(planKind('reused'), `workspace MCP ${options.mcpName} 已存在 → 复用 (${existingMcp.id})；配置只写不回显，如需替换配置加 --update-mcp`);
      } else if (dryRun) {
        report('planned', `workspace MCP ${options.mcpName} 已存在 → 用当前参数替换配置 (${existingMcp.id})`);
      } else {
        try {
          const cfgPath = writePrivateFile(ensureTmpDir(), 'ignis-mcp.json', JSON.stringify(mcpConfig, null, 2) + '\n');
          try {
            cli.runJson(['workspace', 'mcp', 'update', existingMcp.id, '--server-config-file', cfgPath, '--output', 'json'], {
              what: `更新 workspace MCP ${options.mcpName}（multica workspace mcp update）`,
              hint: 'workspace MCP 库需要 workspace owner/admin 会话。',
            });
          } finally {
            safeUnlink(cfgPath);
          }
          report('updated', `workspace MCP ${options.mcpName} 配置已替换 (${existingMcp.id})`);
        } catch (err) {
          report('failed', `更新 workspace MCP ${options.mcpName}`, err);
        }
      }
    } else if (dryRun) {
      report('planned', `创建 workspace MCP ${options.mcpName} → ${mcpConfig.url}（Authorization: Bearer \${IGNIS_API_KEY}）`);
    } else {
      try {
        const cfgPath = writePrivateFile(ensureTmpDir(), 'ignis-mcp.json', JSON.stringify(mcpConfig, null, 2) + '\n');
        let out;
        try {
          out = cli.runJson(['workspace', 'mcp', 'add', options.mcpName, '--server-config-file', cfgPath, '--output', 'json'], {
            what: `创建 workspace MCP ${options.mcpName}（multica workspace mcp add）`,
            hint: 'workspace MCP 库需要 workspace owner/admin 会话。',
          });
        } finally {
          safeUnlink(cfgPath);
        }
        mcpId = pickId(out);
        if (!mcpId) throw new CliCallError(`workspace mcp add ${options.mcpName} 的返回中没有 id`);
        report('created', `workspace MCP ${options.mcpName} → ${mcpId}`);
      } catch (err) {
        report('failed', `创建 workspace MCP ${options.mcpName}`, err);
      }
    }

    // ---------- 3. agents ----------
    const agentIds = new Map();
    const createAgent = (member, instructions, what) => {
      const args = [
        'agent', 'create',
        '--name', member.name,
        '--runtime-id', options.runtimeId,
        '--description', member.description,
        '--instructions', instructions,
        '--visibility', options.visibility,
      ];
      const tempFiles = [];
      try {
        if (options.agentProvision) {
          if (!options.skipEnv) {
            if (!key) {
              throw new CliCallError(`缺少 ${ENV_KEY}：用 --ignis-key-file 或环境变量 IGNIS_API_KEY 提供`, {
                hint: '或用 --skip-env 跳过 custom_env 注入。',
              });
            }
            const envPath = writePrivateFile(ensureTmpDir(), `create-env-${member.name}.json`, JSON.stringify({ [ENV_KEY]: key }));
            tempFiles.push(envPath);
            args.push('--custom-env-file', envPath);
          }
          const mcpPath = writePrivateFile(
            ensureTmpDir(),
            `create-mcp-${member.name}.json`,
            JSON.stringify(buildAgentMcpConfig(options.mcpName, options.ignisUrl, options.vault), null, 2) + '\n',
          );
          tempFiles.push(mcpPath);
          args.push('--mcp-config-file', mcpPath);
        }
        args.push('--output', 'json');
        const out = cli.runJson(args, { what });
        const id = pickId(out);
        if (!id) throw new CliCallError(`${what} 的返回中没有 id`);
        return id;
      } finally {
        for (const file of tempFiles) safeUnlink(file);
      }
    };

    for (const member of ROSTER) {
      const existing = agentByName.get(member.name);
      const desiredInstructions = instructionsByAgent.get(member.name);
      const needsProvisionReplace =
        options.agentProvision && existing && (!agentHasEnv(existing, options.skipEnv) || !agentHasAgentMcp(existing));
      if (existing && !needsProvisionReplace) {
        agentIds.set(member.name, existing.id);
        const changes = [];
        if (normalizeText(existing.description) !== normalizeText(member.description)) changes.push(['--description', member.description]);
        if (normalizeText(existing.instructions) !== normalizeText(desiredInstructions)) changes.push(['--instructions', desiredInstructions]);
        if (existing.runtime_id !== options.runtimeId) changes.push(['--runtime-id', options.runtimeId]);
        if (existing.visibility !== options.visibility) changes.push(['--visibility', options.visibility]);
        if (changes.length === 0) {
          report(planKind('unchanged'), `agent ${member.name} 已是最新 (${existing.id})`);
          continue;
        }
        const fieldNames = changes.map(([flag]) => flag).join(' ');
        if (dryRun) {
          report('planned', `更新 agent ${member.name}（${fieldNames}）(${existing.id})`);
          continue;
        }
        try {
          const args = ['agent', 'update', existing.id, ...changes.flat(), '--output', 'json'];
          cli.runJson(args, { what: `更新 agent ${member.name}（multica agent update）` });
          report('updated', `agent ${member.name}（${fieldNames}）(${existing.id})`);
        } catch (err) {
          report('failed', `更新 agent ${member.name}`, err);
        }
        continue;
      }
      if (needsProvisionReplace) {
        if (dryRun) {
          report(
            'planned',
            `替换 agent ${member.name}：归档旧 agent (${existing.id})，新建带 custom_env${options.skipEnv ? '' : ` ${ENV_KEY}`} 与 mcp_config ${options.mcpName} 的同名 agent`,
          );
          continue;
        }
        let archived = false;
        let restored = false;
        try {
          cli.runJson(['agent', 'archive', existing.id, '--output', 'json'], {
            what: `归档旧 agent ${member.name}（multica agent archive）`,
          });
          archived = true;
          const id = createAgent(
            member,
            desiredInstructions,
            `创建 agent ${member.name}（multica agent create --custom-env-file --mcp-config-file）`,
          );
          agentIds.set(member.name, id);
          report('updated', `替换 agent ${member.name}：旧 agent (${existing.id}) 已归档 → 新 agent (${id})`);
        } catch (err) {
          let failure = err;
          if (archived) {
            try {
              cli.runJson(['agent', 'restore', existing.id, '--output', 'json'], {
                what: `回滚：恢复旧 agent ${member.name}（multica agent restore）`,
              });
              restored = true;
            } catch (restoreErr) {
              failure = new CliCallError(`${err.message}；回滚恢复旧 agent 失败：${restoreErr.message}`, {
                status: err.status,
                hint: '旧 agent 仍处于归档状态；修复后用 multica agent restore 恢复。',
              });
            }
          }
          if (archived && restored) agentIds.set(member.name, existing.id);
          report('failed', `替换 agent ${member.name}`, failure);
        }
        continue;
      }
      if (dryRun) {
        report(
          'planned',
          `创建 agent ${member.name}（runtime ${options.runtimeId}，visibility ${options.visibility}，instructions ${member.instructionsFile}${options.agentProvision ? `，--agent-provision：custom_env${options.skipEnv ? '' : ` ${ENV_KEY}`} + mcp_config ${options.mcpName}` : ''}）`,
        );
        continue;
      }
      try {
        const id = createAgent(member, desiredInstructions, `创建 agent ${member.name}（multica agent create）`);
        agentIds.set(member.name, id);
        report('created', `agent ${member.name} → ${id}`);
      } catch (err) {
        report('failed', `创建 agent ${member.name}`, err);
      }
    }

    // ---------- 4. bindings per agent ----------
    for (const member of ROSTER) {
      const agentId = agentIds.get(member.name);
      if (!agentId) {
        if (dryRun) {
          report('planned', `agent ${member.name}：绑定 skills [${member.skills.join(', ')}]；挂载 MCP ${options.mcpName}；注入 ${ENV_KEY}`);
        } else {
          report('blocked', `agent ${member.name} 的 skill / MCP / custom_env 绑定（依赖 agent 创建）`);
        }
        continue;
      }

      // 4a. skills
      const requiredSkillIds = member.skills.map((n) => skillIds.get(n)).filter(Boolean);
      const missingSkillNames = member.skills.filter((n) => !skillIds.has(n));
      if (missingSkillNames.length > 0) {
        if (dryRun) {
          report('planned', `agent ${member.name}：绑定 skill ${missingSkillNames.join(', ')}（随 skill 创建后执行 multica agent skills add）`);
        } else {
          report('blocked', `agent ${member.name} 绑定 skill ${missingSkillNames.join(', ')}（依赖 skill 创建）`);
        }
      } else if (dryRun) {
        report('planned', `agent ${member.name}：确保绑定 skills [${member.skills.join(', ')}]（multica agent skills add）`);
      } else {
        try {
          const bound = asArray(cli.runJson(['agent', 'skills', 'list', agentId, '--output', 'json'], {
            what: `读取 agent ${member.name} 的 skill 绑定（multica agent skills list）`,
          }));
          const boundIds = new Set(bound.map((b) => b.id));
          const missingIds = requiredSkillIds.filter((id) => !boundIds.has(id));
          if (missingIds.length === 0) {
            report('unchanged', `agent ${member.name} skill 绑定已齐全（${member.skills.join(', ')}）`);
          } else {
            cli.runJson(['agent', 'skills', 'add', agentId, '--skill-ids', missingIds.join(','), '--output', 'json'], {
              what: `给 agent ${member.name} 绑定 skill（multica agent skills add）`,
            });
            const added = member.skills.filter((n) => missingIds.includes(skillIds.get(n)));
            report('created', `agent ${member.name} 绑定 skill：${added.join(', ')}`);
          }
        } catch (err) {
          report('failed', `agent ${member.name} 绑定 skill`, err);
        }
      }

      // 4b. workspace MCP mount
      if (options.agentProvision) {
        report(planKind('skipped'), `agent ${member.name} MCP 挂载 ${options.mcpName}（--agent-provision：随 agent create 的 mcp_config 下发）`);
      } else if (!mcpId) {
        if (dryRun) {
          report('planned', `agent ${member.name}：挂载 MCP ${options.mcpName}（workspace MCP 创建后执行 multica agent mcp add）`);
        } else {
          report('blocked', `agent ${member.name} 挂载 MCP ${options.mcpName}（依赖 workspace MCP 创建）`);
        }
      } else if (dryRun) {
        report('planned', `agent ${member.name}：确保挂载 MCP ${options.mcpName}（multica agent mcp add）`);
      } else {
        try {
          const assigned = asArray(cli.runJson(['agent', 'mcp', 'list', agentId, '--output', 'json'], {
            what: `读取 agent ${member.name} 的 MCP 挂载（multica agent mcp list）`,
          }));
          const entry = assigned.find((m) => m.id === mcpId) || null;
          if (entry && entry.enabled !== false) {
            report('unchanged', `agent ${member.name} 已挂载 MCP ${entry.name || options.mcpName}`);
          } else if (entry) {
            cli.runJson(['agent', 'mcp', 'enable', agentId, mcpId, '--output', 'json'], {
              what: `启用 agent ${member.name} 的 MCP ${options.mcpName}（multica agent mcp enable）`,
            });
            report('updated', `agent ${member.name} 重新启用 MCP ${options.mcpName}`);
          } else {
            cli.runJson(['agent', 'mcp', 'add', agentId, mcpId, '--output', 'json'], {
              what: `给 agent ${member.name} 挂载 MCP ${options.mcpName}（multica agent mcp add）`,
            });
            report('created', `agent ${member.name} 挂载 MCP ${options.mcpName}`);
          }
        } catch (err) {
          report('failed', `agent ${member.name} 挂载 MCP ${options.mcpName}`, err);
        }
      }

      // 4c. custom_env IGNIS_API_KEY
      if (options.agentProvision) {
        report(planKind('skipped'), `agent ${member.name} custom_env ${ENV_KEY}（--agent-provision：随 agent create 的 --custom-env-file 下发）`);
      } else if (options.skipEnv) {
        report(planKind('skipped'), `agent ${member.name} custom_env ${ENV_KEY}（--skip-env）`);
      } else if (dryRun) {
        report('planned', `agent ${member.name}：${key ? `写入 custom_env ${ENV_KEY}` : `检查/写入 custom_env ${ENV_KEY}`}（multica agent env set）`);
      } else {
        try {
          const envMap = cli.runJson(['agent', 'env', 'get', agentId, '--output', 'json'], {
            what: `读取 agent ${member.name} 的 custom_env（multica agent env get）`,
            hint: 'agent custom_env 需要 agent owner 或 workspace owner/admin 会话。',
          });
          if (envMap && typeof envMap === 'object' && Object.prototype.hasOwnProperty.call(envMap, ENV_KEY) && !options.forceKey) {
            report('unchanged', `agent ${member.name} 已有 ${ENV_KEY}（值掩码，未改写）`);
          } else {
            if (!key) {
              throw new CliCallError(`缺少 ${ENV_KEY}：用 --ignis-key-file 或环境变量 IGNIS_API_KEY 提供`, {
                hint: '或用 --skip-env 跳过 custom_env 注入。',
              });
            }
            const merged = { ...(envMap && typeof envMap === 'object' ? envMap : {}), [ENV_KEY]: key };
            const envPath = writePrivateFile(ensureTmpDir(), `env-${member.name}.json`, JSON.stringify(merged));
            let out;
            try {
              out = cli.runJson(['agent', 'env', 'set', agentId, '--custom-env-file', envPath, '--output', 'json'], {
                what: `写入 agent ${member.name} 的 custom_env（multica agent env set）`,
                hint: 'agent custom_env 需要 agent owner 或 workspace owner/admin 会话。',
              });
            } finally {
              safeUnlink(envPath);
            }
            report('updated', `agent ${member.name} 已写入 custom_env ${ENV_KEY}（值掩码）`);
            void out;
          }
        } catch (err) {
          report('failed', `agent ${member.name} custom_env ${ENV_KEY}`, err);
        }
      }
    }

    // ---------- 5. squad ----------
    let squadId = existingSquad ? existingSquad.id : null;
    const leadMember = ROSTER[0];
    const leadAgentId = agentIds.get(leadMember.name) || null;
    const preAddedSquadMemberIds = new Set();

    if (existingSquad) {
      if (dryRun) {
        report('planned', `squad ${options.squadName} 已存在 → 复用 (${existingSquad.id})；核对 instructions、leader 与成员 role`);
      } else {
        try {
          const current = cli.runJson(['squad', 'get', existingSquad.id, '--output', 'json'], {
            what: `读取 squad ${options.squadName}（multica squad get）`,
          });
          const changes = [];
          if (leadAgentId && current.leader_id && current.leader_id !== leadAgentId) changes.push(['--leader', leadAgentId]);
          if (normalizeText(current.description) !== normalizeText(DEFAULTS.squadDescription)) changes.push(['--description', DEFAULTS.squadDescription]);
          if (normalizeText(current.instructions) !== normalizeText(squadInstructions)) changes.push(['--instructions', squadInstructions]);
          if (leadAgentId && current.leader_id !== leadAgentId) {
            // The leader must already be a member before squad update --leader accepts it.
            const currentMembers = asArray(cli.runJson(['squad', 'member', 'list', existingSquad.id, '--output', 'json'], {
              what: `读取 squad ${options.squadName} 的成员（multica squad member list）`,
            }));
            if (!currentMembers.some((m) => m.member_type === 'agent' && m.member_id === leadAgentId)) {
              cli.runJson(
                ['squad', 'member', 'add', existingSquad.id, '--member-id', leadAgentId, '--type', 'agent', '--role', leadMember.squadRole, '--output', 'json'],
                { what: `添加 squad 成员 ${leadMember.name}（multica squad member add）` },
              );
              preAddedSquadMemberIds.add(leadAgentId);
              report('created', `squad 成员 ${leadMember.name}（role: ${leadMember.squadRole}）`);
            }
          }
          if (changes.length === 0) {
            report('unchanged', `squad ${options.squadName} 已是最新 (${existingSquad.id})`);
          } else {
            const args = ['squad', 'update', existingSquad.id, ...changes.flat(), '--output', 'json'];
            cli.runJson(args, { what: `更新 squad ${options.squadName}（multica squad update）` });
            report('updated', `squad ${options.squadName}（${changes.map(([f]) => f).join(' ')}）(${existingSquad.id})`);
          }
        } catch (err) {
          report('failed', `更新 squad ${options.squadName} 的 instructions / leader`, err);
        }
      }
    } else if (dryRun) {
      report('planned', `创建 squad ${options.squadName}（leader ${leadMember.name}）并写入 ${DEFAULTS.squadInstructionsFile}`);
    } else if (!leadAgentId) {
      report('blocked', `创建 squad ${options.squadName}（依赖队长 agent ${leadMember.name} 创建）`);
    } else {
      try {
        const out = cli.runJson(
          ['squad', 'create', '--name', options.squadName, '--leader', leadAgentId, '--description', DEFAULTS.squadDescription, '--output', 'json'],
          { what: `创建 squad ${options.squadName}（multica squad create）` },
        );
        squadId = pickId(out);
        if (!squadId) throw new CliCallError(`squad create ${options.squadName} 的返回中没有 id`);
        report('created', `squad ${options.squadName} → ${squadId}`);
        try {
          cli.runJson(['squad', 'update', squadId, '--instructions', squadInstructions, '--output', 'json'], {
            what: `写入 squad ${options.squadName} 的 instructions（multica squad update）`,
          });
          report('updated', `squad ${options.squadName} 已写入 instructions`);
        } catch (err) {
          report('failed', `写入 squad ${options.squadName} 的 instructions`, err);
        }
      } catch (err) {
        report('failed', `创建 squad ${options.squadName}`, err);
      }
    }

    if (dryRun) {
      for (const member of ROSTER) {
        report('planned', `squad ${options.squadName} 成员：${member.name}（role: ${member.squadRole}）`);
      }
    } else if (!squadId) {
      report('blocked', `squad ${options.squadName} 成员与 role（依赖 squad 创建）`);
    } else {
      try {
        const members = asArray(cli.runJson(['squad', 'member', 'list', squadId, '--output', 'json'], {
          what: `读取 squad ${options.squadName} 的成员（multica squad member list）`,
        }));
        for (const member of ROSTER) {
          const agentId = agentIds.get(member.name);
          if (!agentId) {
            report('blocked', `squad 成员 ${member.name}（依赖 agent 创建）`);
            continue;
          }
          if (preAddedSquadMemberIds.has(agentId)) continue;
          const existingMember = members.find((m) => m.member_type === 'agent' && m.member_id === agentId) || null;
          if (!existingMember) {
            cli.runJson(
              ['squad', 'member', 'add', squadId, '--member-id', agentId, '--type', 'agent', '--role', member.squadRole, '--output', 'json'],
              { what: `添加 squad 成员 ${member.name}（multica squad member add）` },
            );
            report('created', `squad 成员 ${member.name}（role: ${member.squadRole}）`);
          } else if (existingMember.role !== member.squadRole) {
            cli.runJson(
              ['squad', 'member', 'set-role', squadId, '--member-id', agentId, '--member-type', 'agent', '--role', member.squadRole, '--output', 'json'],
              { what: `更新 squad 成员 ${member.name} 的 role（multica squad member set-role）` },
            );
            report('updated', `squad 成员 ${member.name} role → ${member.squadRole}`);
          } else {
            report('unchanged', `squad 成员 ${member.name} 已存在（role: ${member.squadRole}）`);
          }
        }
        // Drop squad rows left behind by archived agents or superseded roster agents.
        const rosterAgentIds = new Set(ROSTER.map((m) => agentIds.get(m.name)).filter(Boolean));
        const staleMembers = members.filter((m) => {
          if (m.member_type !== 'agent' || rosterAgentIds.has(m.member_id)) return false;
          const summary = agentsAll.find((a) => a.id === m.member_id);
          return Boolean(summary && (isArchivedAgent(summary) || agentByName.has(summary.name)));
        });
        for (const stale of staleMembers) {
          const staleName = agentNameById(agentsAll, stale.member_id) || stale.member_id;
          cli.runJson(
            ['squad', 'member', 'remove', squadId, '--member-id', stale.member_id, '--type', 'agent', '--output', 'json'],
            { what: `移除 squad 旧成员 ${staleName}（multica squad member remove）` },
          );
          report('updated', `squad 移除旧成员 ${staleName}（${stale.member_id}）`);
        }
      } catch (err) {
        report('failed', `读取或更新 squad ${options.squadName} 的成员`, err);
      }
    }

    // ---------- 6. autopilot (E6) ----------
    if (options.withAutopilot) {
      let autopilotId = autopilotMatches.length ? autopilotMatches[0].id : null;
      if (autopilotMatches.length) {
        if (dryRun) {
          report('planned', `autopilot「${DEFAULTS.autopilotTitle}」已存在 → 复用 (${autopilotId})；核对配置与 schedule 触发器`);
        } else {
          try {
            const currentData = cli.runJson(['autopilot', 'get', autopilotId, '--output', 'json'], {
              what: `读取 autopilot「${DEFAULTS.autopilotTitle}」（multica autopilot get）`,
            });
            const current = currentData.autopilot || currentData;
            const changes = [];
            if (current.assignee_type !== 'squad' || current.assignee_id !== squadId) {
              if (squadId) changes.push(['--squad-id', squadId]);
            }
            if (normalizeText(current.description) !== normalizeText(autopilotPrompt)) changes.push(['--description', autopilotPrompt]);
            if (current.execution_mode !== 'create_issue') changes.push(['--mode', 'create_issue']);
            if (current.issue_title_template !== DEFAULTS.autopilotIssueTitleTemplate) {
              changes.push(['--issue-title-template', DEFAULTS.autopilotIssueTitleTemplate]);
            }
            if (options.projectId && current.project_id !== options.projectId) changes.push(['--project', options.projectId]);
            if (changes.length === 0) {
              report('unchanged', `autopilot「${DEFAULTS.autopilotTitle}」已是最新 (${autopilotId})`);
            } else {
              cli.runJson(['autopilot', 'update', autopilotId, ...changes.flat(), '--output', 'json'], {
                what: `更新 autopilot「${DEFAULTS.autopilotTitle}」（multica autopilot update）`,
              });
              report('updated', `autopilot「${DEFAULTS.autopilotTitle}」（${changes.map(([f]) => f).join(' ')}）(${autopilotId})`);
            }
          } catch (err) {
            report('failed', `更新 autopilot「${DEFAULTS.autopilotTitle}」`, err);
          }
        }
      } else if (dryRun) {
        report('planned', `创建 autopilot「${DEFAULTS.autopilotTitle}」（squad ${options.squadName}，mode create_issue，title template "${DEFAULTS.autopilotIssueTitleTemplate}"）`);
      } else if (!squadId) {
        report('blocked', `创建 autopilot「${DEFAULTS.autopilotTitle}」（依赖 squad 创建）`);
      } else {
        try {
          const args = [
            'autopilot', 'create',
            '--title', DEFAULTS.autopilotTitle,
            '--description', autopilotPrompt,
            '--squad-id', squadId,
            '--mode', 'create_issue',
            '--issue-title-template', DEFAULTS.autopilotIssueTitleTemplate,
          ];
          if (options.projectId) args.push('--project', options.projectId);
          args.push('--output', 'json');
          const out = cli.runJson(args, { what: `创建 autopilot「${DEFAULTS.autopilotTitle}」（multica autopilot create）` });
          autopilotId = pickId(out);
          if (!autopilotId) throw new CliCallError(`autopilot create 的返回中没有 id`);
          report('created', `autopilot「${DEFAULTS.autopilotTitle}」→ ${autopilotId}`);
        } catch (err) {
          report('failed', `创建 autopilot「${DEFAULTS.autopilotTitle}」`, err);
        }
      }

      // schedule trigger
      if (!autopilotId) {
        report(dryRun ? 'planned' : 'blocked', `autopilot schedule 触发器（cron "${options.autopilotCron}" ${options.autopilotTimezone}）${dryRun ? '' : '：依赖 autopilot 创建'}`);
      } else {
        try {
          const trigData = cli.runJson(['autopilot', 'trigger-list', autopilotId, '--output', 'json'], {
            what: `读取 autopilot 触发器（multica autopilot trigger-list）`,
          });
          const triggers = asArray(trigData.triggers ?? trigData);
          const schedule = triggers.find((t) => t.kind === 'schedule') || null;
          const desiredCron = options.autopilotCron;
          const desiredTz = options.autopilotTimezone;
          if (dryRun) {
            report('planned', `autopilot schedule 触发器：确保 cron "${desiredCron}" ${desiredTz}（multica autopilot trigger-add / trigger-update）`);
          } else if (!schedule) {
            cli.runJson(
              ['autopilot', 'trigger-add', autopilotId, '--kind', 'schedule', '--cron', desiredCron, '--timezone', desiredTz, '--output', 'json'],
              { what: '创建 autopilot schedule 触发器（multica autopilot trigger-add）' },
            );
            report('created', `autopilot schedule 触发器：cron "${desiredCron}" ${desiredTz}`);
          } else if (schedule.cron_expression !== desiredCron || schedule.timezone !== desiredTz || schedule.enabled === false) {
            const args = ['autopilot', 'trigger-update', autopilotId, schedule.id, '--cron', desiredCron, '--timezone', desiredTz];
            if (schedule.enabled === false) args.push('--enabled=true');
            args.push('--output', 'json');
            cli.runJson(args, { what: '更新 autopilot schedule 触发器（multica autopilot trigger-update）' });
            report('updated', `autopilot schedule 触发器：cron "${desiredCron}" ${desiredTz}`);
          } else {
            report('unchanged', `autopilot schedule 触发器已一致：cron "${desiredCron}" ${desiredTz}`);
          }
        } catch (err) {
          report('failed', 'autopilot schedule 触发器', err);
        }
      }
    }

    // ---------- 7. verification ----------
    let verifyFailed = 0;
    if (dryRun) {
      log('');
      log('== 校验 ==');
      log('  dry-run 未修改工作区，跳过校验。加 --apply 执行并在结束时校验。');
    } else {
      verifyFailed = runVerification(cli, options, log);
    }

    log('');
    log('== 汇总 ==');
    log(
      `  创建 ${counts.created} · 更新 ${counts.updated} · 复用 ${counts.reused} · 未变 ${counts.unchanged} · 跳过 ${counts.skipped} · 失败 ${counts.failed} · 受阻 ${counts.blocked}${dryRun ? ` · 计划 ${counts.planned}` : ''}`,
    );
    if (problems.length > 0) {
      log('  未完成项：');
      for (const problem of problems) {
        const reason = problem.error?.message ? `：${problem.error.message}` : '';
        const hint = problem.error?.hint ? `（${problem.error.hint}）` : '';
        log(`    - [${problem.kind}] ${problem.text}${reason}${hint}`);
      }
    }
    const ok = counts.failed === 0 && counts.blocked === 0 && verifyFailed === 0;
    if (dryRun) log('  dry-run 完成：未修改工作区；加 --apply 执行。');
    const suffix = !dryRun && options.skipEnv ? '（custom_env 注入已按 --skip-env 跳过）' : '';
    log(`  RESULT: ${ok ? `PASS${suffix}` : 'FAIL'}`);
    return ok ? 0 : 1;
  } finally {
    if (tmpDir) {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // best effort
      }
    }
  }
}

function readProp(obj, key) {
  return obj && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;
}

function runVerification(cli, options, log) {
  log('');
  log('== 校验 ==');
  const checks = [];
  const add = (ok, label, detail) => {
    checks.push({ ok });
    log(`  [${ok ? 'PASS' : 'FAIL'}] ${label}${detail ? ` — ${detail}` : ''}`);
    return ok;
  };
  const skip = (label, detail) => {
    checks.push({ ok: true, skipped: true });
    log(`  [SKIP] ${label}${detail ? ` — ${detail}` : ''}`);
  };

  let skills = [];
  try {
    skills = asArray(cli.runJson(['skill', 'list', '--output', 'json'], { what: 'multica skill list' }));
  } catch (err) {
    add(false, '读取 skill 列表（multica skill list）', err.message);
  }
  const skillByName = new Map(skills.map((s) => [s.name, s]));
  for (const name of SKILL_NAMES) {
    const found = skillByName.get(name);
    add(Boolean(found), `skill ${name}`, found ? `id=${found.id}` : '不在工作区 skill 列表中');
  }

  let mcp = null;
  if (options.agentProvision) {
    skip(`workspace MCP ${options.mcpName}`, '--agent-provision（改用每个 agent 的 mcp_config）');
  } else {
    let mcpServers = [];
    try {
      mcpServers = asArray(cli.runJson(['workspace', 'mcp', 'list', '--output', 'json'], { what: 'multica workspace mcp list' }));
    } catch (err) {
      add(false, '读取 workspace MCP 列表（multica workspace mcp list）', err.message);
    }
    mcp = mcpServers.find((m) => m.name === options.mcpName) || null;
    add(Boolean(mcp), `workspace MCP ${options.mcpName}`, mcp ? `id=${mcp.id} transport=${mcp.transport || '?'}` : '未在工作区 MCP 库中');
  }

  let agentsAll = [];
  try {
    agentsAll = asArray(cli.runJson(['agent', 'list', '--include-archived', '--output', 'json'], { what: 'multica agent list' }));
  } catch (err) {
    add(false, '读取 agent 列表（multica agent list）', err.message);
  }
  const agents = agentsAll.filter((a) => !isArchivedAgent(a));
  const agentByName = new Map();
  for (const member of ROSTER) {
    const matches = agents.filter((a) => a.name === member.name);
    if (matches.length > 0) agentByName.set(member.name, matches[0]);
  }
  const duplicateRosterAgents = ROSTER.filter((member) => agents.filter((a) => a.name === member.name).length > 1).map(
    (member) => `${member.name}×${agents.filter((a) => a.name === member.name).length}`,
  );
  add(
    duplicateRosterAgents.length === 0,
    '无重复 active ignis-* agent',
    duplicateRosterAgents.length ? `重复：${duplicateRosterAgents.join(', ')}` : `${ROSTER.length} 个名册 agent 各 1 个活跃实例`,
  );
  for (const member of ROSTER) {
    const agent = agentByName.get(member.name);
    add(Boolean(agent), `agent ${member.name}`, agent ? `id=${agent.id} runtime=${agent.runtime_id}` : '未在 agent 列表中');
  }

  for (const member of ROSTER) {
    const agent = agentByName.get(member.name);
    if (!agent) continue;

    try {
      const bound = asArray(cli.runJson(['agent', 'skills', 'list', agent.id, '--output', 'json'], {
        what: `multica agent skills list ${agent.id}`,
      }));
      const boundNames = bound.map((b) => b.name || b.id);
      const missing = member.skills.filter(
        (name) => !bound.some((b) => (b.name === name || b.id === skillByName.get(name)?.id) && b.enabled !== false),
      );
      const extra = bound.map((b) => b.name).filter((name) => name && !member.skills.includes(name));
      add(
        missing.length === 0,
        `agent ${member.name} skill 绑定（multica agent skills list）`,
        `${boundNames.join(', ') || '（无）'}${missing.length ? `；缺少：${missing.join(', ')}` : ''}${extra.length ? `；另有：${extra.join(', ')}` : ''}`,
      );
    } catch (err) {
      add(false, `agent ${member.name} skill 绑定（multica agent skills list）`, err.message);
    }

    if (options.agentProvision) {
      add(
        agentHasAgentMcp(agent),
        `agent ${member.name} mcp_config（${options.mcpName}）`,
        agent.mcp_config_redacted === true ? '已配置（mcp_config_redacted=true，配置不回显）' : `未配置（mcp_config_redacted=${agent.mcp_config_redacted}）`,
      );
    } else {
      try {
        const assigned = asArray(cli.runJson(['agent', 'mcp', 'list', agent.id, '--output', 'json'], {
          what: `multica agent mcp list ${agent.id}`,
        }));
        const entry = assigned.find((m) => (mcp && m.id === mcp.id) || m.name === options.mcpName) || null;
        add(
          Boolean(entry && entry.enabled !== false),
          `agent ${member.name} MCP 挂载（multica agent mcp list）`,
          entry ? `${entry.name} [${entry.enabled === false ? 'disabled' : 'enabled'}]` : '未挂载',
        );
      } catch (err) {
        add(false, `agent ${member.name} MCP 挂载（multica agent mcp list）`, err.message);
      }
    }

    if (options.skipEnv) {
      skip(`agent ${member.name} custom_env ${ENV_KEY}`, '--skip-env');
    } else if (options.agentProvision) {
      const present = agentHasEnv(agent);
      add(
        present,
        `agent ${member.name} custom_env ${ENV_KEY}（multica agent list）`,
        `has_custom_env=${agent.has_custom_env === true} custom_env_key_count=${agent.custom_env_key_count ?? 0}${present ? '（值不显示）' : ''}`,
      );
    } else {
      try {
        const envMap = cli.runJson(['agent', 'env', 'get', agent.id, '--output', 'json'], {
          what: `multica agent env get ${agent.id}`,
        });
        const present = Boolean(envMap && typeof envMap === 'object' && Object.prototype.hasOwnProperty.call(envMap, ENV_KEY));
        add(present, `agent ${member.name} custom_env ${ENV_KEY}（multica agent env get）`, present ? '已设置（值掩码，不显示）' : '未设置');
      } catch (err) {
        add(false, `agent ${member.name} custom_env ${ENV_KEY}（multica agent env get）`, err.message);
      }
    }
  }

  let squads = [];
  try {
    squads = asArray(cli.runJson(['squad', 'list', '--output', 'json'], { what: 'multica squad list' }));
  } catch (err) {
    add(false, '读取 squad 列表（multica squad list）', err.message);
  }
  const squad = squads.find((s) => s.name === options.squadName) || null;
  add(Boolean(squad), `squad ${options.squadName}`, squad ? `id=${squad.id}` : '未在 squad 列表中');

  const leadAgent = agentByName.get(ROSTER[0].name) || null;
  if (squad) {
    try {
      const detail = cli.runJson(['squad', 'get', squad.id, '--output', 'json'], { what: `multica squad get ${squad.id}` });
      const sq = detail.squad || detail;
      add(Boolean(leadAgent && sq.leader_id === leadAgent.id), `squad leader（multica squad get）`, `${sq.leader_id || '?'}${leadAgent ? `（期望 ${leadAgent.id} / ${ROSTER[0].name}）` : ''}`);
      add(normalizeText(sq.instructions) === normalizeText(readRequiredFile(path.join(REPO_ROOT, DEFAULTS.squadInstructionsFile))), 'squad instructions 与模板一致', sq.instructions ? `${normalizeText(sq.instructions).length} 字符` : '为空');
    } catch (err) {
      add(false, `读取 squad 详情（multica squad get）`, err.message);
    }
    try {
      const members = asArray(cli.runJson(['squad', 'member', 'list', squad.id, '--output', 'json'], {
        what: `multica squad member list ${squad.id}`,
      }));
      const expectedIds = ROSTER.map((m) => agentByName.get(m.name)?.id).filter(Boolean);
      const missingRoles = [];
      for (const member of ROSTER) {
        const agent = agentByName.get(member.name);
        if (!agent) {
          missingRoles.push(`${member.name}（agent 缺失）`);
          continue;
        }
        const row = members.find((m) => m.member_type === 'agent' && m.member_id === agent.id);
        if (!row) missingRoles.push(`${member.name}（未加入）`);
        else if (row.role !== member.squadRole) missingRoles.push(`${member.name}（role 为 ${row.role}，期望 ${member.squadRole}）`);
      }
      const extras = members.filter((m) => m.member_type === 'agent' && !expectedIds.includes(m.member_id));
      const membersOk = missingRoles.length === 0 && (!options.agentProvision || extras.length === 0);
      add(
        membersOk,
        `squad 成员（multica squad member list）：${members.length} 名`,
        `${members.map((m) => `${m.member_type === 'agent' ? agentNameById(agentsAll, m.member_id) || m.member_id : m.member_id}=${m.role}`).join(' · ')}${missingRoles.length ? `；问题：${missingRoles.join('; ')}` : ''}${extras.length ? `；额外成员：${extras.map((m) => agentNameById(agentsAll, m.member_id) || m.member_id).join(', ')}` : ''}`,
      );
    } catch (err) {
      add(false, `读取 squad 成员（multica squad member list）`, err.message);
    }
  }

  if (options.withAutopilot) {
    try {
      const apData = cli.runJson(['autopilot', 'list', '--output', 'json'], { what: 'multica autopilot list' });
      const list = asArray(apData.autopilots ?? apData);
      const matches = list.filter((a) => a.title === DEFAULTS.autopilotTitle && a.assignee_type === 'squad' && (!squad || a.assignee_id === squad.id));
      const ap = matches[0] || null;
      add(
        Boolean(ap),
        `autopilot「${DEFAULTS.autopilotTitle}」`,
        ap ? `id=${ap.id} status=${ap.status} mode=${ap.execution_mode} title_template=${ap.issue_title_template}` : '未找到（按标题 + squad 匹配）',
      );
      if (ap) {
        const trigData = cli.runJson(['autopilot', 'trigger-list', ap.id, '--output', 'json'], {
          what: `multica autopilot trigger-list ${ap.id}`,
        });
        const triggers = asArray(trigData.triggers ?? trigData);
        const schedule = triggers.find((t) => t.kind === 'schedule') || null;
        const ok =
          Boolean(schedule) &&
          schedule.cron_expression === options.autopilotCron &&
          schedule.timezone === options.autopilotTimezone &&
          schedule.enabled !== false &&
          ap.status === 'active' &&
          ap.execution_mode === 'create_issue' &&
          ap.issue_title_template === DEFAULTS.autopilotIssueTitleTemplate;
        add(
          ok,
          'autopilot 配置与 schedule 触发器（multica autopilot trigger-list）',
          `${schedule ? `schedule "${schedule.cron_expression}" ${schedule.timezone} enabled=${schedule.enabled !== false}` : '无 schedule 触发器'}${ap.status !== 'active' ? `；status=${ap.status}` : ''}`,
        );
      }
    } catch (err) {
      add(false, 'autopilot 校验（multica autopilot list / trigger-list）', err.message);
    }
  }

  const failed = checks.filter((c) => !c.ok).length;
  log(`  校验结果：${failed === 0 ? 'PASS' : `FAIL（${failed} 项未通过）`}`);
  return failed;
}

function agentNameById(agents, id) {
  const found = agents.find((a) => a.id === id);
  return found ? found.name : null;
}

// ---------------------------------------------------------------------------
// Entry point

export function main(argv = process.argv.slice(2), deps = {}) {
  const log = deps.log || ((line = '') => console.log(line));
  let options;
  try {
    options = parseArgs(argv);
  } catch (err) {
    if (err instanceof UsageError) {
      log(`错误：${err.message}`);
      log('用法见：node scripts/multica/provision-ignis-squad.mjs --help');
      return 2;
    }
    throw err;
  }
  if (options.help) {
    log(USAGE);
    return 0;
  }
  try {
    return runProvision(options, { ...deps, log });
  } catch (err) {
    if (err instanceof UsageError || err instanceof PreflightError) {
      log(`错误：${err.message}`);
      log('预检失败，未修改工作区。');
      return 2;
    }
    throw err;
  }
}

const isMain = (() => {
  try {
    return Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
})();

if (isMain) {
  process.exitCode = main(process.argv.slice(2));
}
