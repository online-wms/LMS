const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('staffingDesktop', {
  deviceOffset: process.argv.find(arg=>arg.startsWith('--lms-offset='))?.split('=')[1],
  checkForUpdates: () => ipcRenderer.invoke('lms:check'),
  update: () => ipcRenderer.invoke('lms:update'),
  load: () => ipcRenderer.invoke('staffing:load'),
  save: raw => ipcRenderer.invoke('staffing:save', raw),
  clear: () => ipcRenderer.invoke('staffing:clear')
});
