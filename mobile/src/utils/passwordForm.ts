import { getApiErrorCode, getApiErrorText } from './apiErrorCode';

/** Same minimum as the backend serializer (min_length=8). */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export interface PasswordFormValues {
  hasPassword: boolean;
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export type PasswordFormField = 'currentPassword' | 'newPassword' | 'confirmPassword';

/** i18n keys (under `passwordSettings.errors`) per field; empty object = valid. */
export type PasswordFormErrors = Partial<Record<PasswordFormField, string>>;

export function validatePasswordForm(values: PasswordFormValues): PasswordFormErrors {
  const errors: PasswordFormErrors = {};
  if (values.hasPassword && !values.currentPassword) {
    errors.currentPassword = 'passwordSettings.errors.currentRequired';
  }
  if (!values.newPassword) {
    errors.newPassword = 'passwordSettings.errors.newRequired';
  } else if (values.newPassword.length < PASSWORD_MIN_LENGTH) {
    errors.newPassword = 'passwordSettings.errors.tooShort';
  } else if (values.newPassword.length > PASSWORD_MAX_LENGTH) {
    errors.newPassword = 'passwordSettings.errors.tooLong';
  } else if (/^\d+$/.test(values.newPassword)) {
    // Django's NumericPasswordValidator would reject it anyway; say so before the request.
    errors.newPassword = 'passwordSettings.errors.numericOnly';
  } else if (values.hasPassword && values.newPassword === values.currentPassword) {
    errors.newPassword = 'passwordSettings.errors.sameAsCurrent';
  }
  if (!values.confirmPassword) {
    errors.confirmPassword = 'passwordSettings.errors.confirmRequired';
  } else if (values.newPassword && values.confirmPassword !== values.newPassword) {
    errors.confirmPassword = 'passwordSettings.errors.mismatch';
  }
  return errors;
}

export interface SetPasswordErrorResult {
  field: PasswordFormField | null;
  /** i18n key to show when `serverMessage` is absent. */
  messageKey: string;
  /** Backend text (e.g. Django password validator messages), shown as-is for weak passwords. */
  serverMessage: string | null;
}

export function mapSetPasswordError(error: unknown): SetPasswordErrorResult | null {
  const code = getApiErrorCode(error);
  switch (code) {
    case 'current_password_invalid':
      return { field: 'currentPassword', messageKey: 'passwordSettings.errors.currentInvalid', serverMessage: null };
    case 'password_weak':
      return { field: 'newPassword', messageKey: 'passwordSettings.errors.weak', serverMessage: getApiErrorText(error) };
    case 'rate_limited':
      return { field: null, messageKey: 'passwordSettings.errors.rateLimited', serverMessage: null };
    default:
      return null;
  }
}
