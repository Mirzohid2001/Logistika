import { useState, type FormEvent } from 'react';
import { Auth } from '../../api/endpoints';
import Icon from '../../components/Icon';
import { t } from '../../i18n';
import { isValidUzPhone, normalizeUzPhone, passwordProblem } from './logic';
import { NewPasswordFields, PasswordError, PhoneField } from './PasswordFields';

/** Password reset by SMS code (only when /auth/methods/ says password_reset_sms). */
export default function SmsReset({
  onBack,
  onDone,
  initialPhone = '+998',
}: {
  onBack: () => void;
  onDone: (phone: string) => void;
  initialPhone?: string;
}) {
  const [step, setStep] = useState<'phone' | 'reset'>('phone');
  const [phone, setPhone] = useState(initialPhone);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const sendCode = (e?: FormEvent) => {
    e?.preventDefault();
    if (!isValidUzPhone(phone)) {
      setError(new Error(t('Нужен узбекский номер телефона (+998).')));
      return;
    }
    void run(async () => {
      await Auth.sendSmsCode(normalizeUzPhone(phone), 'reset_password');
      setStep('reset');
    });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setAttempted(true);
    if (passwordProblem(password, confirm)) return;
    void run(async () => {
      const normalized = normalizeUzPhone(phone);
      await Auth.resetPassword({
        phone: normalized,
        sms_code: code.trim(),
        new_password: password,
        new_password_confirm: confirm,
      });
      onDone(normalized);
    });
  };

  return (
    <>
      <div className="hero hero-compact">
        <div className="logo">
          <Icon name="shield" size={36} />
        </div>
        <h1 className="page-title">{t('Восстановление пароля')}</h1>
        <p className="muted mb-0">
          {step === 'phone'
            ? t('Мы отправим SMS-код на ваш номер.')
            : t('Код отправлен на {phone}', { phone: normalizeUzPhone(phone) })}
        </p>
      </div>

      {step === 'phone' ? (
        <form className="card" onSubmit={sendCode}>
          <PhoneField value={phone} onChange={setPhone} />
          <PasswordError error={error} />
          <button className="btn block" disabled={busy || !isValidUzPhone(phone)}>
            {t('Получить код')}
          </button>
        </form>
      ) : (
        <form className="card" onSubmit={submit}>
          <label className="field">
            <span>{t('Код из SMS')}</span>
            <input
              className="input"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            />
          </label>
          <NewPasswordFields
            password={password}
            confirm={confirm}
            onPassword={setPassword}
            onConfirm={setConfirm}
            showProblem={attempted}
          />
          <PasswordError error={error} />
          <button className="btn block" disabled={busy || code.length < 4}>
            {t('Сохранить пароль')}
          </button>
          <button type="button" className="btn ghost block mt-2" disabled={busy} onClick={() => sendCode()}>
            {t('Отправить код ещё раз')}
          </button>
        </form>
      )}

      <button type="button" className="btn ghost block mt-3" onClick={onBack}>
        {t('Назад ко входу')}
      </button>
    </>
  );
}
