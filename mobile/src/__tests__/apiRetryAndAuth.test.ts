import { shouldExpireSessionOnRefreshFailure } from '../utils/authRefresh';
import { createIdempotencyKey, idempotencyHeaders } from '../utils/requestIdempotency';
import { ErrorCode } from '../services/errorService';

describe('P2-01 refresh failure session policy', () => {
  it('keeps the session on network/timeout refresh failures', () => {
    expect(
      shouldExpireSessionOnRefreshFailure({
        message: 'Network Error',
        isNetworkError: true,
      }),
    ).toBe(false);
    expect(
      shouldExpireSessionOnRefreshFailure({
        code: 'ETIMEDOUT',
        message: 'timeout of 60000ms exceeded',
      }),
    ).toBe(false);
    expect(
      shouldExpireSessionOnRefreshFailure({
        response: { status: 503, data: { detail: 'unavailable' } },
      }),
    ).toBe(false);
  });

  it('expires the session when refresh token is rejected', () => {
    expect(
      shouldExpireSessionOnRefreshFailure({
        response: { status: 401, data: { detail: 'Token is invalid or expired' } },
      }),
    ).toBe(true);
    expect(
      shouldExpireSessionOnRefreshFailure({
        response: { status: 403, data: { detail: 'Forbidden' } },
      }),
    ).toBe(true);
    expect(shouldExpireSessionOnRefreshFailure(new Error('No refresh token available'))).toBe(true);
    expect(
      shouldExpireSessionOnRefreshFailure({
        code: ErrorCode.AUTHENTICATION_ERROR,
        message: 'Auth failed',
      }),
    ).toBe(true);
  });
});

describe('P1-12 idempotency helpers', () => {
  it('builds Idempotency-Key headers for create calls', () => {
    const key = createIdempotencyKey('topup');
    expect(key.startsWith('topup-')).toBe(true);
    expect(idempotencyHeaders(key)).toEqual({ 'Idempotency-Key': key });
    expect(idempotencyHeaders('')).toEqual({});
  });
});

describe('P1-12 mutating request retry defaults', () => {
  it('documents that post/put/patch/delete default retry is off', () => {
    // Source-level contract: ApiService mutation helpers default retry=false.
    // Runtime axios wiring is covered indirectly via create services passing false.
    const apiSource = require('fs').readFileSync(
      require('path').join(__dirname, '../services/api.ts'),
      'utf8',
    );
    expect(apiSource).toContain('async post<T>(url: string, data?: any, config?: any, retry: boolean = false)');
    expect(apiSource).toContain('async put<T>(url: string, data?: any, retry: boolean = false)');
    expect(apiSource).toContain('async patch<T>(url: string, data?: any, retry: boolean = false)');
    expect(apiSource).toContain('async delete<T>(url: string, retry: boolean = false)');
    expect(apiSource).toContain('async get<T>(url: string, params?: any, retry: boolean = true)');
  });
});
