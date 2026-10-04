// Controlled preload bridge. Renderer must NEVER get window.require or raw
// Node APIs — only these audited methods (see electron/preload.cjs).
export interface ElectronBridge {
  print: () => Promise<void>;
  getAppVersion: () => Promise<string>;
  saveDownload: (filename: string, base64: string) => Promise<{ saved: boolean; path?: string }>;
  platform: () => string;
}

declare global {
  interface Window { electron?: ElectronBridge }
}

export const electron = (): ElectronBridge | undefined =>
  typeof window !== 'undefined' ? window.electron : undefined;

export const isElectron = () => !!electron();
