const { app, BrowserWindow, ipcMain, shell, nativeTheme } = require('electron');
const path = require('path');
if (process.env.STUDIO_THEME) nativeTheme.themeSource = process.env.STUDIO_THEME; // 'light' | 'dark' for self-tests
const cfg = require('./config');
const mcp = require('./mcp-client');
const { SessionLog, listSessions } = require('./transcript');
const agents = require('./agents');
const updater = require('./updater');
const setup = require('./setup');
const installer = require('./installer');
const agent = require('./agent');
if (!app.isPackaged && process.env.STUDIO_USERDATA) app.setPath('userData', process.env.STUDIO_USERDATA);
const { spawn } = require('child_process');
const MODE = installer.mode();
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

// ---- First-run setup ---------------------------------------------------------
const bundleDir = () => (app.isPackaged ? path.join(process.resourcesPath, 'server') : path.join(__dirname, '..', 'server'));
ipcMain.handle('setup:status', () => setup.status());
ipcMain.handle('setup:installServer', async (_e, opts) => {
  const res = await setup.installServer(bundleDir(), (p) => { if (!win?.isDestroyed()) win.webContents.send('setup:progress', p); }, opts);
  server = cfg.findServer();
  return res;
});

// ---- Chat agent ----------------------------------------------------------------
const docPath = (name) => path.join(__dirname, '..', 'docs', name);
ipcMain.handle('agent:docs', () => ({ terms: fs.readFileSync(docPath('TERMS.md'), 'utf8'), privacy: fs.readFileSync(docPath('PRIVACY.md'), 'utf8'), version: agent.CONSENT_VERSION }));
ipcMain.handle('agent:consent', () => agent.consent());
ipcMain.handle('agent:setConsent', (_e, yes) => agent.setConsent(!!yes));
ipcMain.handle('agent:providers', () => agent.providers().list);
ipcMain.handle('agent:models', async (_e, id) => { try { return { ok: true, models: await agent.models(id) }; } catch (err) { return { ok: false, error: err.message }; } });
ipcMain.handle('agent:subagents', (_e, dirs) => agents.list(Array.isArray(dirs) ? dirs : []).map(({ name, description, scope, project, model }) => ({ name, description, scope, project, model })));
ipcMain.handle('agent:chats', () => agent.listChats());
ipcMain.handle('agent:chat', (_e, id) => agent.loadChat(id));
ipcMain.handle('agent:new', (_e, opts) => agent.newChat(opts ?? {}));
ipcMain.handle('agent:update', (_e, id, patch) => agent.updateChat(id, patch ?? {}));
ipcMain.handle('agent:delete', (_e, id) => agent.deleteChat(id));
ipcMain.handle('agent:deleteAll', () => agent.deleteAllChats());
ipcMain.handle('agent:preview', (_e, files, size) => agent.preview(Array.isArray(files) ? files : [], size));
ipcMain.handle('agent:stop', (_e, id) => agent.stop(id));
ipcMain.handle('agent:send', async (e, id, text) => {
  const sender = e.sender;
  try {
    await agent.send(id, String(text ?? '').slice(0, 20_000), (ev) => { if (!sender.isDestroyed()) sender.send('agent:event', { chatId: id, ...ev }); });
    return { ok: true };
  } catch (err) { return { ok: false, error: err.message }; }
});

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
  if (app.isPackaged) {
    const dl = await updater.downloadInstaller(app.getVersion(), (p) => { if (!win?.isDestroyed()) win.webContents.send('update:progress', p); });
    if (dl.openPage && dl.url) shell.openExternal(dl.url);
    if (!dl.ok) return dl;
    spawn(dl.file, ['--update'], { detached: true, stdio: 'ignore' }).unref();
    setTimeout(() => app.quit(), 400);
    return { ok: true, message: `Installing ${dl.latest}…` };
  }
  const res = await updater.install(app.getAppPath(), app.getVersion());
  if (res.openPage && res.url) shell.openExternal(res.url);
  if (res.ok && res.needsRestart) setTimeout(() => { app.relaunch(); app.exit(0); }, 1500);
  return res;
});
ipcMain.handle('open:url', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });

ipcMain.handle('session:close', () => { if (watched) clearInterval(watched.timer); watched = null; });

// Self-test: STUDIO_SNAPSHOT=<dir> opens a session, captures each view to PNG, then quits.
async function agentSnapshots(dir) {
  const fs = require('fs');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (name) => fs.writeFileSync(path.join(dir, `${name}.png`), (await win.webContents.capturePage()).toPNG());
  const js = (code) => win.webContents.executeJavaScript(code);
  win.webContents.on('console-message', (_e, level, message, line, source) => { if (level >= 2) console.log(`[renderer] ${message} (${source}:${line})`); });
  await wait(2500);
  await js(`goView('agent')`); await wait(1200); await shot('a1-gate');
  await js(`showAgentDoc('privacy')`); await wait(900); await shot('a2-privacy');
  await js(`document.querySelector('.modal-back').remove(); document.querySelectorAll('.gate-boxes input').forEach(i => i.click())`); await wait(300); await shot('a3-gate-ticked');
  await js(`document.querySelector('.gate-actions .primary').click()`); await wait(1500); await shot('a4-welcome');
  const pick = process.env.STUDIO_SNAPSHOT_SESSION ?? '';
  await js(`(() => { const s = S.sessions.find(x => x.file.includes(${JSON.stringify(pick)})) ?? S.sessions[0]; askAgentAbout(s.file); })()`); await wait(1500); await shot('a5-attached');
  await js(`document.querySelector('.head-right .pill-btn').click()`); await wait(2500); await shot('a6-models');
  await js(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  if (process.env.STUDIO_SNAPSHOT_SEND) {
    await js(`agentSend(${JSON.stringify(process.env.STUDIO_SNAPSHOT_SEND)})`);
    await wait(2500); await shot('a7-streaming');
    for (let i = 0; i < 90 && await js('!!A.stream'); i++) await wait(1000);
    await wait(800); await shot('a8-answer');
    await js(`document.getElementById('thread').scrollTop = 0`); await wait(400); await shot('a8b-answer-top');
  }
  await js(`goView('about')`); await wait(2000); await js(`document.querySelector('.agent-data')?.scrollIntoView({ block: 'center' })`); await wait(600); await shot('a9-about');
  app.quit();
}

async function snapshotMode(dir) {
  const fs = require('fs');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (name) => fs.writeFileSync(path.join(dir, `${name}.png`), (await win.webContents.capturePage()).toPNG());
  const js = (code) => win.webContents.executeJavaScript(code);
  win.webContents.on('console-message', (_e, level, message, line, source) => { if (level >= 2) console.log(`[renderer] ${message} (${source}:${line})`); });
  await wait(2500);
  const pick = process.env.STUDIO_SNAPSHOT_SESSION ?? '';
  await js(`(async () => { const s = S.sessions.find(x => x.file.includes(${JSON.stringify(pick)}) && (${JSON.stringify(pick)} || x.hasSubagents)) ?? S.sessions[0]; await openSession(s.file); })()`);
  await wait(1500); console.log('render ms:', await js(`(() => { const t = performance.now(); renderSession(true); return Math.round(performance.now() - t); })()`)); await shot('1-activity');
  await js(`(() => { const sub = S.session.agents.find(a => a.id !== 'main'); if (sub) { S.selAgent = sub.id; renderSession(false); } })()`);
  await wait(700); await shot('2-subagent');
  await js(`(() => { selectAgent('main'); setTimeout(() => { const c = [...document.querySelectorAll('.card-h')].slice(-3)[0]; c && c.click(); setTimeout(() => document.querySelector('.card.open')?.scrollIntoView({ block: 'center' }), 150); }, 100); })()`);
  await wait(900); await shot('2b-card');
  await js(`document.querySelector('[data-view=tools]').click()`); await wait(500); await shot('3-tools');
  await js(`document.querySelector('[data-view=keys]').click()`); await wait(500); await shot('4-keys');
  await js(`document.querySelector('[data-view=calls]').click()`); await wait(1000); await shot('5-calls');
  await js(`document.querySelector('[data-view=guide]').click()`); await wait(2600); await shot('6-guide-1'); await wait(1800); await shot('6b-guide-1');
  await js(`goStep(3)`); await wait(900); await shot('7-guide-create');
  await js(`document.querySelector('[data-view=about]').click()`); await wait(2500); await shot('8-about');
  await js(`document.querySelector('#tab-activity').click(); document.querySelector('.session-item.grouped')?.click()`); await wait(1500); await shot('9-grouped');
  await js(`goView('start')`); await wait(2500); await shot('10-start');
  await js(`ST.status.server.ok = false; ST.status.keys.ok = false; renderStart()`); await wait(900); await shot('10b-start-todo');
  app.quit();
}

// ---- Installer, updater and uninstaller windows --------------------------------
let instWin;
const preview = process.env.STUDIO_INSTALLER ? { screen: process.env.STUDIO_INSTALLER_SCREEN || null } : null;
function createInstaller() {
  instWin = new BrowserWindow({
    width: 840, height: 580, resizable: false, maximizable: false, frame: false, show: false,
    title: 'AI Team Studio Setup', backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b0b0b' : '#ffffff',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload-installer.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win = instWin;
  instWin.loadFile(path.join(__dirname, 'renderer', 'installer.html'));
  instWin.once('ready-to-show', () => instWin.show());
  instWin.webContents.on('will-navigate', (e) => e.preventDefault());
}
// Installer actions only answer the installer window, and only when this launch is an installer.
const fromInstaller = (e) => MODE !== 'app' && instWin && e.sender === instWin.webContents;
const sendInst = (p) => { if (instWin && !instWin.isDestroyed()) instWin.webContents.send('inst:progress', p); };
async function fakeRun(kind) { // self-test preview: same events, nothing touched
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const ids = kind === 'uninstall' ? ['close', 'shortcuts', 'register', 'data', 'files'] : ['close', 'copy', 'shortcuts', 'register'];
  for (const id of ids) {
    sendInst({ id, state: 'run' });
    if (id === 'copy') for (let i = 1; i <= 20; i++) { await wait(60); sendInst({ id, state: 'run', pct: i / 20, detail: 'resources\\app.asar' }); }
    await wait(350);
    sendInst({ id, state: 'ok', detail: id === 'copy' ? '231 MB' : '', pct: id === 'copy' ? 1 : undefined });
  }
  return { ok: true };
}
ipcMain.handle('inst:info', async () => ({ mode: MODE, version: app.getVersion(), dir: installer.installDir(), installed: await installer.installed(), preview }));
ipcMain.handle('inst:start', (e, opts) => {
  if (!fromInstaller(e)) return { ok: false, error: 'Not allowed' };
  const o = { desktop: !!opts?.desktop, startMenu: opts?.startMenu !== false, removeData: !!opts?.removeData, removeServer: !!opts?.removeServer };
  if (preview) return fakeRun(MODE);
  return MODE === 'uninstall' ? installer.uninstall(o, sendInst) : installer.install(o, sendInst);
});
ipcMain.handle('inst:open', (e) => {
  if (!fromInstaller(e)) return; if (!preview) installer.launchInstalled(); app.quit(); });
ipcMain.handle('inst:close', () => app.quit());
ipcMain.handle('inst:minimize', () => instWin?.minimize());
ipcMain.handle('inst:switch', async (e, to) => {
  if (!fromInstaller(e)) return;
  if (to !== 'uninstall' || preview) return;
  const exe = path.join(installer.installDir(), installer.PRODUCT + '.exe');
  spawn(exe, ['--uninstall'], { detached: true, stdio: 'ignore' }).unref();
  app.quit();
});
app.on('will-quit', () => installer.finishRemoval());

// Self-test of the installer screens: STUDIO_INSTALLER=install|update|uninstall, STUDIO_SNAPSHOT=<dir>.
async function installerSnapshots(dir) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (name) => fs.writeFileSync(path.join(dir, `inst-${MODE}-${name}.png`), (await instWin.webContents.capturePage()).toPNG());
  const js = (c) => instWin.webContents.executeJavaScript(c);
  await wait(1400); await shot('1-welcome');
  if (MODE !== 'update') js('__inst.I.opts.launch = false; __inst.go()');
  await wait(MODE === 'uninstall' ? 900 : 1100); await shot('2-progress');
  for (let i = 0; i < 120 && !['done', 'error'].includes(await js('document.body.dataset.screen')); i++) await wait(500);
  await wait(1800); await shot('3-done');
  console.log('result:', await js('document.body.dataset.screen'), await js('__inst.I.error || ""'));
  installer.finishRemoval(); // same cleanup the Close button triggers
  app.exit(0);
}

app.whenReady().then(() => {
  agent.init(app.getPath('userData'));
  if (MODE !== 'app') {
    createInstaller();
    if (process.env.STUDIO_SNAPSHOT) instWin.webContents.once('did-finish-load', () => installerSnapshots(process.env.STUDIO_SNAPSHOT));
    return;
  }
  createWindow();
  if (process.env.STUDIO_SNAPSHOT) win.webContents.once('did-finish-load', () => (process.env.STUDIO_SNAPSHOT_AGENT ? agentSnapshots : snapshotMode)(process.env.STUDIO_SNAPSHOT));
});
app.on('window-all-closed', () => app.quit());
