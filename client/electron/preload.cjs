// Preload bridge — the ONLY Node access the renderer ever gets.
const { contextBridge, ipcRenderer } = require('electron');

const electronBridge = {
  print: () => ipcRenderer.invoke('labtrack:print'),
  getAppVersion: () => ipcRenderer.invoke('labtrack:version'),
  saveDownload: (filename, base64) => ipcRenderer.invoke('labtrack:save-download', { filename, base64 }),
  platform: () => process.platform,
};

const labtrackBridge = {
  api: {
    request: (request) => ipcRenderer.invoke('labtrack:api-request', request),
  },
  sync: {
    configure: (payload) => ipcRenderer.invoke('labtrack:sync-configure', payload),
    clearToken: () => ipcRenderer.invoke('labtrack:sync-clear-token'),
  },
  app: {
    info: () => ipcRenderer.invoke('labtrack:app-info'),
  },
};

contextBridge.exposeInMainWorld('electron', electronBridge);
contextBridge.exposeInMainWorld('labtrack', labtrackBridge);
