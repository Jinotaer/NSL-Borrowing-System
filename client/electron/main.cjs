// LabTrack Electron main process (CommonJS — runs under Node, not bundled).
// Security: contextIsolation ON, nodeIntegration OFF, no remote module.
// Renderer gets ONLY the audited bridge in preload.cjs.
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

const isDev = process.env.LABTRACK_DEV === '1';

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 700,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  if (isDev) win.loadURL('http://localhost:5173');
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

ipcMain.handle('labtrack:print', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  return new Promise((resolve) => {
    win.webContents.print({ silent: false, printBackground: true }, (ok) => resolve(ok));
  });
});
ipcMain.handle('labtrack:version', () => app.getVersion());
ipcMain.handle('labtrack:save-download', async (_event, { filename, base64 }) => {
  const { canceled, filePath } = await dialog.showSaveDialog({ defaultPath: filename });
  if (canceled || !filePath) return { saved: false };
  fs.writeFileSync(filePath, Buffer.from(base64, 'base64'));
  return { saved: true, path: filePath };
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
