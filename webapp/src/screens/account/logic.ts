/**
 * Pure helpers for sign-in, passwords and referrals. Kept free of React and of
 * import.meta.env so the production/dev decisions can be unit-tested directly.
 */
import type { AuthMethods } from '../../api/endpoints';
import type { User } from '../../api/types';

// ---------------------------------------------------------------------------
// Login screen plan
// ---------------------------------------------------------------------------

export interface LoginPlan {
  /** What the screen leads with: Telegram onboarding (inside Telegram) or the password form. */
  primary: 'telegram' | 'password';
  /** Inside Telegram the password form hides behind a secondary "Войти по паролю" button. */
  passwordBehindToggle: boolean;
  /** Demo-account buttons: local development only. */
  demoAccounts: boolean;
  /** "Регистрация" by SMS: only when the server says it is enabled. */
  smsRegistration: boolean;
  /** "Забыли пароль?" by SMS; otherwise the screen shows a hint to reset it in the bot. */
  smsReset: boolean;
  /** Link to open the Mini App in Telegram (outside Telegram only). */
  openInTelegram: boolean;
}

/** Defaults while /auth/methods/ is loading or unavailable: password login on, SMS flows off. */
export const DEFAULT_METHODS: AuthMethods = {
  password_login: true,
  telegram_webapp: true,
  password_registration: false,
  password_reset_sms: false,
  set_password: true,
};

/**
 * Decide what the login screen shows. Password login works in production too;
 * `dev` only adds the demo accounts.
 */
export function loginPlan(env: { insideTelegram: boolean; dev: boolean }, methods: AuthMethods | null): LoginPlan {
  const m = methods ?? DEFAULT_METHODS;
  return {
    primary: env.insideTelegram ? 'telegram' : 'password',
    passwordBehindToggle: env.insideTelegram,
    demoAccounts: env.dev,
    smsRegistration: Boolean(m.password_registration),
    smsReset: Boolean(m.password_reset_sms),
    openInTelegram: !env.insideTelegram,
  };
}

// ---------------------------------------------------------------------------
// Phone numbers (+998)
// ---------------------------------------------------------------------------

/** Normalize an Uzbek phone to "+998XXXXXXXXX" (as far as the digits go). */
export function normalizeUzPhone(input: string): string {
  let digits = String(input || '').replace(/\D/g, '');
  if (digits.length === 9 && digits.startsWith('9') && !digits.startsWith('998')) digits = `998${digits}`;
  if (!digits.startsWith('998')) digits = `998${digits}`.slice(0, 12);
  return `+${digits.slice(0, 12)}`;
}

export function isValidUzPhone(input: string): boolean {
  return /^\+998\d{9}$/.test(normalizeUzPhone(input));
}

/** Input mask: keeps the "+998" prefix and at most 9 more digits. */
export function maskUzPhoneInput(input: string): string {
  const digits = String(input || '').replace(/\D/g, '');
  const rest = digits.startsWith('998') ? digits.slice(3) : digits;
  return `+998${rest.slice(0, 9)}`;
}

// ---------------------------------------------------------------------------
// New password rules (mirrors Django's MinimumLength + CommonPassword validators)
// ---------------------------------------------------------------------------

export const MIN_PASSWORD_LENGTH = 8;

const COMMON_PASSWORDS = new Set([
  '12345678',
  '123456789',
  '1234567890',
  '87654321',
  '11111111',
  '00000000',
  '12341234',
  '11223344',
  'password',
  'password1',
  'qwertyui',
  'qwerty123',
  'qwertyuiop',
  'iloveyou',
  'abcd1234',
  'abc12345',
  '1q2w3e4r',
  '1qaz2wsx',
  'asdfghjk',
  'zxcvbnm1',
  'admin123',
  'parol123',
  'logivo123',
]);

export type PasswordProblem = 'empty' | 'too_short' | 'too_common' | 'numeric' | 'mismatch';

/** First problem with a new password (+ confirmation), or null when it can be sent. */
export function passwordProblem(password: string, confirm: string): PasswordProblem | null {
  if (!password) return 'empty';
  if (password.length < MIN_PASSWORD_LENGTH) return 'too_short';
  if (COMMON_PASSWORDS.has(password.toLowerCase())) return 'too_common';
  if (/^\d+$/.test(password)) return 'numeric';
  if (password !== confirm) return 'mismatch';
  return null;
}

// ---------------------------------------------------------------------------
// Referral codes
// ---------------------------------------------------------------------------

const REFERRAL_KEY = 'lg.referral';
const CODE_RE = /^[A-Za-z0-9_-]{3,64}$/;

/** "ref_<code>" (Telegram start_param) → code. */
export function referralFromStartParam(param: unknown): string | null {
  if (typeof param !== 'string') return null;
  const m = param.match(/^ref[_-](.+)$/i);
  return m && CODE_RE.test(m[1]) ? m[1] : null;
}

/** ?ref=<code>, or startapp / start_param / tgWebAppStartParam = ref_<code> in a query string. */
export function referralFromQuery(query: string): string | null {
  try {
    const params = new URLSearchParams(query.replace(/^[?#]/, ''));
    const direct = params.get('ref');
    if (direct && CODE_RE.test(direct)) return direct;
    for (const key of ['startapp', 'start_param', 'tgWebAppStartParam']) {
      const code = referralFromStartParam(params.get(key));
      if (code) return code;
    }
    return null;
  } catch {
    return null;
  }
}

/** Find a referral code in the Telegram start_param, the page query or the hash query. */
export function findReferral(source: { startParam?: unknown; search?: string; hash?: string }): string | null {
  const fromStart = referralFromStartParam(source.startParam);
  if (fromStart) return fromStart;
  if (source.search) {
    const code = referralFromQuery(source.search);
    if (code) return code;
  }
  // HashRouter: "#/path?ref=…"; Telegram direct links: "#tgWebAppStartParam=ref_…&tgWebAppData=…".
  const hash = source.hash ?? '';
  const q = hash.indexOf('?');
  return (q >= 0 ? referralFromQuery(hash.slice(q + 1)) : null) ?? referralFromQuery(hash.replace(/^#/, ''));
}

/** Remember the referral code of this launch (sessionStorage), if there is one. */
export function captureReferral(source: { startParam?: unknown; search?: string; hash?: string }): string | null {
  const code = findReferral(source);
  if (code) {
    try {
      sessionStorage.setItem(REFERRAL_KEY, code);
    } catch {
      /* storage unavailable */
    }
  }
  return code ?? storedReferral();
}

export function storedReferral(): string | null {
  try {
    return sessionStorage.getItem(REFERRAL_KEY);
  } catch {
    return null;
  }
}

export function clearReferral() {
  try {
    sessionStorage.removeItem(REFERRAL_KEY);
  } catch {
    /* storage unavailable */
  }
}

/** Telegram "share" URL for an invite link. */
export function telegramShareUrl(link: string, text: string): string {
  return `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`;
}

/** `has_password` comes from /auth/me/ (not yet in the shared User type). */
export function userHasPassword(user: User | null | undefined): boolean {
  return Boolean((user as (User & { has_password?: boolean }) | null | undefined)?.has_password);
}
