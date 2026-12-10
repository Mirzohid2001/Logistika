import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const METHODS = {
  password_login: true,
  telegram_webapp: true,
  password_registration: false,
  password_reset_sms: false,
  set_password: true,
};

let fetchMock: ReturnType<typeof vi.fn>;

function mockServer(methods = METHODS) {
  fetchMock = vi.fn(async (url: string) => {
    if (String(url).endsWith('/auth/methods/')) return jsonResponse(200, methods);
    return jsonResponse(400, { error: 'Telefon raqam yoki parol noto\'g\'ri' });
  });
  vi.stubGlobal('fetch', fetchMock);
}

async function renderLogin(props: { inTelegram: boolean; dev: boolean }) {
  vi.resetModules();
  const { AuthProvider } = await import('../../auth');
  const { LoginScreen } = await import('../Login');
  render(
    <AuthProvider>
      <LoginScreen {...props} />
    </AuthProvider>,
  );
}

describe('Login screen', () => {
  beforeEach(() => mockServer());
  afterEach(() => {
    delete window.Telegram;
    vi.unstubAllGlobals();
  });

  it('shows the phone + password form in production outside Telegram', async () => {
    await renderLogin({ inTelegram: false, dev: false });
    expect(await screen.findByRole('form', { name: 'Вход по паролю' })).toBeInTheDocument();
    expect(screen.getByLabelText('Телефон')).toHaveValue('+998');
    expect(screen.getByLabelText('Пароль')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Открыть в Telegram' })).toBeInTheDocument();
    expect(screen.queryByText('Демо-аккаунты (только локально)')).toBeNull();
    // SMS flows are off by default: the bot hint is shown instead.
    expect(screen.getByText('Забыли пароль? Откройте бота и задайте новый пароль в профиле')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Регистрация' })).toBeNull();
  });

  it('shows demo accounts only in dev', async () => {
    await renderLogin({ inTelegram: false, dev: true });
    expect(await screen.findByText('Демо-аккаунты (только локально)')).toBeInTheDocument();
  });

  it('offers SMS sign-up and reset when the server enables them', async () => {
    mockServer({ ...METHODS, password_registration: true, password_reset_sms: true });
    await renderLogin({ inTelegram: false, dev: false });
    expect(await screen.findByRole('button', { name: 'Регистрация' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Забыли пароль?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Регистрация' }));
    expect(screen.getByRole('button', { name: 'Получить код' })).toBeInTheDocument();
  });

  it('signs in with a normalized phone', async () => {
    await renderLogin({ inTelegram: false, dev: false });
    fireEvent.change(await screen.findByLabelText('Телефон'), { target: { value: '+998 90 123 45 67' } });
    fireEvent.change(screen.getByLabelText('Пароль'), { target: { value: 'secret-pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Войти' }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/auth/login/'))).toBe(true),
    );
    const [, init] = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/auth/login/'))!;
    expect(JSON.parse(init.body)).toMatchObject({ phone: '+998901234567', password: 'secret-pass' });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('inside Telegram keeps Telegram first and reveals the password form on demand', async () => {
    await renderLogin({ inTelegram: true, dev: false });
    expect(screen.getByRole('button', { name: 'Войти через Telegram' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Пароль')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Войти по паролю' }));
    expect(screen.getByLabelText('Пароль')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Открыть в Telegram' })).toBeNull();
  });
});

describe('referral capture', () => {
  afterEach(() => {
    delete window.Telegram;
    vi.unstubAllGlobals();
  });

  it('sends referral_code from start_param ref_<code> in the Telegram sign-in', async () => {
    window.Telegram = {
      WebApp: {
        initData: 'signed',
        initDataUnsafe: { user: { id: 7 }, start_param: 'ref_FRIEND42' },
        ready() {},
        expand() {},
      },
    } as never;
    fetchMock = vi.fn(async () => jsonResponse(404, { code: 'account_not_found', error: 'account_not_found' }));
    vi.stubGlobal('fetch', fetchMock);
    vi.resetModules();
    const { AuthProvider } = await import('../../auth');
    render(
      <AuthProvider>
        <span />
      </AuthProvider>,
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/auth\/telegram\/webapp\/$/);
    expect(JSON.parse(init.body).referral_code).toBe('FRIEND42');
    expect(sessionStorage.getItem('lg.referral')).toBe('FRIEND42');
  });

  it('keeps ?ref= from the page URL for password sign-up', async () => {
    window.history.replaceState(null, '', '/?ref=WEB77#/');
    fetchMock = vi.fn(async () => jsonResponse(200, METHODS));
    vi.stubGlobal('fetch', fetchMock);
    vi.resetModules();
    const { AuthProvider } = await import('../../auth');
    render(
      <AuthProvider>
        <span />
      </AuthProvider>,
    );
    await waitFor(() => expect(sessionStorage.getItem('lg.referral')).toBe('WEB77'));
    window.history.replaceState(null, '', '/');
  });
});
