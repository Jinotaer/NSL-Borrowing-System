// Preload bridge — the ONLY Node access the renderer ever gets.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electron', {
  print: () => ipcRenderer.invoke('labtrack:print'),
  getAppVersion: () => ipcRenderer.invoke('labtrack:version'),
  saveDownload: (filename, base64) => ipcRenderer.invoke('labtrack:save-download', { filename, base64 }),
  platform: () => process.platform,
});
