// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, test } from 'vitest';

interface UpdateGuard {
  snapshotBeforeUpgrade(options: {
    userData: string;
    appVersion: string;
    stopMongod: () => Promise<unknown>;
  }): Promise<string | null>;
  writeMarker(userData: string, appVersion: string): void;
  readMarker(userData: string): { appVersion?: string } | null;
}

const require = createRequire(import.meta.url);
const guard = require('../electron/updateGuard.cjs') as UpdateGuard;

const dirs: string[] = [];

function makeUserData(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nsl-update-'));
  dirs.push(dir);
  return dir;
}

function seedDatabase(dir: string): void {
  fs.mkdirSync(path.join(dir, 'mongodb'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'mongodb', 'WiredTiger'), 'data');
  fs.writeFileSync(path.join(dir, 'mongod-port.json'), JSON.stringify({ port: 27017 }));
  fs.writeFileSync(path.join(dir, 'cloud-settings.json'), JSON.stringify({ enabled: false }));
}

const noStop = async () => {};

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('pre-update snapshot', () => {
  test('does nothing on a fresh install', async () => {
    const dir = makeUserData();
    let stopped = 0;

    await expect(
      guard.snapshotBeforeUpgrade({
        userData: dir,
        appVersion: '1.1.0',
        stopMongod: async () => {
          stopped += 1;
        },
      }),
    ).resolves.toBeNull();

    expect(stopped).toBe(0);
    expect(fs.existsSync(path.join(dir, 'backups'))).toBe(false);
  });

  test('does nothing on a normal launch of the same version', async () => {
    const dir = makeUserData();
    seedDatabase(dir);
    guard.writeMarker(dir, '1.1.0');

    let stopped = 0;
    await expect(
      guard.snapshotBeforeUpgrade({
        userData: dir,
        appVersion: '1.1.0',
        stopMongod: async () => {
          stopped += 1;
        },
      }),
    ).resolves.toBeNull();

    expect(stopped).toBe(0);
    expect(fs.existsSync(path.join(dir, 'backups'))).toBe(false);
  });

  test('copies the database, port record and cloud settings before an update', async () => {
    const dir = makeUserData();
    seedDatabase(dir);
    guard.writeMarker(dir, '1.0.0');

    let stopped = 0;
    const backup = await guard.snapshotBeforeUpgrade({
      userData: dir,
      appVersion: '1.1.0',
      stopMongod: async () => {
        stopped += 1;
      },
    });

    expect(stopped).toBe(1);
    expect(backup).not.toBeNull();
    expect(fs.readFileSync(path.join(backup!, 'mongodb', 'WiredTiger'), 'utf8')).toBe('data');
    expect(fs.existsSync(path.join(backup!, 'mongod-port.json'))).toBe(true);
    expect(fs.existsSync(path.join(backup!, 'cloud-settings.json'))).toBe(true);
    expect(fs.existsSync(path.join(backup!, 'version.json'))).toBe(true);

    const snapshot = JSON.parse(fs.readFileSync(path.join(backup!, 'snapshot.json'), 'utf8'));
    expect(snapshot).toMatchObject({ from: '1.0.0', appVersion: '1.1.0' });
  });

  test('reuses the first copy when a failed update is retried', async () => {
    const dir = makeUserData();
    seedDatabase(dir);
    guard.writeMarker(dir, '1.0.0');

    let stopped = 0;
    const stopMongod = async () => {
      stopped += 1;
    };

    const first = await guard.snapshotBeforeUpgrade({ userData: dir, appVersion: '1.1.0', stopMongod });
    const second = await guard.snapshotBeforeUpgrade({ userData: dir, appVersion: '1.1.0', stopMongod });

    expect(second).toBe(first);
    expect(stopped).toBe(1);
    expect(
      fs.readdirSync(path.join(dir, 'backups')).filter((name) => name.startsWith('from-1.0.0-')),
    ).toHaveLength(1);
  });

  test('removes an interrupted partial copy before retrying', async () => {
    const dir = makeUserData();
    seedDatabase(dir);
    guard.writeMarker(dir, '1.0.0');

    const backups = path.join(dir, 'backups');
    fs.mkdirSync(path.join(backups, 'partial-1.0.0-broken'), { recursive: true });

    const backup = await guard.snapshotBeforeUpgrade({
      userData: dir,
      appVersion: '1.1.0',
      stopMongod: noStop,
    });

    expect(backup).not.toBeNull();
    expect(fs.existsSync(path.join(backups, 'partial-1.0.0-broken'))).toBe(false);
  });

  test('does not reuse a copy made for a different target version', async () => {
    const dir = makeUserData();
    seedDatabase(dir);
    guard.writeMarker(dir, '1.0.0');

    const first = await guard.snapshotBeforeUpgrade({
      userData: dir,
      appVersion: '1.1.0',
      stopMongod: noStop,
    });

    let stopped = 0;
    const second = await guard.snapshotBeforeUpgrade({
      userData: dir,
      appVersion: '1.2.0',
      stopMongod: async () => {
        stopped += 1;
      },
    });

    expect(second).not.toBe(first);
    expect(stopped).toBe(1);
    expect(fs.existsSync(path.join(second!, 'snapshot.json'))).toBe(true);
  });

  test('keeps the two most recent pre-update copies', async () => {
    const dir = makeUserData();
    seedDatabase(dir);
    guard.writeMarker(dir, '1.0.0');

    const backups = path.join(dir, 'backups');
    fs.mkdirSync(path.join(backups, 'from-0.8.0-old'), { recursive: true });
    fs.mkdirSync(path.join(backups, 'from-0.9.0-old'), { recursive: true });
    const old = new Date(Date.now() - 60_000);
    const newer = new Date(Date.now() - 30_000);
    fs.utimesSync(path.join(backups, 'from-0.8.0-old'), old, old);
    fs.utimesSync(path.join(backups, 'from-0.9.0-old'), newer, newer);

    await guard.snapshotBeforeUpgrade({
      userData: dir,
      appVersion: '1.1.0',
      stopMongod: noStop,
    });

    const names = fs.readdirSync(backups);
    expect(names).toHaveLength(2);
    expect(names.some((name) => name.startsWith('from-1.0.0-'))).toBe(true);
    expect(names).toContain('from-0.9.0-old');
    expect(names).not.toContain('from-0.8.0-old');
  });

  test('writes the version marker atomically and reads it back', () => {
    const dir = makeUserData();
    guard.writeMarker(dir, '1.2.3');

    expect(guard.readMarker(dir)?.appVersion).toBe('1.2.3');
    expect(fs.existsSync(path.join(dir, 'version.json.tmp'))).toBe(false);
  });
});
