import { DEFAULT_AUTH_METHODS, getLoginEntryPoints, normalizeAuthMethods } from '../utils/authMethods';

describe('authMethods', () => {
  it('normalises the server payload and falls back to safe defaults', () => {
    expect(normalizeAuthMethods(null)).toEqual(DEFAULT_AUTH_METHODS);
    expect(normalizeAuthMethods([])).toEqual(DEFAULT_AUTH_METHODS);
    expect(
      normalizeAuthMethods({
        password_login: true,
        telegram_webapp: false,
        password_registration: 'yes',
        username_registration: true,
        password_reset_sms: true,
        set_password: true,
      }),
    ).toEqual({
      password_login: true,
      telegram_webapp: false,
      password_registration: false,
      username_registration: true,
      password_reset_sms: true,
      set_password: true,
    });
  });

  it('keeps SMS entry points hidden until the server enables them', () => {
    expect(DEFAULT_AUTH_METHODS.password_registration).toBe(false);
    expect(DEFAULT_AUTH_METHODS.username_registration).toBe(false);
    expect(DEFAULT_AUTH_METHODS.password_reset_sms).toBe(false);
    const entry = getLoginEntryPoints(null);
    expect(entry.showPasswordForm).toBe(true);
    expect(entry.showForgotPassword).toBe(false);
    expect(entry.showSetPasswordHint).toBe(true);
    expect(entry.showResetViaTelegramHint).toBe(true);
  });

  it('Telegram-only server: password form plus Profile hints, no SMS links', () => {
    const entry = getLoginEntryPoints({
      password_login: true,
      telegram_webapp: true,
      password_registration: false,
      username_registration: false,
      password_reset_sms: false,
      set_password: true,
    });
    expect(entry).toEqual({
      showPasswordForm: true,
      showForgotPassword: false,
      showSetPasswordHint: true,
      showResetViaTelegramHint: true,
    });
  });

  it('never directs phone-only iPhone users to Telegram when SMS is unavailable', () => {
    expect(getLoginEntryPoints(DEFAULT_AUTH_METHODS, false)).toEqual({
      showPasswordForm: true,
      showForgotPassword: false,
      showSetPasswordHint: false,
      showResetViaTelegramHint: false,
    });
  });

  it('SMS-enabled server: forgot-password link instead of hints', () => {
    const entry = getLoginEntryPoints({
      password_login: true,
      telegram_webapp: true,
      password_registration: true,
      username_registration: false,
      password_reset_sms: true,
      set_password: true,
    });
    expect(entry).toEqual({
      showPasswordForm: true,
      showForgotPassword: true,
      showSetPasswordHint: false,
      showResetViaTelegramHint: false,
    });
  });

  it('hides the whole password block when password login is off', () => {
    const entry = getLoginEntryPoints({ ...DEFAULT_AUTH_METHODS, password_login: false, password_reset_sms: true });
    expect(entry).toEqual({
      showPasswordForm: false,
      showForgotPassword: false,
      showSetPasswordHint: false,
      showResetViaTelegramHint: false,
    });
  });
});
