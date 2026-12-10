import { describe, expect, it } from 'vitest';
import {
  DEFAULT_METHODS,
  captureReferral,
  findReferral,
  isValidUzPhone,
  loginPlan,
  maskUzPhoneInput,
  normalizeUzPhone,
  passwordProblem,
  storedReferral,
  telegramShareUrl,
  userHasPassword,
} from './logic';

describe('loginPlan', () => {
  it('offers the password form in production outside Telegram, without demo accounts', () => {
    const plan = loginPlan({ insideTelegram: false, dev: false }, null);
    expect(plan.primary).toBe('password');
    expect(plan.passwordBehindToggle).toBe(false);
    expect(plan.demoAccounts).toBe(false);
    expect(plan.openInTelegram).toBe(true);
    expect(plan.smsRegistration).toBe(false);
    expect(plan.smsReset).toBe(false);
  });

  it('adds demo accounts only in dev', () => {
    expect(loginPlan({ insideTelegram: false, dev: true }, null).demoAccounts).toBe(true);
  });

  it('keeps Telegram primary inside Telegram, password behind a toggle', () => {
    const plan = loginPlan({ insideTelegram: true, dev: false }, null);
    expect(plan.primary).toBe('telegram');
    expect(plan.passwordBehindToggle).toBe(true);
    expect(plan.openInTelegram).toBe(false);
  });

  it('enables SMS sign-up and reset only when the server says so', () => {
    const plan = loginPlan(
      { insideTelegram: false, dev: false },
      { ...DEFAULT_METHODS, password_registration: true, password_reset_sms: true },
    );
    expect(plan.smsRegistration).toBe(true);
    expect(plan.smsReset).toBe(true);
  });
});

describe('phone helpers', () => {
  it('normalizes Uzbek numbers', () => {
    expect(normalizeUzPhone('+998 90 123-45-67')).toBe('+998901234567');
    expect(normalizeUzPhone('901234567')).toBe('+998901234567');
    expect(isValidUzPhone('998901234567')).toBe(true);
    expect(isValidUzPhone('+99890123')).toBe(false);
  });

  it('masks input to +998 and 9 digits', () => {
    expect(maskUzPhoneInput('')).toBe('+998');
    expect(maskUzPhoneInput('+998 90 123 45 67 89')).toBe('+998901234567');
    expect(maskUzPhoneInput('90a12')).toBe('+9989012');
  });
});

describe('passwordProblem', () => {
  it('validates a new password and its confirmation', () => {
    expect(passwordProblem('', '')).toBe('empty');
    expect(passwordProblem('abc123', 'abc123')).toBe('too_short');
    expect(passwordProblem('12345678', '12345678')).toBe('too_common');
    expect(passwordProblem('Password', 'Password')).toBe('too_common');
    expect(passwordProblem('90817263', '90817263')).toBe('numeric');
    expect(passwordProblem('Strong-pass-1', 'Strong-pass-2')).toBe('mismatch');
    expect(passwordProblem('Strong-pass-1', 'Strong-pass-1')).toBeNull();
  });
});

describe('referral codes', () => {
  it('reads start_param ref_<code>', () => {
    expect(findReferral({ startParam: 'ref_AB12cd' })).toBe('AB12cd');
    expect(findReferral({ startParam: 'order_12' })).toBeNull();
  });

  it('reads ?ref= in the page query and startapp in the hash query', () => {
    expect(findReferral({ search: '?ref=XYZ9' })).toBe('XYZ9');
    expect(findReferral({ hash: '#/?startapp=ref_HASH1' })).toBe('HASH1');
    expect(findReferral({ search: '?tgWebAppStartParam=ref_TG1' })).toBe('TG1');
    expect(findReferral({ hash: '#tgWebAppData=x&tgWebAppStartParam=ref_TG2' })).toBe('TG2');
    expect(findReferral({ search: '?ref=bad code!' })).toBeNull();
  });

  it('remembers the code for the session and keeps it when a later launch has none', () => {
    expect(captureReferral({ startParam: 'ref_KEEP1' })).toBe('KEEP1');
    expect(storedReferral()).toBe('KEEP1');
    expect(captureReferral({ search: '' })).toBe('KEEP1');
  });

  it('builds a Telegram share link', () => {
    expect(telegramShareUrl('https://t.me/bot?startapp=ref_A', 'Hi & bye')).toBe(
      'https://t.me/share/url?url=https%3A%2F%2Ft.me%2Fbot%3Fstartapp%3Dref_A&text=Hi%20%26%20bye',
    );
  });
});

describe('userHasPassword', () => {
  it('reads has_password from /auth/me/', () => {
    expect(userHasPassword(null)).toBe(false);
    expect(userHasPassword({ has_password: true } as never)).toBe(true);
  });
});
