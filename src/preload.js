const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('browserAPI', {
  selectTab: id => ipcRenderer.invoke('tab:select', id),
  navigate: url => ipcRenderer.invoke('browser:navigate', url),
  back: () => ipcRenderer.invoke('browser:back'),
  forward: () => ipcRenderer.invoke('browser:forward'),
  reload: () => ipcRenderer.invoke('browser:reload'),
  info: () => ipcRenderer.invoke('app:info'),
  copyClaudeCode: () => ipcRenderer.invoke('app:copy-claude-code'),
  openConfig: () => ipcRenderer.invoke('app:open-config'),
  openJobs: () => ipcRenderer.invoke('app:open-jobs'),
  onState: cb => ipcRenderer.on('browser:state', (_e, v) => cb(v)),
  onJobs: cb => ipcRenderer.on('jobs:update', (_e, v) => cb(v)),
  onError: cb => ipcRenderer.on('app:error', (_e, v) => cb(v))
});
