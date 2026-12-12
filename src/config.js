// Reads and writes the ai-team MCP server's tools.json and .env.
// API key values never leave this process: the renderer only sees masked hints.
const fs = require('fs');
const os = require('os');
const path = require('path');

const CLAUDE_JSON = path.join(os.homedir(), '.claude.json');

/** Find the ai-team server from Claude Code's registration in ~/.claude.json. */
function findServer(serverName = 'ai-team') {
  let reg = null;
  try {
    const cfg = JSON.parse(fs.readFileSync(CLAUDE_JSON, 'utf8'));
    reg = cfg.mcpServers?.[serverName] ?? null;
    if (!reg && cfg.projects) {
      for (const p of Object.values(cfg.projects)) {
        if (p.mcpServers?.[serverName]) { reg = p.mcpServers[serverName]; break; }
      }
    }
  } catch { /* fall through */ }
  const script = reg?.args?.find((a) => a.endsWith('.py'));
  const dir = script ? path.dirname(script) : path.join(os.homedir(), 'ai-team-mcp');
  const python = reg?.command ?? path.join(dir, '.venv', 'Scripts', 'python.exe');
  return { name: serverName, dir, python, script: script ?? path.join(dir, 'ai_team_mcp.py'), env: reg?.env ?? {}, registered: !!reg };
}

const toolsFile = (dir) => path.join(dir, 'tools.json');
const envFile = (dir) => path.join(dir, '.env');

function loadTools(dir) {
  return JSON.parse(fs.readFileSync(toolsFile(dir), 'utf8'));
}

/** Validate and save tools.json, keeping the previous version as tools.json.bak. */
function saveTools(dir, config) {
  const errors = validate(config);
  if (errors.length) return { ok: false, errors };
  const file = toolsFile(dir);
  if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak');
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(config, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
  return { ok: true, errors: [] };
}

function validate(config) {
  const errors = [];
  const providers = config.providers ?? {};
  const names = new Set();
  for (const [id, p] of Object.entries(providers)) {
    if (!/^[a-z0-9_-]+$/i.test(id)) errors.push(`Provider id "${id}" may only use letters, digits, - and _.`);
    if (!p.label) errors.push(`Provider "${id}" needs a label.`);
    if (!/^https?:\/\//.test(p.base_url ?? '')) errors.push(`Provider "${id}" needs an http(s) base URL.`);
    if (!/^[A-Z_][A-Z0-9_]*$/.test(p.env_var ?? '')) errors.push(`Provider "${id}" needs an env var name like MY_API_KEY.`);
  }
  for (const t of config.tools ?? []) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(t.name ?? '')) errors.push(`Tool name "${t.name}" must be a valid identifier (letters, digits, _).`);
    else if (names.has(t.name)) errors.push(`Tool name "${t.name}" is used twice.`);
    names.add(t.name);
    if ((t.kind ?? 'chat') === 'chat') {
      if (!providers[t.provider]) errors.push(`Tool "${t.name}" uses unknown provider "${t.provider}".`);
      if (!t.model) errors.push(`Tool "${t.name}" needs a model.`);
    }
  }
  for (const t of config.tools ?? []) {
    if (t.kind === 'parallel') {
      for (const m of t.members ?? []) {
        if (!names.has(m)) errors.push(`Parallel tool "${t.name}" lists unknown member "${m}".`);
      }
    }
  }
  return errors;
}

// ---- .env (keys) ----------------------------------------------------------

function readEnvLines(dir) {
  try { return fs.readFileSync(envFile(dir), 'utf8').split(/\r?\n/); } catch { return []; }
}

function parseEnv(dir) {
  const out = {};
  for (const line of readEnvLines(dir)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

const mask = (v) => (!v ? '' : v.length <= 8 ? '•'.repeat(v.length) : `${'•'.repeat(8)}${v.slice(-4)}`);

/** Masked key status for each env var the providers use. */
function keyStatus(dir, envVars) {
  const env = parseEnv(dir);
  return envVars.map((name) => ({ name, set: !!env[name], hint: mask(env[name] ?? '') }));
}

/** Set (or with value === '' clear) one variable in .env, preserving other lines. */
function setKey(dir, name, value) {
  if (!/^[A-Z_][A-Z0-9_]*$/.test(name)) throw new Error('Invalid variable name');
  if (/[\r\n]/.test(value)) throw new Error('Key must be a single line');
  const lines = readEnvLines(dir);
  let found = false;
  const next = lines.map((line) => {
    if (new RegExp(`^\\s*${name}\\s*=`).test(line)) { found = true; return `${name}=${value}`; }
    return line;
  });
  if (!found) {
    while (next.length && next[next.length - 1] === '') next.pop();
    next.push(`${name}=${value}`, '');
  }
  fs.writeFileSync(envFile(dir), next.join('\n'), 'utf8');
}

function readCallLog(dir, limit = 300) {
  try {
    const lines = fs.readFileSync(path.join(dir, 'logs', 'calls.jsonl'), 'utf8').trim().split('\n');
    return lines.slice(-limit).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).reverse();
  } catch { return []; }
}

module.exports = { findServer, loadTools, saveTools, validate, keyStatus, setKey, parseEnv, readCallLog };
