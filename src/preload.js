const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('studio', {
  loadTools: () => ipcRenderer.invoke('tools:load'),
  validateTools: (config) => ipcRenderer.invoke('tools:validate', config),
  saveTools: (config) => ipcRenderer.invoke('tools:save', config),
  setKey: (name, value) => ipcRenderer.invoke('keys:set', name, value),
  listServerTools: () => ipcRenderer.invoke('mcp:list'),
  callTool: (name, args) => ipcRenderer.invoke('mcp:call', name, args),
  recentCalls: () => ipcRenderer.invoke('calls:recent'),
  showInFolder: (p) => ipcRenderer.invoke('open:path', p),
  listSessions: () => ipcRenderer.invoke('sessions:list'),
  openSession: (file) => ipcRenderer.invoke('session:open', file),
  closeSession: () => ipcRenderer.invoke('session:close'),
  listAgents: (projectDirs) => ipcRenderer.invoke('agents:list', projectDirs),
  saveAgent: (a, opts) => ipcRenderer.invoke('agents:save', a, opts),
  previewAgent: (a) => ipcRenderer.invoke('agents:preview', a),
  pickFolder: () => ipcRenderer.invoke('agents:pickFolder'),
  about: () => ipcRenderer.invoke('app:about'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  openUrl: (url) => ipcRenderer.invoke('open:url', url),
  onSessionUpdate: (cb) => ipcRenderer.on('session:update', (_e, snap) => cb(snap)),
});
