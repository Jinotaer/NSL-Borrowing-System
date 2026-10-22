const crypto = require('crypto');
const path = require('path');

// The Express/mongoose code is loaded in the Electron main process. Packaging
// includes the server package as a dependency so electron-builder rebuilds its
// native module (argon2) for Electron's Node ABI.
function loadServerRuntime() {
  const candidates = [
    'labtrack-server/dist/runtime',
    path.join(process.resourcesPath || '', 'server', 'runtime.js'),
    path.join(__dirname, '..', '..', 'server', 'dist', 'runtime.js'),
  ];
  const errors = [];
  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch (error) {
      errors.push(`${candidate}: ${error.message}`);
    }
  }
  throw new Error(`Cannot load the NSL Borrowing System backend.\n${errors.join('\n')}`);
}

async function startBackend({ mongoUri, sync }) {
  const runtime = loadServerRuntime();
  if (typeof runtime.startServer !== 'function') {
    throw new Error('The NSL Borrowing System backend runtime does not export startServer()');
  }
  const desktopSecret = crypto.randomBytes(32).toString('hex');
  const running = await runtime.startServer({
    host: '127.0.0.1',
    port: 0,
    mongoUri,
    sync,
    desktopSecret,
  });
  return {
    running,
    apiBase: `http://127.0.0.1:${running.port}/api`,
    desktopSecret,
    stop: running.stop,
    configure: running.configure,
  };
}

module.exports = { startBackend, loadServerRuntime };
