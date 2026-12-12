const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('setup', {
  info: () => ipcRenderer.invoke('inst:info'),
  start: (opts) => ipcRenderer.invoke('inst:start', opts),
  open: () => ipcRenderer.invoke('inst:open'),
  close: () => ipcRenderer.invoke('inst:close'),
  minimize: () => ipcRenderer.invoke('inst:minimize'),
  switchTo: (mode) => ipcRenderer.invoke('inst:switch', mode),
  onProgress: (cb) => ipcRenderer.on('inst:progress', (_e, p) => cb(p)),
});
