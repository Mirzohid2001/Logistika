import { useState, type FormEvent } from 'react';
import { Auth } from '../../api/endpoints';
import { useAuth } from '../../auth';
import Icon from '../../components/Icon';
import { t } from '../../i18n';
import { isValidUzPhone, normalizeUzPhone, passwordProblem } from './logic';
import { NewPasswordFields, PasswordError, PhoneField } from './PasswordFields';

type Step = 'phone' | 'code' | 'details';

/** Password sign-up with SMS verification: phone → code → name, role, INN, password. */
export default function SmsRegister({ onBack, initialPhone = '+998' }: { onBack: () => void; initialPhone?: string }) {
  const { registerWithPassword } = useAuth();
  const [step, setStep] = useState<Step>('phone');
  const [phone, setPhone] = useState(initialPhone);
  const [code, setCode] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [isDriver, setIsDriver] = useState<boolean | null>(null);
  const [inn, setInn] = useState('');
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
      await Auth.sendSmsCode(normalizeUzPhone(phone), 'register');
      setStep('code');
    });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setAttempted(true);
    if (passwordProblem(password, confirm) || isDriver === null) return;
    void run(() =>
      registerWithPassword({
        phone: normalizeUzPhone(phone),
        sms_code: code.trim(),
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        password,
        password_confirm: confirm,
        is_driver: isDriver,
        company_inn: isDriver ? undefined : inn.trim(),
      }),
    );
  };

  return (
    <>
      <div className="hero hero-compact">
        <div className="logo">
          <Icon name="truck" size={36} />
        </div>
        <h1 className="page-title">{t('Регистрация')}</h1>
        <p className="muted mb-0">
          {step === 'phone'
            ? t('Мы отправим SMS-код на ваш номер.')
            : t('Код отправлен на {phone}', { phone: normalizeUzPhone(phone) })}
        </p>
      </div>

      {step === 'phone' && (
        <form className="card" onSubmit={sendCode}>
          <PhoneField value={phone} onChange={setPhone} />
          <PasswordError error={error} />
          <button className="btn block" disabled={busy || !isValidUzPhone(phone)}>
            {t('Получить код')}
          </button>
        </form>
      )}

      {step === 'code' && (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            setStep('details');
          }}
        >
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
          <PasswordError error={error} />
          <button className="btn block" disabled={code.length < 4}>
            {t('Далее')}
          </button>
          <button type="button" className="btn ghost block mt-2" disabled={busy} onClick={() => sendCode()}>
            {t('Отправить код ещё раз')}
          </button>
        </form>
      )}

      {step === 'details' && (
        <form className="card" onSubmit={submit}>
          <label className="field">
            <span>{t('Имя')}</span>
            <input className="input" autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
          </label>
          <label className="field">
            <span>{t('Фамилия')}</span>
            <input className="input" autoComplete="family-name" value={lastName} onChange={(e) => setLastName(e.target.value)} />
          </label>
          <div className="role-pick">
            <button
              type="button"
              className={isDriver === false ? 'active' : ''}
              aria-pressed={isDriver === false}
              onClick={() => setIsDriver(false)}
            >
              <Icon name="box" size={28} />
              {t('Клиент')}
              <small>{t('Отправляю грузы')}</small>
            </button>
            <button
              type="button"
              className={isDriver === true ? 'active' : ''}
              aria-pressed={isDriver === true}
              onClick={() => setIsDriver(true)}
            >
              <Icon name="truck" size={28} />
              {t('Водитель')}
              <small>{t('Перевожу грузы')}</small>
            </button>
          </div>
          {isDriver === false && (
            <label className="field">
              <span>{t('ИНН компании (9 цифр)')}</span>
              <input
                className="input"
                inputMode="numeric"
                maxLength={14}
                value={inn}
                onChange={(e) => setInn(e.target.value.replace(/\D/g, ''))}
              />
            </label>
          )}
          <NewPasswordFields
            label={t('Пароль')}
            password={password}
            confirm={confirm}
            onPassword={setPassword}
            onConfirm={setConfirm}
            showProblem={attempted}
          />
          <PasswordError error={error} />
          <button
            className="btn block"
            disabled={busy || !firstName.trim() || isDriver === null || (isDriver === false && inn.length < 9)}
          >
            {t('Зарегистрироваться')}
          </button>
          <button type="button" className="btn ghost block mt-2" onClick={() => setStep('code')}>
            {t('Изменить код')}
          </button>
        </form>
      )}

      <button type="button" className="btn ghost block mt-3" onClick={onBack}>
        {t('Уже есть аккаунт? Войти')}
      </button>
    </>
  );
}
