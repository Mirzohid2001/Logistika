import { Platform } from 'react-native';

/**
 * Stable key for one user-initiated create action (ad, top-up, etc.).
 * Call once per tap / submit — reuse the same key if the UI retries the same action.
 */
export function createIdempotencyKey(prefix: string = 'op'): string {
  const rand = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${Platform.OS}-${rand}`;
}

export function idempotencyHeaders(key: string | null | undefined): Record<string, string> {
  const trimmed = (key || '').trim();
  if (!trimmed) {
    return {};
  }
  return { 'Idempotency-Key': trimmed.slice(0, 128) };
}
