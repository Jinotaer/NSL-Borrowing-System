import {
  AxiosError,
  AxiosHeaders,
  type AxiosAdapter,
  type AxiosInstance,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';

export interface DesktopApiResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  data: unknown;
  dataType: 'json' | 'text' | 'base64';
  contentType: string;
}

export interface DesktopApiRequest {
  method: string;
  path: string;
  headers: Record<string, string>;
  body?: unknown;
  responseType?: string;
}

interface DesktopBridge {
  api: { request(request: DesktopApiRequest): Promise<DesktopApiResponse> };
}

// The renderer keeps using the same Axios instance and the same interceptors.
// Only the transport changes: in Electron every request goes through the
// validated preload bridge to the loopback Express listener. In a browser the
// default XHR adapter and Vite proxy are still used.
export const ipcAdapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
  const bridge = desktopBridge();
  if (!bridge) throw new AxiosError('Desktop bridge unavailable', 'ERR_NETWORK', config);

  const path = buildPath(config);
  const headers = normalizeHeaders(config.headers);
  const responseType = config.responseType === 'blob' || config.responseType === 'arraybuffer'
    ? config.responseType
    : undefined;

  let response: DesktopApiResponse;
  try {
    response = await bridge.api.request({
      method: (config.method || 'GET').toUpperCase(),
      path,
      headers,
      body: config.data,
      responseType,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The local LabTrack service is unreachable';
    throw new AxiosError(message, 'ERR_NETWORK', config);
  }

  const data = decodeData(response, config.responseType);
  const axiosResponse: AxiosResponse = {
    data,
    status: response.status,
    statusText: response.statusText,
    headers: AxiosHeaders.from(response.headers),
    config,
    request: {},
  };

  const valid = config.validateStatus
    ? config.validateStatus(response.status)
    : response.status >= 200 && response.status < 300;
  if (!valid) {
    throw new AxiosError(
      `Request failed with status code ${response.status}`,
      response.status >= 500 ? 'ERR_BAD_RESPONSE' : 'ERR_BAD_REQUEST',
      config,
      {},
      axiosResponse,
    );
  }
  return axiosResponse;
};

export function installDesktopAdapter(client: AxiosInstance): boolean {
  if (typeof window === 'undefined' || !desktopBridge()) return false;
  client.defaults.adapter = ipcAdapter;
  return true;
}

function desktopBridge(): DesktopBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.labtrack?.api ? (window.labtrack as unknown as DesktopBridge) : undefined;
}

function buildPath(config: InternalAxiosRequestConfig): string {
  const base = (config.baseURL || '').replace(/\/+$/, '');
  let url = config.url || '';
  if (!url.startsWith('/')) url = `/${url}`;
  let path = `${base}${url}`;
  if (!path.startsWith('/api/')) path = `/api${path.startsWith('/') ? '' : '/'}${path}`;

  if (config.params) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(config.params as Record<string, unknown>)) {
      if (value === undefined || value === null) continue;
      if (Array.isArray(value)) {
        for (const item of value) params.append(key, String(item));
      } else {
        params.set(key, String(value));
      }
    }
    const query = params.toString();
    if (query) path += `${path.includes('?') ? '&' : '?'}${query}`;
  }
  return path;
}

function normalizeHeaders(headers: InternalAxiosRequestConfig['headers']): Record<string, string> {
  const out: Record<string, string> = {};
  const plain = headers && typeof headers.toJSON === 'function' ? headers.toJSON() : { ...(headers || {}) };
  for (const [key, value] of Object.entries(plain as Record<string, unknown>)) {
    if (typeof value === 'string') out[key] = value;
    else if (Array.isArray(value)) out[key] = value.join(', ');
    else if (value !== undefined && value !== null) out[key] = String(value);
  }
  return out;
}

function decodeData(response: DesktopApiResponse, responseType: string | undefined): unknown {
  if (response.dataType !== 'base64') return response.data;
  const binary = base64ToBytes(String(response.data || ''));
  const buffer = binary.buffer.slice(
    binary.byteOffset,
    binary.byteOffset + binary.byteLength,
  ) as ArrayBuffer;
  if (responseType === 'arraybuffer') return buffer;
  const type = response.contentType || 'application/octet-stream';
  return new Blob([buffer], { type });
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
