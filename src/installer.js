// Install, update and uninstall for the packaged Windows app.
// The release is one self-extracting .exe. Run from anywhere but the install
// folder, it shows the installer; `--update` skips straight to updating, and the
// installed copy run with `--uninstall` removes itself (Apps & features calls that).
const { app, shell } = require('electron');
const { execFile, spawn } = require('child_process');
const fs = require('original-fs'); // plain fs: Electron's fs would open app.asar like a folder
const os = require('os');
const path = require('path');

const PRODUCT = 'AI Team Studio';
const EXE = `${PRODUCT}.exe`;
const KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\AITeamStudio';
const installDir = () => (!app.isPackaged && process.env.STUDIO_INSTALL_DIR) || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Programs', PRODUCT);
const startMenuLink = () => path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${PRODUCT}.lnk`);
const desktopLink = () => path.join(app.getPath('desktop'), `${PRODUCT}.lnk`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const run = (cmd, args) => new Promise((resolve) => {
  execFile(cmd, args, { windowsHide: true, timeout: 30_000 }, (err, stdout) => resolve(err ? null : String(stdout)));
});

/** Which mode this launch is in: 'app', 'install', 'update' or 'uninstall'. */
function mode() {
  if (process.env.STUDIO_INSTALLER) return process.env.STUDIO_INSTALLER; // self-test preview
  if (process.argv.includes('--uninstall')) return 'uninstall';
  if (!app.isPackaged) return 'app';
  const here = path.dirname(process.execPath).toLowerCase();
  if (here === installDir().toLowerCase()) return 'app';
  if (process.env.PORTABLE_EXECUTABLE_FILE) return process.argv.includes('--update') ? 'update' : 'install';
  return 'app'; // an unpacked build run in place
}

async function installed() {
  const out = await run('reg', ['query', KEY, '/v', 'DisplayVersion']);
  const m = out && /DisplayVersion\s+REG_SZ\s+(\S+)/.exec(out);
  const dir = installDir();
  return { version: m ? m[1] : null, dir, exists: fs.existsSync(path.join(dir, EXE)) };
}

/** Process ids of running copies of the installed app. Skips this process and its own helper processes. */
async function runningCopies(dir) {
  const ps = `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith('${(dir.replace(/[\\/]+$/, '') + '\\').replace(/'/g, "''")}', 'OrdinalIgnoreCase') } | ForEach-Object { "$($_.ProcessId),$($_.ParentProcessId)" }`;
  const out = await run('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps]);
  return (out ?? '').split(/\s+/).filter(Boolean).map((l) => l.split(',').map(Number))
    .filter(([pid, parent]) => pid && pid !== process.pid && parent !== process.pid).map(([pid]) => pid);
}

async function closeCopies(dir, step) {
  for (let i = 0; i < 40; i++) {
    const pids = await runningCopies(dir);
    if (!pids.length) return;
    if (i === 0) step('close', 'run', 'Closing the open copy of the app');
    if (i === 2) for (const pid of pids) await run('taskkill', ['/PID', String(pid)]); // ask it to close
    if (i === 16) for (const pid of await runningCopies(dir)) await run('taskkill', ['/PID', String(pid), '/F']);
    await wait(500);
  }
  throw Object.assign(new Error('AI Team Studio is still open. Close it and try again.'), { step: 'close' });
}

function listFiles(root) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p); else out.push({ p, rel: path.relative(root, p), size: fs.statSync(p).size });
    }
  };
  walk(root);
  return out;
}

async function rmRetry(p) {
  for (let i = 0; i < 20; i++) {
    try { fs.rmSync(p, { recursive: true, force: true }); return true; } catch { await wait(300); }
  }
  return false;
}

/** Copy this extracted build into the install folder, then add shortcuts and the Apps & features entry. */
async function install(opts, progress) {
  const step = (id, state, detail = '', pct) => progress({ id, state, detail, pct });
  const dir = installDir();
  const src = path.dirname(process.execPath);
  try {
    step('close', 'run');
    await closeCopies(dir, step);
    step('close', 'ok');

    step('copy', 'run', '', 0);
    const files = listFiles(src);
    const total = files.reduce((n, f) => n + f.size, 0) || 1;
    const stage = dir + '.new';
    await rmRetry(stage);
    let done = 0, lastSent = 0;
    for (const f of files) {
      const to = path.join(stage, f.rel);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(f.p, to);
      done += f.size;
      const now = Date.now();
      if (now - lastSent > 60) { lastSent = now; step('copy', 'run', f.rel, done / total); await wait(0); }
    }
    // Swap the new build in, so a failed copy never leaves a broken install behind.
    const old = dir + '.old';
    await rmRetry(old);
    if (fs.existsSync(dir)) {
      let moved = false;
      for (let i = 0; i < 20 && !moved; i++) { try { fs.renameSync(dir, old); moved = true; } catch { await wait(300); } }
      if (!moved) throw Object.assign(new Error('The install folder is in use. Close any window showing it and try again.'), { step: 'copy' });
    }
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    try { fs.renameSync(stage, dir); } catch (err) {
      if (fs.existsSync(old) && !fs.existsSync(dir)) fs.renameSync(old, dir); // put the previous version back
      throw Object.assign(new Error(`Couldn't finish copying: ${err.message}`), { step: 'copy' });
    }
    await rmRetry(old);
    step('copy', 'ok', `${(total / 1048576).toFixed(0)} MB`, 1);

    step('shortcuts', 'run');
    const exe = path.join(dir, EXE);
    const link = { target: exe, description: 'Watch how Claude works and edit your AI tools', icon: exe, iconIndex: 0, appUserModelId: 'com.aiteamstudio.app' };
    if (opts.startMenu !== false) shell.writeShortcutLink(startMenuLink(), 'create', link);
    if (opts.desktop) shell.writeShortcutLink(desktopLink(), 'create', link);
    else if (fs.existsSync(desktopLink())) fs.rmSync(desktopLink(), { force: true });
    step('shortcuts', 'ok', [opts.startMenu !== false && 'Start menu', opts.desktop && 'desktop'].filter(Boolean).join(' and ') || 'None');

    step('register', 'run');
    const size = Math.round(total / 1024);
    const add = (name, type, value) => run('reg', ['add', KEY, '/v', name, '/t', type, '/d', String(value), '/f']);
    await add('DisplayName', 'REG_SZ', PRODUCT);
    await add('DisplayVersion', 'REG_SZ', app.getVersion());
    await add('Publisher', 'REG_SZ', PRODUCT);
    await add('DisplayIcon', 'REG_SZ', exe);
    await add('InstallLocation', 'REG_SZ', dir);
    await add('UninstallString', 'REG_SZ', `"${exe}" --uninstall`);
    await add('EstimatedSize', 'REG_DWORD', size);
    await add('NoModify', 'REG_DWORD', 1);
    await add('NoRepair', 'REG_DWORD', 1);
    step('register', 'ok', 'Listed in Apps & features');
    return { ok: true, dir };
  } catch (err) {
    step(err.step ?? 'copy', 'bad', err.message);
    return { ok: false, error: err.message };
  }
}

/** Remove shortcuts, the Apps & features entry, and (once this window closes) the program folder. */
async function uninstall(opts, progress) {
  const step = (id, state, detail = '') => progress({ id, state, detail });
  const dir = installDir();
  try {
    step('close', 'run');
    await closeCopies(dir, step);
    step('close', 'ok');

    step('shortcuts', 'run');
    for (const l of [startMenuLink(), desktopLink()]) fs.rmSync(l, { force: true });
    step('shortcuts', 'ok');

    step('register', 'run');
    await run('reg', ['delete', KEY, '/f']);
    step('register', 'ok');

    step('data', 'run');
    const removed = [];
    if (opts.removeData) { scheduleRemoval(app.getPath('userData')); removed.push('settings'); }
    if (opts.removeServer) {
      const cfgFile = path.join(os.homedir(), '.claude.json');
      try {
        const json = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
        if (json.mcpServers?.['ai-team']) {
          delete json.mcpServers['ai-team'];
          fs.writeFileSync(cfgFile + '.tmp', JSON.stringify(json, null, 2));
          fs.renameSync(cfgFile + '.tmp', cfgFile);
        }
      } catch { /* no Claude config */ }
      const srv = path.join(os.homedir(), 'ai-team-mcp');
      if (fs.existsSync(path.join(srv, 'ai_team_mcp.py'))) await rmRetry(srv); // only if it really is the server folder
      removed.push('ai-team server');
    }
    step('data', 'ok', removed.length ? `Removed ${removed.join(' and ')}` : 'Kept your settings and the ai-team server');

    step('files', 'run');
    scheduleRemoval(dir);
    step('files', 'ok', 'Finishes when this window closes');
    return { ok: true };
  } catch (err) {
    step(err.step ?? 'files', 'bad', err.message);
    return { ok: false, error: err.message };
  }
}

const pendingRemovals = [];
/** Only ever removes this app's own folders: never a drive root, home folder or anything unexpected. */
function scheduleRemoval(p) {
  const full = path.resolve(p);
  const ok = [installDir(), app.getPath('userData')].some((x) => path.resolve(x).toLowerCase() === full.toLowerCase())
    && full.split(path.sep).length >= 4 && !/["%^&|<>]/.test(full);
  if (ok) pendingRemovals.push(full);
}

/** After the app exits, delete folders it was running from. */
function finishRemoval() {
  if (!pendingRemovals.length || process.env.STUDIO_INSTALLER) return;
  const cmds = pendingRemovals.map((p) => `rmdir /s /q "${p}"`).join(' & ');
  // Verbatim, so cmd sees the quotes around paths with spaces.
  spawn('cmd.exe', ['/d', '/s', '/c', `"ping -n 3 127.0.0.1 >nul & ${cmds}"`], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true, cwd: os.tmpdir() }).unref();
}

function launchInstalled() {
  const exe = path.join(installDir(), EXE);
  spawn(exe, [], { detached: true, stdio: 'ignore', cwd: installDir() }).unref();
}

module.exports = { mode, installed, install, uninstall, finishRemoval, launchInstalled, installDir, PRODUCT };
