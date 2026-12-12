const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const cfg = require('./config');
const mcp = require('./mcp-client');
const { SessionLog, listSessions } = require('./transcript');

let win;
let server = cfg.findServer();
let watched = null; // { log: SessionLog, timer }

function createWindow() {
  win = new BrowserWindow({
    width: 1500, height: 940, minWidth: 1000, minHeight: 640,
    title: 'AI Team Studio', backgroundColor: '#0f1115', autoHideMenuBar: true,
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
ipcMain.handle('session:close', () => { if (watched) clearInterval(watched.timer); watched = null; });

// Self-test: STUDIO_SNAPSHOT=<dir> opens a session, captures each view to PNG, then quits.
async function snapshotMode(dir) {
  const fs = require('fs');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (name) => fs.writeFileSync(path.join(dir, `${name}.png`), (await win.webContents.capturePage()).toPNG());
  const js = (code) => win.webContents.executeJavaScript(code);
  await wait(2500);
  const pick = process.env.STUDIO_SNAPSHOT_SESSION ?? '';
  await js(`(async () => { const s = S.sessions.find(x => x.file.includes(${JSON.stringify(pick)}) && (${JSON.stringify(pick)} || x.hasSubagents)) ?? S.sessions[0]; await openSession(s.file); })()`);
  await wait(1500); await shot('1-activity');
  await js(`(() => { const sub = S.session.agents.find(a => a.id !== 'main'); if (sub) { S.selAgent = sub.id; renderSession(false); } })()`);
  await wait(500); await shot('2-subagent');
  await js(`document.querySelector('[data-view=tools]').click()`); await wait(500); await shot('3-tools');
  await js(`document.querySelector('[data-view=keys]').click()`); await wait(500); await shot('4-keys');
  await js(`document.querySelector('[data-view=calls]').click()`); await wait(1000); await shot('5-calls');
  app.quit();
}

app.whenReady().then(() => {
  createWindow();
  if (process.env.STUDIO_SNAPSHOT) win.webContents.once('did-finish-load', () => snapshotMode(process.env.STUDIO_SNAPSHOT));
});
app.on('window-all-closed', () => app.quit());
