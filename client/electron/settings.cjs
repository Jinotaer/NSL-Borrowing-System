// Cloud credentials at rest. The URL is ordinary configuration; the device JWT
// is encrypted with Electron safeStorage (DPAPI on Windows, Keychain on macOS,
// libsecret on Linux) and never crosses the preload bridge back to the renderer.
const { safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');

function settingsPath(userData) {
  return path.join(userData, 'cloud-settings.json');
}

function readRaw(userData) {
  try {
    return JSON.parse(fs.readFileSync(settingsPath(userData), 'utf8'));
  } catch {
    return {};
  }
}

function writeRaw(userData, value) {
  const file = settingsPath(userData);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2), { mode: 0o600 });
}

function getCloudSettings(userData) {
  const raw = readRaw(userData);
  let token = '';
  if (typeof raw.encryptedToken === 'string' && raw.encryptedToken) {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Operating-system credential encryption is unavailable; the saved cloud token cannot be read.');
    }
    try {
      token = safeStorage.decryptString(Buffer.from(raw.encryptedToken, 'base64'));
    } catch {
      throw new Error('The saved cloud token could not be decrypted. Re-enter the device token.');
    }
  }
  return {
    url: typeof raw.url === 'string' ? raw.url : '',
    token,
    enabled: raw.enabled !== false,
  };
}

function getCloudSummary(userData) {
  const raw = readRaw(userData);
  return {
    url: typeof raw.url === 'string' ? raw.url : '',
    configured: Boolean(raw.encryptedToken),
    enabled: raw.enabled !== false,
  };
}

function saveCloudSettings(userData, { url, token, enabled }) {
  const raw = readRaw(userData);
  if (url !== undefined) raw.url = String(url || '').trim().replace(/\/+$/, '');
  if (enabled !== undefined) raw.enabled = Boolean(enabled);
  if (token !== undefined && String(token).trim()) {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Operating-system credential encryption is unavailable; the token was not saved.');
    }
    raw.encryptedToken = safeStorage.encryptString(String(token).trim()).toString('base64');
    raw.tokenSavedAt = new Date().toISOString();
  }
  writeRaw(userData, raw);
  return getCloudSummary(userData);
}

function clearCloudToken(userData) {
  const raw = readRaw(userData);
  delete raw.encryptedToken;
  delete raw.tokenSavedAt;
  writeRaw(userData, raw);
  return getCloudSummary(userData);
}

module.exports = { getCloudSettings, getCloudSummary, saveCloudSettings, clearCloudToken };
