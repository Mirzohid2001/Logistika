/**
 * Sign-in methods the backend offers (GET /api/auth/methods/).
 * Pure helpers so the login screen gating can be unit-tested.
 */
export interface AuthMethods {
  password_login: boolean;
  telegram_webapp: boolean;
  password_registration: boolean;
  username_registration: boolean;
  password_reset_sms: boolean;
  set_password: boolean;
}

/**
 * Used before the first successful fetch and when the server is unreachable.
 * Sign-up and SMS reset stay off until the server confirms them.
 */
export const DEFAULT_AUTH_METHODS: AuthMethods = {
  password_login: true,
  telegram_webapp: true,
  password_registration: false,
  username_registration: false,
  password_reset_sms: false,
  set_password: true,
};

const asBool = (value: unknown, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback;

export function normalizeAuthMethods(raw: unknown): AuthMethods {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_AUTH_METHODS };
  }
  const data = raw as Record<string, unknown>;
  return {
    password_login: asBool(data.password_login, DEFAULT_AUTH_METHODS.password_login),
    telegram_webapp: asBool(data.telegram_webapp, DEFAULT_AUTH_METHODS.telegram_webapp),
    password_registration: asBool(data.password_registration, DEFAULT_AUTH_METHODS.password_registration),
    username_registration: asBool(data.username_registration, DEFAULT_AUTH_METHODS.username_registration),
    password_reset_sms: asBool(data.password_reset_sms, DEFAULT_AUTH_METHODS.password_reset_sms),
    set_password: asBool(data.set_password, DEFAULT_AUTH_METHODS.set_password),
  };
}

export interface LoginEntryPoints {
  /** Phone + password form below the Telegram button. */
  showPasswordForm: boolean;
  /** "Forgot password?" link to the SMS reset screen. */
  showForgotPassword: boolean;
  /** Explain that a password is set in Profile after a Telegram sign-in. */
  showSetPasswordHint: boolean;
  /** Explain that a forgotten password is reset the same way (Telegram -> Profile). */
  showResetViaTelegramHint: boolean;
}

export function getLoginEntryPoints(
  methods: AuthMethods | null | undefined,
  telegramAvailable = true,
): LoginEntryPoints {
  const m = methods ?? DEFAULT_AUTH_METHODS;
  const showPasswordForm = m.password_login;
  return {
    showPasswordForm,
    showForgotPassword: showPasswordForm && m.password_reset_sms,
    showSetPasswordHint: telegramAvailable && showPasswordForm && !m.password_registration && m.set_password,
    showResetViaTelegramHint: telegramAvailable && showPasswordForm && !m.password_reset_sms && m.set_password,
  };
}
