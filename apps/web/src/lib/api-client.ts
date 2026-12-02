/**
 * API client for the ModelForge backend.
 *
 * All requests go through the Next.js rewrite proxy (`/api/...`) so the
 * browser never needs to know the backend origin, keeping the app CORS-safe
 * and preview-compatible.
 */
import { ApiError } from '@modelforge/shared';

const BASE = '/api';

let accessToken: string | null = null;
let refreshToken: string | null = null;

export function setTokens(access: string | null, refresh: string | null) {
  accessToken = access;
  refreshToken = refresh;
  if (typeof window !== 'undefined') {
    if (access) localStorage.setItem('mf_access', access);
    else localStorage.removeItem('mf_access');
    if (refresh) localStorage.setItem('mf_refresh', refresh);
    else localStorage.removeItem('mf_refresh');
  }
}

export function getTokens() {
  if (typeof window !== 'undefined') {
    return {
      accessToken: localStorage.getItem('mf_access'),
      refreshToken: localStorage.getItem('mf_refresh'),
    };
  }
  return { accessToken, refreshToken };
}

export class ApiRequestError extends Error {
  constructor(public statusCode: number, message: string, public error: string) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const { accessToken } = getTokens();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init?.headers as Record<string, string>),
  };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;

  if (!res.ok) {
    const body = data as ApiError;
    throw new ApiRequestError(res.status, body?.message || res.statusText, body?.error || 'Error');
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PUT', body: body ? JSON.stringify(body) : undefined }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};
