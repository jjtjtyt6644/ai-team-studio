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
  onSessionUpdate: (cb) => ipcRenderer.on('session:update', (_e, snap) => cb(snap)),
});
