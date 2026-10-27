// Data-safety guard for packaged app updates.
//
// The installer replaces program files only. MongoDB data lives under
// app.getPath('userData'), so an update must never move or delete it. Before
// the first launch of a new app version, copy the stopped database aside; the
// main process records the version only after the server started successfully.
// A failed start therefore retries with the same pre-upgrade copy instead of
// rotating it away.
const fs = require('fs');
const path = require('path');

const MARKER = 'version.json';
const BACKUP_DIR = 'backups';
const KEEP_BACKUPS = 2;

function readMarker(userData) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(userData, MARKER), 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeMarker(userData, appVersion) {
  const target = path.join(userData, MARKER);
  const temp = `${target}.tmp`;
  fs.writeFileSync(
    temp,
    JSON.stringify({ appVersion, updatedAt: new Date().toISOString() }, null, 2),
  );
  // Atomic on both NTFS and POSIX: a crash leaves the old marker, never half a file.
  fs.renameSync(temp, target);
}

function hasDatabase(userData) {
  const dir = path.join(userData, 'mongodb');
  if (!fs.existsSync(dir)) return false;
  return fs.readdirSync(dir).some((name) => name !== 'mongod.lock' && !name.endsWith('.log'));
}

function safeStamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function safeName(value) {
  return String(value).replace(/[^0-9A-Za-z._-]/g, '_');
}

function backupError(message, cause) {
  const error = new Error(message);
  error.code = 'BACKUP_FAILED';
  if (cause) error.cause = cause;
  return error;
}

// Only a copy made for this exact upgrade may be reused on retry. Reusing a
// snapshot from an older update target would omit records added since then.
async function findCompleted(root, prefix, fromVersion, appVersion) {
  for (const entry of await fs.promises.readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith(prefix)) continue;
    try {
      const info = JSON.parse(
        await fs.promises.readFile(path.join(root, entry.name, 'snapshot.json'), 'utf8'),
      );
      if (info.from === fromVersion && info.appVersion === appVersion) {
        return path.join(root, entry.name);
      }
    } catch {
      // A folder without a readable manifest is not a completed copy.
    }
  }
  return null;
}

async function removePartialCopies(root) {
  for (const entry of await fs.promises.readdir(root, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name.startsWith('partial-')) {
      await fs.promises.rm(path.join(root, entry.name), { recursive: true, force: true });
    }
  }
}

async function prune(root, keep, current) {
  const entries = (await fs.promises.readdir(root, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('from-') && entry.name !== current);
  const stats = await Promise.all(
    entries.map(async (entry) => ({
      name: entry.name,
      mtime: (await fs.promises.stat(path.join(root, entry.name))).mtimeMs,
    })),
  );
  stats.sort((a, b) => b.mtime - a.mtime);
  for (const old of stats.slice(keep - 1)) {
    await fs.promises.rm(path.join(root, old.name), { recursive: true, force: true });
  }
}

async function snapshotBeforeUpgrade({ userData, appVersion, stopMongod }) {
  if (!hasDatabase(userData)) return null;

  const marker = readMarker(userData);
  if (marker && marker.appVersion === appVersion) return null;

  const fromVersion = (marker && marker.appVersion) || null;
  const from = safeName(fromVersion || 'unknown');
  const root = path.join(userData, BACKUP_DIR);
  await fs.promises.mkdir(root, { recursive: true });

  const prefix = `from-${from}-`;
  const completed = await findCompleted(root, prefix, fromVersion, appVersion);
  if (completed) return completed;

  // A previous attempt may have been interrupted; never reuse a partial copy.
  await removePartialCopies(root);

  // The installer force-kills processes under the install folder, including the
  // bundled mongod. Stop a surviving instance before touching its files.
  try {
    await stopMongod();
  } catch (cause) {
    throw backupError(
      'The previous local database could not be stopped. Close the app, wait a few seconds, and start it again.',
      cause,
    );
  }

  const stamp = safeStamp();
  const finalDir = path.join(root, `${prefix}${stamp}`);
  const partialDir = path.join(root, `partial-${from}-${stamp}`);

  try {
    await fs.promises.mkdir(partialDir, { recursive: true });
    await fs.promises.cp(
      path.join(userData, 'mongodb'),
      path.join(partialDir, 'mongodb'),
      { recursive: true },
    );

    for (const file of ['mongod-port.json', 'cloud-settings.json', 'version.json']) {
      const source = path.join(userData, file);
      if (fs.existsSync(source)) {
        await fs.promises.copyFile(source, path.join(partialDir, file));
      }
    }

    await fs.promises.writeFile(
      path.join(partialDir, 'snapshot.json'),
      JSON.stringify(
        {
          from: (marker && marker.appVersion) || null,
          appVersion,
          createdAt: new Date().toISOString(),
        },
        null,
        2,
      ),
    );

    // Only a complete copy gets the final name. A crash leaves partial-*, which
    // the next launch removes.
    await fs.promises.rename(partialDir, finalDir);
  } catch (cause) {
    await fs.promises.rm(partialDir, { recursive: true, force: true }).catch(() => {});
    throw backupError(
      'Could not create a safety copy of the local database. Free disk space and start the app again. Your existing data was not changed.',
      cause,
    );
  }

  try {
    await prune(root, KEEP_BACKUPS, path.basename(finalDir));
  } catch (error) {
    // A locked old backup must not block the app; the new copy is already safe.
    console.warn('Could not prune old data backups:', error.message);
  }

  return finalDir;
}

module.exports = { snapshotBeforeUpgrade, writeMarker, readMarker };
