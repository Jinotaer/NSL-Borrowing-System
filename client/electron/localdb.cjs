// Local MongoDB lifecycle for the packaged Electron app.
//
// The database is a child process bound to 127.0.0.1 on a private port. Its
// data lives under app.getPath('userData')/mongodb, never in the install
// directory, and it is only reachable from this machine. The replica-set host
// includes the port, so the chosen port is persisted and reused for the life of
// that data directory.
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { MongoClient } = require('mongodb');

const READY_TIMEOUT_MS = 45_000;
const PRIMARY_TIMEOUT_MS = 45_000;

// MongoDB otherwise reserves half of RAM for its cache. The operational data is
// small, and the lab PCs are older, so leave memory for Windows and Electron.
function wiredTigerCacheSizeGB() {
  const totalGb = os.totalmem() / 1024 ** 3;
  if (totalGb < 6) return '0.25'; // MongoDB's minimum
  if (totalGb < 12) return '0.5';
  return '1';
}

function resolveMongodPath({ resourcesPath, appPath, isPackaged }) {
  if (process.env.LABTRACK_MONGOD_PATH) return process.env.LABTRACK_MONGOD_PATH;
  const exe = process.platform === 'win32' ? 'mongod.exe' : 'mongod';
  const platform = `${process.platform}-${process.arch}`;
  const candidates = [
    path.join(resourcesPath || appPath, 'mongod', platform, exe),
    path.join(appPath, 'resources', 'mongod', platform, exe),
    path.join(appPath, 'resources', 'mongod', exe),
  ];
  if (!isPackaged) candidates.push(path.join(appPath, 'resources', 'mongod', platform, exe));
  return candidates.find((candidate) => fs.existsSync(candidate)) || null;
}

async function startLocalMongod({ app, dataRoot, resourcesPath, appPath, isPackaged }) {
  const dataDir = path.join(dataRoot, 'mongodb');
  const portFile = path.join(dataRoot, 'mongod-port.json');
  fs.mkdirSync(dataDir, { recursive: true });

  const mongodPath = resolveMongodPath({ resourcesPath, appPath, isPackaged });
  if (!mongodPath) {
    throw new Error(
      'Bundled mongod was not found. Put mongod.exe in resources/mongod/<platform>-<arch>/ ' +
        '(run scripts/fetch-mongod.ps1) or set LABTRACK_MONGOD_PATH.',
    );
  }

  const stored = readJson(portFile);
  const hasData = fs.readdirSync(dataDir).some((name) => name !== 'mongod.lock' && !name.endsWith('.log'));
  let port = stored && Number.isInteger(stored.port) ? stored.port : null;

  if (hasData && !port) {
    throw new Error('The local database exists but its port record is missing. Restore or recreate mongod-port.json before starting.');
  }
  if (!port) {
    port = await findFreePort();
    fs.writeFileSync(portFile, JSON.stringify({ port, createdAt: new Date().toISOString() }));
  }

  // If a previous instance is still answering on the recorded port, reuse it.
  if (await canPing(port)) {
    await ensureReplicaSet(port);
    return {
      uri: `mongodb://127.0.0.1:${port}/labtrack?replicaSet=rs0`,
      port,
      dataDir,
      owned: false,
      stop: async () => {},
    };
  }

  if (!(await isPortFree(port))) {
    throw new Error(
      `The saved MongoDB port ${port} is occupied by another program. Close it, or move ${dataDir} aside to start a fresh local database.`,
    );
  }

  const lockFile = path.join(dataDir, 'mongod.lock');
  if (fs.existsSync(lockFile)) {
    try {
      fs.unlinkSync(lockFile);
    } catch {
      throw new Error(`MongoDB lock file is held by another process: ${lockFile}`);
    }
  }

  const logPath = path.join(dataRoot, 'mongod.log');
  const child = spawn(
    mongodPath,
    [
      '--dbpath',
      dataDir,
      '--port',
      String(port),
      '--bind_ip',
      '127.0.0.1',
      '--replSet',
      'rs0',
      '--wiredTigerCacheSizeGB',
      wiredTigerCacheSizeGB(),
      '--logpath',
      logPath,
      '--logappend',
    ],
    { windowsHide: true, stdio: 'ignore' },
  );

  let exited = false;
  let exitCode = null;
  child.once('exit', (code) => {
    exited = true;
    exitCode = code;
  });

  try {
    await waitForPort(port, READY_TIMEOUT_MS, () => exited);
    await waitForPing(port, READY_TIMEOUT_MS, () => exited);
    await ensureReplicaSet(port);
  } catch (error) {
    await terminate(child);
    throw new Error(`${error.message}\n\n${tailLog(logPath)}`);
  }

  return {
    uri: `mongodb://127.0.0.1:${port}/labtrack?replicaSet=rs0`,
    port,
    dataDir,
    owned: true,
    stop: async () => {
      if (exited) return;
      await shutdownMongo(port);
      const stopped = await waitForExit(child, 8_000);
      if (!stopped) await terminate(child);
    },
    onExit: (handler) => child.once('exit', (code) => handler(code)),
    logPath,
    exitInfo: () => ({ exited, exitCode }),
  };
}

async function ensureReplicaSet(port) {
  const client = new MongoClient(`mongodb://127.0.0.1:${port}/admin?directConnection=true`, {
    serverSelectionTimeoutMS: 3_000,
    connectTimeoutMS: 3_000,
    maxPoolSize: 2,
  });
  try {
    await client.connect();
    const admin = client.db('admin');
    const hello = await admin.command({ hello: 1 });
    if (!hello.setName) {
      try {
        await admin.command({
          replSetInitiate: {
            _id: 'rs0',
            members: [{ _id: 0, host: `127.0.0.1:${port}` }],
          },
        });
      } catch (error) {
        const message = String(error && error.message ? error.message : error);
        if (!/already initialized|already initialized/i.test(message) && error.code !== 23) throw error;
      }
    }
    await waitForPrimary(port, PRIMARY_TIMEOUT_MS);
  } finally {
    await client.close().catch(() => {});
  }
}

async function waitForPrimary(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const client = new MongoClient(`mongodb://127.0.0.1:${port}/admin?directConnection=true`, {
      serverSelectionTimeoutMS: 1_500,
      connectTimeoutMS: 1_500,
      maxPoolSize: 1,
    });
    try {
      await client.connect();
      const hello = await client.db('admin').command({ hello: 1 });
      if (hello.isWritablePrimary || hello.ismaster) return;
    } catch {
      // mongod is still coming up
    } finally {
      await client.close().catch(() => {});
    }
    await delay(500);
  }
  throw new Error('MongoDB started but did not become the replica-set primary');
}

async function canPing(port) {
  const client = new MongoClient(`mongodb://127.0.0.1:${port}/admin?directConnection=true`, {
    serverSelectionTimeoutMS: 800,
    connectTimeoutMS: 800,
    maxPoolSize: 1,
  });
  try {
    await client.connect();
    await client.db('admin').command({ ping: 1 });
    return true;
  } catch {
    return false;
  } finally {
    await client.close().catch(() => {});
  }
}

async function waitForPing(port, timeoutMs, isExited) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (isExited()) throw new Error('mongod exited before it became ready');
    if (await canPing(port)) return;
    await delay(400);
  }
  throw new Error('Timed out waiting for mongod to accept connections');
}

function waitForPort(port, timeoutMs, isExited) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      if (isExited()) return reject(new Error('mongod exited before opening its port'));
      const socket = net.createConnection({ host: '127.0.0.1', port });
      socket.once('connect', () => {
        socket.destroy();
        resolve();
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() >= deadline) reject(new Error('Timed out waiting for the mongod port'));
        else setTimeout(attempt, 300);
      });
    };
    attempt();
  });
}

async function shutdownMongo(port) {
  const client = new MongoClient(`mongodb://127.0.0.1:${port}/admin?directConnection=true`, {
    serverSelectionTimeoutMS: 2_000,
    connectTimeoutMS: 2_000,
    maxPoolSize: 1,
  });
  try {
    await client.connect();
    await client.db('admin').command({ shutdown: 1, force: true });
  } catch {
    // The server closes the socket as it shuts down; a closed connection here is expected.
  } finally {
    await client.close().catch(() => {});
  }
}

function terminate(child) {
  return new Promise((resolve) => {
    if (child.exitCode !== null) return resolve();
    child.once('exit', () => resolve());
    try {
      child.kill();
    } catch {
      resolve();
    }
    setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // already gone
      }
      resolve();
    }, 4_000);
  });
}

function waitForExit(child, timeoutMs) {
  if (child.exitCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), timeoutMs);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

async function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : null;
      server.close(() => (port ? resolve(port) : reject(new Error('Could not allocate a MongoDB port'))));
    });
  });
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });
}

// Used before an update backup. A forced installer close can leave the bundled
// mongod running; copying its files while it writes would produce a corrupt
// snapshot. Only the app's own recorded port is touched.
async function stopLeftoverMongod(dataRoot) {
  const stored = readJson(path.join(dataRoot, 'mongod-port.json'));
  if (!stored || !Number.isInteger(stored.port)) return false;
  if (!(await canPing(stored.port))) return false;

  await shutdownMongo(stored.port);

  const deadline = Date.now() + 8_000;
  while (!(await isPortFree(stored.port))) {
    if (Date.now() > deadline) {
      throw new Error(`The local MongoDB on port ${stored.port} did not stop in time.`);
    }
    await delay(250);
  }
  return true;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function tailLog(file, lines = 30) {
  try {
    return fs.readFileSync(file, 'utf8').split(/\r?\n/).slice(-lines).join('\n');
  } catch {
    return 'No mongod log was written.';
  }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = { startLocalMongod, resolveMongodPath, stopLeftoverMongod };
