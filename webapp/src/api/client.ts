/** Fetch-based API client with JWT + one automatic refresh on 401. */
import { apiLang } from '../i18n';

const BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || '';
const ACCESS_KEY = 'lg.access';
const REFRESH_KEY = 'lg.refresh';

function read(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string | null) {
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch {
    /* storage unavailable */
  }
}

let accessToken = read(ACCESS_KEY);
let refreshToken = read(REFRESH_KEY);
let onExpired: (() => void) | null = null;

export function setTokens(access: string | null, refresh: string | null) {
  accessToken = access;
  refreshToken = refresh;
  write(ACCESS_KEY, access);
  write(REFRESH_KEY, refresh);
}
export const hasSession = () => Boolean(accessToken);
/** Current JWT for best-effort keepalive uploads (pagehide / freeze). */
export const getAccessToken = () => accessToken;
export const apiBaseUrl = () => BASE;
export const onSessionExpired = (cb: () => void) => {
  onExpired = cb;
};

export class ApiError extends Error {
  status: number;
  data: unknown;
  code?: string;
  constructor(status: number, data: unknown) {
    super(extractMessage(data) || `HTTP ${status}`);
    this.status = status;
    this.data = data;
    if (data && typeof data === 'object' && 'code' in data) {
      this.code = String((data as { code: unknown }).code);
    }
  }
}

/** Turn DRF error payloads ({detail}, {error}, {field: [msg]}) into one readable line. */
export function extractMessage(data: unknown): string {
  if (!data) return '';
  if (typeof data === 'string') return data.slice(0, 300);
  if (Array.isArray(data)) return data.map(extractMessage).filter(Boolean).join('; ');
  if (typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    for (const key of ['detail', 'error', 'message', 'non_field_errors']) {
      if (obj[key]) return extractMessage(obj[key]);
    }
    return Object.entries(obj)
      .filter(([k]) => k !== 'code')
      .map(([k, v]) => `${k}: ${extractMessage(v)}`)
      .join('; ');
  }
  return String(data);
}

let refreshing: Promise<boolean> | null = null;
async function refreshAccess(): Promise<boolean> {
  if (!refreshToken) return false;
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${BASE}/api/auth/refresh/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh: refreshToken }),
      });
      if (!res.ok) return false;
      const data = await res.json();
      setTokens(data.access, data.refresh || refreshToken);
      return true;
    } catch {
      return false;
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

export type Query = Record<string, string | number | boolean | undefined | null>;

export async function api<T = unknown>(
  path: string,
  options: { method?: string; body?: unknown; query?: Query; auth?: boolean; idempotent?: boolean } = {},
  retried = false,
): Promise<T> {
  const { method = 'GET', body, query, auth = true } = options;
  let url = `${BASE}/api${path}`;
  if (query) {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
    }
    const qs = params.toString();
    if (qs) url += (url.includes('?') ? '&' : '?') + qs;
  }
  const headers: Record<string, string> = { 'Accept-Language': apiLang };
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (options.idempotent) headers['Idempotency-Key'] = idempotencyKey();

  const res = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
  });

  if (res.status === 401 && auth && !retried) {
    if (await refreshAccess()) return api<T>(path, options, true);
    setTokens(null, null);
    onExpired?.();
  }

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

/** DRF list endpoints may return either a plain array or {results, next, count}. */
export interface Page<T> {
  results: T[];
  next: string | null;
  count: number;
}
export function asPage<T>(data: T[] | Page<T> | { results?: T[] }): Page<T> {
  if (Array.isArray(data)) return { results: data, next: null, count: data.length };
  const page = data as Partial<Page<T>>;
  return {
    results: page.results ?? [],
    next: page.next ?? null,
    count: page.count ?? page.results?.length ?? 0,
  };
}

export const idempotencyKey = () =>
  (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`);
