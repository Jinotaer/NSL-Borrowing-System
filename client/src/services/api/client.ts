import axios, { AxiosError, type AxiosResponse } from 'axios';
import type { ApiErr, ApiOk } from '../../types';

// Single API surface. Renderer never touches MongoDB — only this client talks
// to Express (same-origin /api in Electron, proxied :5000 in dev).
export const apiClient = axios.create({
  baseURL: '/api',
  timeout: 20000,
  headers: { 'Content-Type': 'application/json' },
});

apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem('labtrack:token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export interface NormalizedError { code: string; message: string; status: number }

// Unwrap the {success,data} envelope (passes through bare payloads).
export async function unwrap<T>(promise: Promise<AxiosResponse>): Promise<T> {
  const res = await promise;
  const body = res.data as ApiOk<T> | T;
  if (body && typeof body === 'object' && 'success' in (body as Record<string, unknown>)) {
    return (body as ApiOk<T>).data;
  }
  return body as T;
}

export function toError(err: unknown): NormalizedError {
  if (axios.isAxiosError(err)) {
    const e = err as AxiosError<ApiErr>;
    if (err.code === 'ERR_NETWORK' || !err.response) {
      return { code: 'LOCAL_API_UNREACHABLE', message: 'Cannot reach the local LabTrack service. Check that the backend is running.', status: 0 };
    }
    const body = e.response?.data;
    return {
      code: body?.error?.code ?? 'REQUEST_FAILED',
      message: body?.error?.message ?? 'Request failed.',
      status: e.response?.status ?? 500,
    };
  }
  return { code: 'UNKNOWN', message: 'Something went wrong.', status: 500 };
}
