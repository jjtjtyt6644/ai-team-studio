const { app, BrowserWindow, ipcMain, shell, nativeTheme } = require('electron');
const path = require('path');
if (process.env.STUDIO_THEME) nativeTheme.themeSource = process.env.STUDIO_THEME; // 'light' | 'dark' for self-tests
const cfg = require('./config');
const mcp = require('./mcp-client');
const { SessionLog, listSessions } = require('./transcript');
const agents = require('./agents');
const updater = require('./updater');
const fs = require('fs');
const { dialog } = require('electron');

let win;
let server = cfg.findServer();
let watched = null; // { log: SessionLog, timer }

function createWindow() {
  win = new BrowserWindow({
    width: 1500, height: 940, minWidth: 1000, minHeight: 640,
    title: 'AI Team Studio', backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b0b0b' : '#ffffff', autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // Links open in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

const envVarsOf = (config) => [...new Set(Object.values(config.providers ?? {}).map((p) => p.env_var).filter(Boolean))];

// ---- MCP tool config ---------------------------------------------------------
ipcMain.handle('server:info', () => server);
ipcMain.handle('tools:load', () => {
  server = cfg.findServer();
  const config = cfg.loadTools(server.dir);
  return { server, config, keys: cfg.keyStatus(server.dir, envVarsOf(config)) };
});
ipcMain.handle('tools:validate', (_e, config) => cfg.validate(config));
ipcMain.handle('tools:save', (_e, config) => cfg.saveTools(server.dir, config));
ipcMain.handle('keys:set', (_e, name, value) => {
  cfg.setKey(server.dir, name, String(value ?? '').trim());
  const config = cfg.loadTools(server.dir);
  return cfg.keyStatus(server.dir, envVarsOf(config));
});
ipcMain.handle('mcp:list', async () => {
  try { return { ok: true, tools: await mcp.listTools(server) }; } catch (err) { return { ok: false, error: String(err?.message ?? err) }; }
});
ipcMain.handle('mcp:call', (_e, name, args) => mcp.callTool(server, name, args));
ipcMain.handle('calls:recent', () => cfg.readCallLog(server.dir));
ipcMain.handle('open:path', (_e, p) => shell.showItemInFolder(p));

// ---- Session activity --------------------------------------------------------
ipcMain.handle('sessions:list', () => listSessions());

ipcMain.handle('session:open', (_e, file) => {
  if (watched) clearInterval(watched.timer);
  const log = new SessionLog(file);
  log.refresh();
  const push = () => { if (!win?.isDestroyed()) win.webContents.send('session:update', log.snapshot()); };
  // Poll for appended lines: robust on Windows where fs.watch can miss writes.
  const timer = setInterval(() => { try { if (log.refresh()) push(); } catch { /* transient read error */ } }, 800);
  watched = { log, timer };
  return log.snapshot();
});
// ---- Subagents ---------------------------------------------------------------
ipcMain.handle('agents:list', (_e, projectDirs) => agents.list(projectDirs));
ipcMain.handle('agents:save', (_e, a, opts) => agents.save(a, opts));
ipcMain.handle('agents:preview', (_e, a) => agents.build(a));
ipcMain.handle('agents:pickFolder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Pick the project folder', properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});

// ---- About & updates ---------------------------------------------------------
ipcMain.handle('app:about', () => ({
  version: app.getVersion(), repo: updater.REPO, electron: process.versions.electron,
  changelog: fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8'),
}));
ipcMain.handle('update:check', () => updater.check(app.getVersion()));
ipcMain.handle('update:install', async () => {
  const res = await updater.install(app.getAppPath(), app.getVersion());
  if (res.openPage && res.url) shell.openExternal(res.url);
  if (res.ok && res.needsRestart) setTimeout(() => { app.relaunch(); app.exit(0); }, 1500);
  return res;
});
ipcMain.handle('open:url', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });

ipcMain.handle('session:close', () => { if (watched) clearInterval(watched.timer); watched = null; });

// Self-test: STUDIO_SNAPSHOT=<dir> opens a session, captures each view to PNG, then quits.
async function snapshotMode(dir) {
  const fs = require('fs');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (name) => fs.writeFileSync(path.join(dir, `${name}.png`), (await win.webContents.capturePage()).toPNG());
  const js = (code) => win.webContents.executeJavaScript(code);
  win.webContents.on('console-message', (_e, level, message, line, source) => { if (level >= 2) console.log(`[renderer] ${message} (${source}:${line})`); });
  await wait(2500);
  const pick = process.env.STUDIO_SNAPSHOT_SESSION ?? '';
  await js(`(async () => { const s = S.sessions.find(x => x.file.includes(${JSON.stringify(pick)}) && (${JSON.stringify(pick)} || x.hasSubagents)) ?? S.sessions[0]; await openSession(s.file); })()`);
  await wait(1500); await shot('1-activity');
  await js(`(() => { const sub = S.session.agents.find(a => a.id !== 'main'); if (sub) { S.selAgent = sub.id; renderSession(false); } })()`);
  await wait(700); await shot('2-subagent');
  await js(`(() => { selectAgent('main'); setTimeout(() => { const c = [...document.querySelectorAll('.card-h')].slice(-3)[0]; c && c.click(); setTimeout(() => document.querySelector('.card.open')?.scrollIntoView({ block: 'center' }), 150); }, 100); })()`);
  await wait(900); await shot('2b-card');
  await js(`document.querySelector('[data-view=tools]').click()`); await wait(500); await shot('3-tools');
  await js(`document.querySelector('[data-view=keys]').click()`); await wait(500); await shot('4-keys');
  await js(`document.querySelector('[data-view=calls]').click()`); await wait(1000); await shot('5-calls');
  await js(`document.querySelector('[data-view=guide]').click()`); await wait(1500); await shot('6-guide-1');
  await js(`goStep(3)`); await wait(900); await shot('7-guide-create');
  await js(`document.querySelector('[data-view=about]').click()`); await wait(2500); await shot('8-about');
  await js(`document.querySelector('#tab-activity').click(); document.querySelector('.session-item.grouped')?.click()`); await wait(1500); await shot('9-grouped');
  app.quit();
}

app.whenReady().then(() => {
  createWindow();
  if (process.env.STUDIO_SNAPSHOT) win.webContents.once('did-finish-load', () => snapshotMode(process.env.STUDIO_SNAPSHOT));
});
app.on('window-all-closed', () => app.quit());
