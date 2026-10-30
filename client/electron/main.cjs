// NSL Borrowing System Electron main process.
//
// Packaged flow: start a private mongod on 127.0.0.1, start the Express API on
// another private loopback port, then give the renderer a narrow IPC bridge. The
// renderer never sees MongoDB, a cloud token, or a network address.
const {
  app, BrowserWindow, dialog, ipcMain, protocol, session,
} = require('electron');
const fs = require('fs');
const path = require('path');
const { startLocalMongod, stopLeftoverMongod } = require('./localdb.cjs');
const { startBackend } = require('./backend.cjs');
const { snapshotBeforeUpgrade, writeMarker } = require('./updateGuard.cjs');
const {
  getCloudSettings, getCloudSummary, saveCloudSettings, clearCloudToken,
} = require('./settings.cjs');

const isDev = process.env.LABTRACK_DEV === '1';
const APP_NAME = 'NSL Borrowing System';
// Keep the internal scheme host stable: changing it would invalidate the CSP
// and every packaged asset URL.
const APP_SCHEME = 'app';
const APP_HOST = 'labtrack';
// A base64 inventory workbook is larger than a normal JSON request.
const MAX_BODY_BYTES = 12 * 1024 * 1024;

// The packaged app has always derived userData from the package name
// ("labtrack-client"), not from the product name. New installs get an NSL
// folder, but the rename must not strand an existing database and encrypted
// cloud token, so keep using the old folder when it is the one with app data.
if (app.isPackaged) app.setName(APP_NAME);
const legacyUserData = path.join(app.getPath('appData'), 'labtrack-client');
// Compute the rename-era path instead of calling getPath('userData'), which
// would create that directory before we can fall back to the legacy one.
const defaultUserData = path.join(app.getPath('appData'), APP_NAME);
const hasAppData = (dir) =>
  fs.existsSync(path.join(dir, 'mongodb')) || fs.existsSync(path.join(dir, 'cloud-settings.json'));
if (app.isPackaged && hasAppData(legacyUserData) && !hasAppData(defaultUserData)) {
  app.setPath('userData', legacyUserData);
}

let mainWindow = null;
let backend = null;
let localDb = null;
let apiBase = null;
let startupWarning = null;
let shuttingDown = false;
let cleanupComplete = false;

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
]);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  boot().catch((error) => {
    dialog.showErrorBox(`${APP_NAME} could not start`, startupErrorMessage(error));
    app.quit();
  });
}

function startupErrorMessage(error) {
  if (error && error.code === 'SCHEMA_TOO_NEW') {
    return (
      `${error.message}\n\n` +
      `This copy of ${APP_NAME} is older than the records on this PC. ` +
      `Install the newer version again. Do not delete the data folder.`
    );
  }

  if (error && error.code === 'MIGRATION_FAILED') {
    return (
      `The update could not prepare your data.\n\n` +
      `Nothing was deleted. ` +
      (error.backupDir ? `A safety copy from before the update is here:\n${error.backupDir}\n\n` : '') +
      `Try starting the app again. If this message returns, restore the safety copy before opening an older version.`
    );
  }

  if (error && error.code === 'BACKUP_FAILED') {
    return `${error.message}\n\nNo changes were made to your existing records.`;
  }

  return error && error.stack ? error.stack : String(error);
}

async function boot() {
  await app.whenReady();

  if (!isDev) {
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      const headers = { ...(details.responseHeaders || {}) };
      headers['Content-Security-Policy'] = [
        "default-src 'self' app:; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
          "img-src 'self' data: blob: app:; font-src 'self' data:; connect-src 'self' app:; " +
          "object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
      ];
      callback({ responseHeaders: headers });
    });
  }

  if (isDev) {
    apiBase = (process.env.LABTRACK_API_URL || 'http://localhost:5000').replace(/\/+$/, '');
  } else {
    await startProductionServices();
  }

  registerProtocol();
  registerIpc();
  createWindow();
}

async function startProductionServices() {
  const userData = app.getPath('userData');
  let backupDir = null;

  try {
    // First launch of a new version: copy the stopped database before mongod
    // opens it. Normal launches return null immediately.
    backupDir = await snapshotBeforeUpgrade({
      userData,
      appVersion: app.getVersion(),
      stopMongod: () => stopLeftoverMongod(userData),
    });

    localDb = await startLocalMongod({
      dataRoot: userData,
      resourcesPath: process.resourcesPath,
      appPath: app.getAppPath(),
      isPackaged: app.isPackaged,
    });

    if (typeof localDb.onExit === 'function') {
      localDb.onExit((code) => {
        if (shuttingDown) return;
        dialog.showErrorBox(
          'Local database stopped',
          `The ${APP_NAME} local database exited unexpectedly (code ${code}). Your data is still on disk. Restart ${APP_NAME} to recover.`,
        );
        void cleanup().finally(() => app.quit());
      });
    }

    let cloud = { url: '', token: '', enabled: false };
    try {
      cloud = getCloudSettings(userData);
    } catch (error) {
      startupWarning = error.message;
      cloud = { url: '', token: '', enabled: false };
    }

    backend = await startBackend({
      mongoUri: localDb.uri,
      sync: {
        enabled: cloud.enabled,
        url: cloud.url,
        token: cloud.token,
        intervalMs: 60_000,
        batchSize: 500,
      },
    });
    apiBase = backend.apiBase;

    // The server connected and finished any pending data migrations. Only now
    // may this version be recorded; a failed start leaves the old marker so the
    // next launch retries with the same pre-upgrade copy.
    try {
      writeMarker(userData, app.getVersion());
    } catch (error) {
      console.warn('Could not record the app version; the next launch will reuse the existing backup:', error.message);
    }
  } catch (error) {
    if (error && typeof error === 'object') error.backupDir = backupDir;
    throw error;
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 700,
    title: APP_NAME,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    autoHideMenuBar: true,
    backgroundColor: '#f8fafc',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowed = isDev ? url.startsWith('http://localhost:5173') : url.startsWith(`${APP_SCHEME}://${APP_HOST}/`);
    if (!allowed) event.preventDefault();
  });

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    mainWindow.loadURL(`${APP_SCHEME}://${APP_HOST}/`);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerProtocol() {
  if (isDev) return;
  const distDir = path.join(__dirname, '..', 'dist');

  protocol.handle(APP_SCHEME, async (request) => {
    const incoming = new URL(request.url);
    if (incoming.host !== APP_HOST) return new Response('Not found', { status: 404 });

    let relative = decodeURIComponent(incoming.pathname).replace(/^\/+/, '');
    if (!relative) relative = 'index.html';
    const filePath = path.resolve(distDir, relative);
    if (!filePath.startsWith(path.resolve(distDir) + path.sep) && filePath !== path.resolve(distDir, 'index.html')) {
      return new Response('Forbidden', { status: 403 });
    }

    try {
      const body = await fs.promises.readFile(filePath);
      return new Response(body, {
        status: 200,
        headers: { 'content-type': contentTypeFor(filePath) },
      });
    } catch {
      // BrowserRouter routes are resolved by the SPA, not by files on disk.
      const body = await fs.promises.readFile(path.join(distDir, 'index.html'));
      return new Response(body, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }
  });
}

function contentTypeFor(filePath) {
  switch (path.extname(filePath).toLowerCase()) {
    case '.html': return 'text/html; charset=utf-8';
    case '.js':
    case '.mjs': return 'text/javascript; charset=utf-8';
    case '.css': return 'text/css; charset=utf-8';
    case '.json': return 'application/json; charset=utf-8';
    case '.svg': return 'image/svg+xml';
    case '.png': return 'image/png';
    case '.jpg':
    case '.jpeg': return 'image/jpeg';
    case '.woff2': return 'font/woff2';
    case '.woff': return 'font/woff';
    case '.ico': return 'image/x-icon';
    default: return 'application/octet-stream';
  }
}

function registerIpc() {
  ipcMain.handle('labtrack:version', () => app.getVersion());
  ipcMain.handle('labtrack:print', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return false;
    return new Promise((resolve) => {
      win.webContents.print({ silent: false, printBackground: true }, (ok) => resolve(ok));
    });
  });
  ipcMain.handle('labtrack:save-download', async (_event, payload) => {
    const filename = sanitizeFilename(payload && payload.filename);
    const { canceled, filePath } = await dialog.showSaveDialog({ defaultPath: filename });
    if (canceled || !filePath) return { saved: false };
    const data = Buffer.from(String((payload && payload.base64) || ''), 'base64');
    if (data.length > 50 * 1024 * 1024) return { saved: false };
    fs.writeFileSync(filePath, data);
    return { saved: true, path: filePath };
  });

  ipcMain.handle('labtrack:app-info', (event) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted IPC sender');
    return {
      version: app.getVersion(),
      platform: process.platform,
      packaged: app.isPackaged,
      dev: isDev,
      cloud: safeCloudSummary(),
      warning: startupWarning,
      backend: Boolean(backend),
    };
  });

  ipcMain.handle('labtrack:api-request', async (event, request) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted IPC sender');
    return proxyApiRequest(request);
  });

  ipcMain.handle('labtrack:sync-configure', async (event, payload) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted IPC sender');
    if (!payload || typeof payload !== 'object') throw new Error('Invalid sync configuration');
    const url = typeof payload.url === 'string' ? payload.url.trim() : undefined;
    const token = typeof payload.token === 'string' ? payload.token.trim() : undefined;
    const enabled = typeof payload.enabled === 'boolean' ? payload.enabled : undefined;

    if (url) {
      let parsed;
      try {
        parsed = new URL(url);
      } catch {
        throw new Error('Cloud URL is not valid');
      }
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new Error('Cloud URL must use http or https');
      }
    }
    if (token && token.length > 4096) throw new Error('Device token is too long');

    const summary = saveCloudSettings(app.getPath('userData'), { url, token, enabled });
    if (backend) {
      const settings = getCloudSettings(app.getPath('userData'));
      backend.configure({
        url: settings.url,
        token: settings.token,
        enabled: settings.enabled,
        intervalMs: 60_000,
        batchSize: 500,
      });
    }
    return summary;
  });

  ipcMain.handle('labtrack:sync-clear-token', async (event) => {
    if (!isTrustedSender(event)) throw new Error('Untrusted IPC sender');
    const summary = clearCloudToken(app.getPath('userData'));
    if (backend) backend.configure({ url: summary.url, token: '', enabled: false });
    return summary;
  });
}

async function proxyApiRequest(request) {
  if (!request || typeof request !== 'object') throw new Error('Invalid API request');
  const method = String(request.method || 'GET').toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(method)) {
    throw new Error('Unsupported HTTP method');
  }
  const requestPath = String(request.path || '');
  if (!requestPath.startsWith('/api/') || requestPath.includes('..') || requestPath.includes('\\')) {
    throw new Error('Invalid API path');
  }

  const base = new URL(apiBase);
  const target = new URL(requestPath, `${base.origin}/`);
  if (target.origin !== base.origin || !target.pathname.startsWith('/api/')) {
    throw new Error('API path escaped the local service');
  }

  const headers = {};
  const allowed = new Set(['authorization', 'content-type', 'accept']);
  for (const [key, value] of Object.entries(request.headers || {})) {
    if (allowed.has(String(key).toLowerCase()) && typeof value === 'string') headers[key] = value;
  }
  if (backend && backend.desktopSecret) headers['x-labtrack-desktop-secret'] = backend.desktopSecret;

  let body;
  if (method !== 'GET' && method !== 'HEAD' && request.body !== undefined && request.body !== null) {
    body = typeof request.body === 'string' ? request.body : JSON.stringify(request.body);
    if (Buffer.byteLength(body) > MAX_BODY_BYTES) throw new Error('Request body is too large');
  }

  // Bulk inventory imports run one create service per row; give them room to
  // finish instead of aborting halfway through a 100-row file.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  let response;
  try {
    response = await fetch(target.toString(), {
      method,
      headers,
      body,
      redirect: 'manual',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }

  const contentType = response.headers.get('content-type') || '';
  const wantsBinary = request.responseType === 'blob' || request.responseType === 'arraybuffer';
  const buffer = Buffer.from(await response.arrayBuffer());

  let data;
  let dataType;
  if (wantsBinary) {
    data = buffer.toString('base64');
    dataType = 'base64';
  } else if (contentType.includes('application/json')) {
    const text = buffer.toString('utf8');
    data = text ? JSON.parse(text) : null;
    dataType = 'json';
  } else {
    data = buffer.toString('utf8');
    dataType = 'text';
  }

  return {
    status: response.status,
    statusText: response.statusText,
    headers: Object.fromEntries(response.headers.entries()),
    data,
    dataType,
    contentType,
  };
}

function isTrustedSender(event) {
  return Boolean(mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents);
}

function safeCloudSummary() {
  try {
    return getCloudSummary(app.getPath('userData'));
  } catch (error) {
    return { url: '', configured: false, enabled: false, error: error.message };
  }
}

function sanitizeFilename(value) {
  const fallback = 'nsl-borrowing-download';
  if (typeof value !== 'string' || !value.trim()) return fallback;
  return path.basename(value).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_');
}

async function cleanup() {
  if (cleanupComplete) return;
  shuttingDown = true;
  if (backend) {
    await backend.stop().catch(() => {});
    backend = null;
  }
  if (localDb) {
    await localDb.stop().catch(() => {});
    localDb = null;
  }
  cleanupComplete = true;
}

app.on('before-quit', (event) => {
  if (cleanupComplete) return;
  event.preventDefault();
  void cleanup().finally(() => app.quit());
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
