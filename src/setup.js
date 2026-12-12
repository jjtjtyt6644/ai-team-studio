// First-run checks: what a new user still needs before every screen works.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const cfg = require('./config');
const agents = require('./agents');
const { PROJECTS } = require('./transcript');

const run = (cmd, args) => new Promise((resolve) => {
  execFile(cmd, args, { timeout: 6000, windowsHide: true }, (err, stdout, stderr) => resolve(err ? null : `${stdout}${stderr}`.trim()));
});

async function findPython() {
  for (const [cmd, args] of [['py', ['-3', '--version']], ['python', ['--version']], ['python3', ['--version']]]) {
    const out = await run(cmd, args);
    const m = out && /Python (\d+)\.(\d+)/.exec(out);
    if (m) return { version: `${m[1]}.${m[2]}`, ok: +m[1] === 3 && +m[2] >= 10 };
  }
  return null;
}

function countSessions() {
  let n = 0;
  try {
    for (const d of fs.readdirSync(PROJECTS, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      for (const f of fs.readdirSync(path.join(PROJECTS, d.name))) if (f.endsWith('.jsonl')) n++;
    }
  } catch { /* no projects folder yet */ }
  return n;
}

async function status() {
  const claudeDir = path.join(os.homedir(), '.claude');
  const [cli, python] = await Promise.all([run(process.platform === 'win32' ? 'where' : 'which', ['claude']), findPython()]);
  const server = cfg.findServer();
  const serverFiles = fs.existsSync(server.script) && fs.existsSync(path.join(server.dir, 'tools.json'));
  let keys = [];
  if (serverFiles) {
    try {
      const config = cfg.loadTools(server.dir);
      keys = cfg.keyStatus(server.dir, [...new Set(Object.values(config.providers ?? {}).map((p) => p.env_var).filter(Boolean))]);
    } catch { /* bad tools.json: reported by the Tools screen */ }
  }
  const agentList = (() => { try { return agents.list([]); } catch { return []; } })();
  return {
    claude: { ok: !!cli || fs.existsSync(claudeDir), cli: !!cli, dir: fs.existsSync(claudeDir) },
    sessions: { ok: countSessions() > 0, count: countSessions() },
    python: { ok: !!python?.ok, version: python?.version ?? null },
    server: { ok: server.registered && serverFiles, registered: server.registered, files: serverFiles, dir: server.dir },
    keys: { ok: keys.some((k) => k.set), set: keys.filter((k) => k.set).length, total: keys.length },
    agents: { ok: agentList.length > 0, count: agentList.length },
  };
}

// ---- One-click ai-team server install ---------------------------------------
const CLAUDE_JSON = path.join(os.homedir(), '.claude.json');
const GLOBAL_MD = path.join(os.homedir(), '.claude', 'CLAUDE.md');
const MARK_A = '<!-- ai-team-studio:delegation -->', MARK_B = '<!-- /ai-team-studio:delegation -->';

const sh = (cmd, args, opts = {}) => new Promise((resolve) => {
  execFile(cmd, args, { timeout: 10 * 60_000, windowsHide: true, maxBuffer: 8 << 20, ...opts }, (err, stdout, stderr) =>
    resolve({ ok: !err, out: `${stdout}${stderr}`.trim(), err }));
});

/** Copy the bundled server, make its Python environment, register it with Claude Code. */
async function installServer(bundleDir, progress, { teachClaude = true } = {}) {
  const dir = path.join(os.homedir(), 'ai-team-mcp');
  const step = (id, state, detail = '') => progress({ id, state, detail });
  try {
    step('files', 'run');
    fs.mkdirSync(dir, { recursive: true });
    const kept = [];
    for (const name of ['ai_team_mcp.py', 'tools.json', 'requirements.txt', '.env.example', 'CLAUDE.md']) {
      const to = path.join(dir, name);
      // Never overwrite the user's own tools or server edits.
      if (fs.existsSync(to) && (name === 'tools.json' || name === 'ai_team_mcp.py')) { kept.push(name); continue; }
      fs.copyFileSync(path.join(bundleDir, name), to);
    }
    if (!fs.existsSync(path.join(dir, '.env'))) fs.copyFileSync(path.join(dir, '.env.example'), path.join(dir, '.env'));
    step('files', 'ok', kept.length ? `Kept your existing ${kept.join(' and ')}` : dir);

    step('python', 'run');
    const venvPy = path.join(dir, '.venv', 'Scripts', 'python.exe');
    if (!fs.existsSync(venvPy)) {
      let r = await sh('py', ['-3', '-m', 'venv', '.venv'], { cwd: dir });
      if (!r.ok) r = await sh('python', ['-m', 'venv', '.venv'], { cwd: dir });
      if (!r.ok) throw Object.assign(new Error('Could not create a Python environment. Install Python 3.10 or newer from python.org, tick "Add to PATH", then try again.'), { step: 'python' });
    }
    step('python', 'ok');

    step('packages', 'run', 'This can take a minute');
    const pip = await sh(venvPy, ['-m', 'pip', 'install', '--disable-pip-version-check', '-q', '-r', 'requirements.txt'], { cwd: dir });
    if (!pip.ok) throw Object.assign(new Error('Installing packages failed: ' + pip.out.split('\n').slice(-3).join(' ')), { step: 'packages' });
    step('packages', 'ok');

    step('register', 'run');
    const script = path.join(dir, 'ai_team_mcp.py');
    let json = {};
    if (fs.existsSync(CLAUDE_JSON)) {
      json = JSON.parse(fs.readFileSync(CLAUDE_JSON, 'utf8'));
      fs.copyFileSync(CLAUDE_JSON, CLAUDE_JSON + '.studio-backup');
    }
    json.mcpServers = { ...(json.mcpServers ?? {}), 'ai-team': { type: 'stdio', command: venvPy, args: [script], env: {} } };
    const tmp = CLAUDE_JSON + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(json, null, 2));
    fs.renameSync(tmp, CLAUDE_JSON);
    step('register', 'ok', 'Added to every project as "ai-team"');

    step('teach', 'run');
    if (teachClaude) step('teach', 'ok', teach(path.join(bundleDir, 'CLAUDE.md')) ? 'Added to %USERPROFILE%\\.claude\\CLAUDE.md' : 'Already there');
    else step('teach', 'skip', 'Skipped');
    return { ok: true, dir };
  } catch (err) {
    if (err.step) step(err.step, 'bad', err.message);
    return { ok: false, error: err.message };
  }
}

/** Put the delegation guide in the user's global CLAUDE.md, between markers so it can be updated or removed. */
function teach(guideFile) {
  const guide = fs.readFileSync(guideFile, 'utf8').trim();
  const block = `${MARK_A}\n${guide}\n${MARK_B}`;
  fs.mkdirSync(path.dirname(GLOBAL_MD), { recursive: true });
  const cur = fs.existsSync(GLOBAL_MD) ? fs.readFileSync(GLOBAL_MD, 'utf8') : '';
  if (cur.includes(MARK_A)) {
    const next = cur.replace(new RegExp(`${MARK_A}[\\s\\S]*?${MARK_B}`), block);
    if (next === cur) return false;
    fs.writeFileSync(GLOBAL_MD, next);
    return true;
  }
  if (/ai-team/i.test(cur) && /consult_muse/.test(cur)) return false; // the user already wrote their own rules
  fs.writeFileSync(GLOBAL_MD, (cur ? cur.trimEnd() + '\n\n' : '') + block + '\n');
  return true;
}

module.exports = { status, installServer, teach };
