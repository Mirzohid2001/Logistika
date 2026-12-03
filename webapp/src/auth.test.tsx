import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';

/**
 * Inside Telegram the app signs in from initData automatically. After an explicit logout it
 * must not do that again until the user taps "Войти через Telegram".
 */

const USER = { id: 1, phone: '+998901000101', first_name: 'A', last_name: 'K', is_client: true, is_driver: false };

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

async function renderAuth() {
  vi.resetModules();
  const { AuthProvider, useAuth } = await import('./auth');
  let api: ReturnType<typeof useAuth> | null = null;
  function Probe() {
    api = useAuth();
    return <span data-testid="status">{api.status}</span>;
  }
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
  return () => api!;
}

describe('logout inside Telegram', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    window.Telegram = {
      WebApp: { initData: 'signed', initDataUnsafe: { user: { id: 7 } }, ready() {}, expand() {} },
    } as never;
    fetchMock = vi.fn(async (url: string) =>
      url.endsWith('/auth/telegram/webapp/')
        ? jsonResponse(200, { user: USER, access: 'A', refresh: 'R' })
        : jsonResponse(200, USER),
    );
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    delete window.Telegram;
    vi.unstubAllGlobals();
  });

  const telegramLogins = () =>
    fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/auth/telegram/webapp/')).length;

  it('signs in automatically on open', async () => {
    await renderAuth();
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'));
    expect(telegramLogins()).toBe(1);
  });

  it('stays logged out on the next open until the user signs in again', async () => {
    const auth = await renderAuth();
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'));

    act(() => auth().logout());
    expect(screen.getByTestId('status')).toHaveTextContent('anonymous');
    expect(sessionStorage.getItem('lg.access')).toBeNull();

    // Reopen the Mini App: no automatic sign-in.
    const reopened = await renderAuth();
    await waitFor(() => expect(screen.getAllByTestId('status').at(-1)).toHaveTextContent('anonymous'));
    expect(telegramLogins()).toBe(1);

    // Explicit sign-in clears the flag.
    await act(() => reopened().loginWithTelegram());
    expect(localStorage.getItem('lg.loggedOut')).toBeNull();
    expect(telegramLogins()).toBe(2);
  });
});
