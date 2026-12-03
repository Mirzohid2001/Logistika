import { mapSetPasswordError, validatePasswordForm } from '../utils/passwordForm';
import { getApiErrorCode, getApiErrorStatus } from '../utils/apiErrorCode';

const axiosError = (status: number, data: Record<string, unknown>) => ({ response: { status, data } });
const appError = (status: number, data: Record<string, unknown>) => ({
  code: 'VALIDATION_ERROR',
  message: 'x',
  statusCode: status,
  originalError: axiosError(status, data),
});

describe('validatePasswordForm', () => {
  it('accepts a valid first password without the current one', () => {
    expect(
      validatePasswordForm({ hasPassword: false, currentPassword: '', newPassword: 'cargo-2026!', confirmPassword: 'cargo-2026!' }),
    ).toEqual({});
  });

  it('requires the current password when changing', () => {
    expect(
      validatePasswordForm({ hasPassword: true, currentPassword: '', newPassword: 'cargo-2026!', confirmPassword: 'cargo-2026!' }),
    ).toEqual({ currentPassword: 'passwordSettings.errors.currentRequired' });
  });

  it('flags short, numeric-only, reused and mismatched passwords', () => {
    expect(
      validatePasswordForm({ hasPassword: false, currentPassword: '', newPassword: 'abc', confirmPassword: 'abc' }).newPassword,
    ).toBe('passwordSettings.errors.tooShort');
    expect(
      validatePasswordForm({ hasPassword: false, currentPassword: '', newPassword: '12345678', confirmPassword: '12345678' }).newPassword,
    ).toBe('passwordSettings.errors.numericOnly');
    expect(
      validatePasswordForm({ hasPassword: true, currentPassword: 'oldpass-1', newPassword: 'oldpass-1', confirmPassword: 'oldpass-1' }).newPassword,
    ).toBe('passwordSettings.errors.sameAsCurrent');
    expect(
      validatePasswordForm({ hasPassword: false, currentPassword: '', newPassword: 'cargo-2026!', confirmPassword: 'cargo-2027!' }),
    ).toEqual({ confirmPassword: 'passwordSettings.errors.mismatch' });
    expect(
      validatePasswordForm({ hasPassword: false, currentPassword: '', newPassword: '', confirmPassword: '' }),
    ).toEqual({ newPassword: 'passwordSettings.errors.newRequired', confirmPassword: 'passwordSettings.errors.confirmRequired' });
    expect(
      validatePasswordForm({ hasPassword: false, currentPassword: '', newPassword: 'a'.repeat(129), confirmPassword: 'a'.repeat(129) }).newPassword,
    ).toBe('passwordSettings.errors.tooLong');
  });
});

describe('mapSetPasswordError', () => {
  it('maps backend codes from raw axios errors and AppErrors', () => {
    expect(mapSetPasswordError(axiosError(400, { code: 'current_password_invalid', error: 'Joriy parol noto‘g‘ri' }))).toEqual({
      field: 'currentPassword',
      messageKey: 'passwordSettings.errors.currentInvalid',
      serverMessage: null,
    });
    expect(mapSetPasswordError(appError(400, { code: 'password_weak', error: 'This password is too common.' }))).toEqual({
      field: 'newPassword',
      messageKey: 'passwordSettings.errors.weak',
      serverMessage: 'This password is too common.',
    });
    expect(mapSetPasswordError(appError(429, { code: 'rate_limited' }))).toEqual({
      field: null,
      messageKey: 'passwordSettings.errors.rateLimited',
      serverMessage: null,
    });
    expect(mapSetPasswordError(appError(500, {}))).toBeNull();
    expect(mapSetPasswordError(new Error('Network Error'))).toBeNull();
  });

  it('reads code and status helpers safely', () => {
    expect(getApiErrorCode(undefined)).toBeNull();
    expect(getApiErrorCode({ response: { data: { code: 42 } } })).toBeNull();
    expect(getApiErrorStatus(appError(404, {}))).toBe(404);
    expect(getApiErrorStatus(axiosError(410, {}))).toBe(410);
  });
});
