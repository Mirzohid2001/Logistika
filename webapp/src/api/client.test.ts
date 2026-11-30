import { beforeEach, describe, expect, it, vi } from 'vitest';

type FetchCall = [string, RequestInit];

function jsonResponse(status: number, body: unknown) {
  return new Response(body === undefined ? '' : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Fresh module per test: tokens live in module state. */
async function loadClient() {
  vi.resetModules();
  return import('./client');
}

describe('api client', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('sends auth, language and JSON headers and builds the query string', async () => {
    localStorage.setItem('lg.lang', 'uz');
    const { api, setTokens } = await loadClient();
    setTokens('ACCESS', 'REFRESH');
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { ok: true }));

    await api('/orders/', { method: 'POST', body: { a: 1 }, query: { status: 'active', empty: '', skip: undefined } });

    const [url, init] = fetchMock.mock.calls[0] as FetchCall;
    expect(url).toBe('/api/orders/?status=active');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer ACCESS');
    expect(headers['Accept-Language']).toBe('uz');
    expect(headers['Content-Type']).toBe('application/json');
    expect(init.body).toBe('{"a":1}');
  });

  it('adds an Idempotency-Key only to idempotent calls', async () => {
    const { api } = await loadClient();
    fetchMock.mockImplementation(async () => jsonResponse(200, {}));
    await api('/a/');
    await api('/b/', { method: 'POST', body: {}, idempotent: true });
    const first = (fetchMock.mock.calls[0] as FetchCall)[1].headers as Record<string, string>;
    const second = (fetchMock.mock.calls[1] as FetchCall)[1].headers as Record<string, string>;
    expect(first['Idempotency-Key']).toBeUndefined();
    expect(second['Idempotency-Key']).toBeTruthy();
  });

  it('does not set Content-Type for FormData uploads', async () => {
    const { api } = await loadClient();
    fetchMock.mockResolvedValueOnce(jsonResponse(201, {}));
    const form = new FormData();
    form.append('x', '1');
    await api('/upload/', { method: 'POST', body: form });
    const init = (fetchMock.mock.calls[0] as FetchCall)[1];
    expect((init.headers as Record<string, string>)['Content-Type']).toBeUndefined();
    expect(init.body).toBe(form);
  });

  it('refreshes the access token once on 401 and retries', async () => {
    const { api, setTokens } = await loadClient();
    setTokens('OLD', 'REFRESH');
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, { detail: 'expired' }))
      .mockResolvedValueOnce(jsonResponse(200, { access: 'NEW' }))
      .mockResolvedValueOnce(jsonResponse(200, { id: 1 }));

    await expect(api('/auth/me/')).resolves.toEqual({ id: 1 });

    expect((fetchMock.mock.calls[1] as FetchCall)[0]).toBe('/api/auth/refresh/');
    const retry = (fetchMock.mock.calls[2] as FetchCall)[1].headers as Record<string, string>;
    expect(retry.Authorization).toBe('Bearer NEW');
    // The refresh endpoint returns only {access}; the refresh token must be kept.
    expect(sessionStorage.getItem('lg.refresh')).toBe('REFRESH');
  });

  it('clears the session when refresh fails', async () => {
    const { api, setTokens, onSessionExpired, hasSession } = await loadClient();
    const expired = vi.fn();
    onSessionExpired(expired);
    setTokens('OLD', 'REFRESH');
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, { detail: 'expired' }))
      .mockResolvedValueOnce(jsonResponse(401, { detail: 'bad refresh' }));

    await expect(api('/auth/me/')).rejects.toMatchObject({ status: 401 });
    expect(expired).toHaveBeenCalled();
    expect(hasSession()).toBe(false);
  });

  it('turns DRF errors into ApiError with a readable message and code', async () => {
    const { api, ApiError } = await loadClient();
    fetchMock.mockResolvedValueOnce(jsonResponse(404, { error: 'account_not_found', code: 'account_not_found' }));
    const err = await api('/auth/telegram/webapp/', { auth: false }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe('account_not_found');
    expect(err.status).toBe(404);

    fetchMock.mockResolvedValueOnce(jsonResponse(400, { weight: ['Обязательное поле.'], code: 'x' }));
    const fieldErr = await api('/advertisements/', { method: 'POST', body: {} }).catch((e) => e);
    expect(fieldErr.message).toBe('weight: Обязательное поле.');
  });
});

describe('asPage', () => {
  it('accepts plain arrays and DRF pages', async () => {
    const { asPage } = await loadClient();
    expect(asPage([1, 2])).toEqual({ results: [1, 2], next: null, count: 2 });
    expect(asPage({ results: [1], next: 'n', count: 9 })).toEqual({ results: [1], next: 'n', count: 9 });
  });
});
