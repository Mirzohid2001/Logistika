import { ApiError } from '../../api/client';
import { ErrorBox } from '../../components/ui';
import { t, tMap } from '../../i18n';
import { maskUzPhoneInput, passwordProblem, type PasswordProblem } from './logic';

export const PASSWORD_PROBLEMS: Record<PasswordProblem, string> = tMap({
  empty: 'Введите новый пароль.',
  too_short: 'Пароль должен быть не короче 8 символов.',
  too_common: 'Этот пароль слишком простой. Придумайте другой.',
  numeric: 'Пароль не может состоять только из цифр.',
  mismatch: 'Пароли не совпадают.',
});

const PASSWORD_ERRORS: Record<string, string> = tMap({
  current_password_invalid: 'Текущий пароль неверный.',
  rate_limited: 'Слишком много попыток. Попробуйте позже.',
  telegram_auth_required: 'Восстановление по SMS отключено. Войдите через Telegram и задайте пароль в профиле.',
  telegram_registration_required: 'Регистрация по SMS отключена. Откройте приложение в Telegram.',
});

/** ErrorBox that translates known password/auth error codes. */
export function PasswordError({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.code && PASSWORD_ERRORS[error.code]) {
    return <ErrorBox error={new Error(PASSWORD_ERRORS[error.code])} />;
  }
  return <ErrorBox error={error} />;
}

export function PhoneField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="field">
      <span>{t('Телефон')}</span>
      <input
        className="input"
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        placeholder="+998901234567"
        value={value}
        onChange={(e) => onChange(maskUzPhoneInput(e.target.value))}
      />
    </label>
  );
}

/** New password + confirmation with the rules; shows the first problem once `showProblem` is set. */
export function NewPasswordFields({
  password,
  confirm,
  onPassword,
  onConfirm,
  showProblem,
  label,
}: {
  password: string;
  confirm: string;
  onPassword: (v: string) => void;
  onConfirm: (v: string) => void;
  showProblem: boolean;
  label?: string;
}) {
  const problem = passwordProblem(password, confirm);
  return (
    <>
      <label className="field">
        <span>{label ?? t('Новый пароль')}</span>
        <input
          className="input"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => onPassword(e.target.value)}
        />
      </label>
      <label className="field">
        <span>{t('Повторите пароль')}</span>
        <input
          className="input"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => onConfirm(e.target.value)}
        />
      </label>
      <ul className="muted small" style={{ margin: '-4px 0 12px', paddingLeft: 18 }}>
        <li>{t('Не короче 8 символов')}</li>
        <li>{t('Не только цифры и не слишком простой (например, не 12345678)')}</li>
      </ul>
      {showProblem && problem && (
        <div className="error-box" role="alert">
          <span>{PASSWORD_PROBLEMS[problem]}</span>
        </div>
      )}
    </>
  );
}
