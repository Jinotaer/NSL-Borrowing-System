// Controlled preload bridge. Renderer must NEVER get window.require or raw
// Node APIs — only these audited methods (see electron/preload.cjs).
export interface ElectronBridge {
  print: () => Promise<void>;
  getAppVersion: () => Promise<string>;
  saveDownload: (filename: string, base64: string) => Promise<{ saved: boolean; path?: string }>;
  platform: () => string;
}

export interface LabTrackBridge {
  api: {
    request: (request: {
      method: string;
      path: string;
      headers: Record<string, string>;
      body?: unknown;
      responseType?: string;
    }) => Promise<{
      status: number;
      statusText: string;
      headers: Record<string, string>;
      data: unknown;
      dataType: 'json' | 'text' | 'base64';
      contentType: string;
    }>;
  };
  sync: {
    configure: (payload: { url?: string; token?: string; atlasUri?: string; enabled?: boolean }) => Promise<{
      url: string;
      configured: boolean;
      enabled: boolean;
      atlas: boolean;
    }>;
    clearToken: () => Promise<{ url: string; configured: boolean; enabled: boolean; atlas: boolean }>;
  };
  app: {
    info: () => Promise<{
      version: string;
      platform: string;
      packaged: boolean;
      dev: boolean;
      cloud: { url: string; configured: boolean; enabled: boolean; atlas: boolean; error?: string };
      warning: string | null;
      backend: boolean;
    }>;
  };
}

declare global {
  interface Window {
    electron?: ElectronBridge;
    labtrack?: LabTrackBridge;
  }
}

export const electron = (): ElectronBridge | undefined =>
  typeof window !== 'undefined' ? window.electron : undefined;

export const labtrackBridge = (): LabTrackBridge | undefined =>
  typeof window !== 'undefined' ? window.labtrack : undefined;

export const isElectron = () => !!electron();
