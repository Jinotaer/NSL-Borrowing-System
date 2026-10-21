import axios, { AxiosError, type AxiosResponse } from 'axios';
import type { ApiErr, ApiOk, ApiPage } from '../../types';
import { installDesktopAdapter } from '../electron/ipcAdapter';

// Single API surface. Renderer never touches MongoDB — only this client talks
// to Express (same-origin /api in Electron, proxied :5000 in dev).
export const TOKEN_STORAGE_KEY = 'labtrack:token';
// Fired when the server rejects the stored token, so the app can drop the
// session instead of leaving every screen to 401 in a retry loop.
export const UNAUTHORIZED_EVENT = 'labtrack:unauthorized';

export const apiClient = axios.create({
  baseURL: '/api',
  timeout: 20000,
  headers: { 'Content-Type': 'application/json' },
});

// In the packaged Electron app the renderer has no network origin capable of
// reaching Express. The adapter keeps every API call, interceptor and error
// shape identical while routing through the validated IPC bridge.
installDesktopAdapter(apiClient);

apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_STORAGE_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

apiClient.interceptors.response.use(
  (res) => res,
  (error: AxiosError<ApiErr>) => {
    const status = error.response?.status;
    const code = error.response?.data?.error?.code;
    const isAuthAttempt = (error.config?.url ?? '').includes('/auth/login')
      || (error.config?.url ?? '').includes('/auth/register');
    // A rejected token is terminal: expired, signed with a different secret
    // (e.g. after a server restart with a rotated JWT_SECRET), or the account
    // was disabled/deleted. Bad credentials at the public auth screens are NOT
    // a session failure — they must stay on the form.
    const sessionRejected =
      !isAuthAttempt && (status === 401 || code === 'AUTH_ACCOUNT_DISABLED');
    if (sessionRejected) {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }
    return Promise.reject(error);
  },
);

export interface FieldIssue { field: string; message: string }
export interface NormalizedError { code: string; message: string; status: number; details?: FieldIssue[] }

// Unwrap the {success,data} envelope (passes through bare payloads).
export async function unwrap<T>(promise: Promise<AxiosResponse>): Promise<T> {
  const res = await promise;
  const body = res.data as ApiOk<T> | T;
  if (body && typeof body === 'object' && 'success' in (body as Record<string, unknown>)) {
    return (body as ApiOk<T>).data;
  }
  return body as T;
}

// Same, but keeps the `pagination` block that server/src/utils/response.ts emits
// for paged list endpoints.
export async function unwrapPage<T>(
  promise: Promise<AxiosResponse>,
): Promise<{ items: T[]; total: number; page: number; pages: number }> {
  const res = await promise;
  const body = res.data as ApiPage<T> | T[];
  const pagination = (body as ApiPage<T>).pagination;
  const items = (Array.isArray(body) ? body : (body as ApiPage<T>).data) as T[];
  return {
    items,
    total: pagination?.total ?? items.length,
    page: pagination?.page ?? 1,
    pages: pagination?.pages ?? 1,
  };
}

export function toError(err: unknown): NormalizedError {
  if (axios.isAxiosError(err)) {
    const e = err as AxiosError<ApiErr>;
    if (err.code === 'ERR_NETWORK' || !err.response) {
      return { code: 'LOCAL_API_UNREACHABLE', message: 'Cannot reach the local LabTrack service. Check that the backend is running.', status: 0 };
    }
    const body = e.response?.data;
    // The server names the offending field on VALIDATION_ERROR. Keeping it means
    // the UI can say WHICH field and WHY, instead of "check the highlighted
    // fields" on a screen that has no fields left to highlight.
    const raw = body?.error?.details;
    const details = Array.isArray(raw)
      ? raw.filter((d): d is FieldIssue =>
          !!d && typeof d === 'object' && typeof (d as FieldIssue).field === 'string',
        )
      : undefined;
    return {
      code: body?.error?.code ?? 'REQUEST_FAILED',
      message: body?.error?.message ?? 'Request failed.',
      status: e.response?.status ?? 500,
      ...(details?.length ? { details } : {}),
    };
  }
  return { code: 'UNKNOWN', message: 'Something went wrong.', status: 500 };
}
