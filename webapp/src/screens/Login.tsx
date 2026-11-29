import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth';
import { ErrorBox } from '../components/ui';
import { insideTelegram, requestContact } from '../telegram';

const DEMO = [
  { label: 'Клиент', phone: '+998901000101' },
  { label: 'Водитель', phone: '+998901000102' },
];

export default function Login() {
  return <div className="page">{insideTelegram ? <TelegramOnboarding /> : <PasswordLogin />}</div>;
}

function Hero({ subtitle }: { subtitle: string }) {
  return (
    <div className="hero">
      <div className="logo">L</div>
      <h1 className="page-title" style={{ margin: 0 }}>
        Logistika
      </h1>
      <p className="muted">{subtitle}</p>
    </div>
  );
}

/** Inside Telegram: share phone → (if new) choose role → done. */
function TelegramOnboarding() {
  const { telegramCode, telegramError, loginWithTelegram } = useAuth();
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<unknown>(null);
  const [isDriver, setIsDriver] = useState<boolean | null>(null);
  const [inn, setInn] = useState('');

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setLocalError(null);
    try {
      await fn();
    } catch (e) {
      setLocalError(e);
    } finally {
      setBusy(false);
    }
  };

  const sharePhone = () =>
    run(async () => {
      const contact = await requestContact();
      if (!contact) throw new Error('Без номера телефона вход невозможен.');
      await loginWithTelegram({ contact });
    });

  const register = () =>
    run(() =>
      loginWithTelegram({
        mode: 'register',
        is_driver: Boolean(isDriver),
        company_inn: isDriver ? undefined : inn.trim(),
      }),
    );

  if (telegramCode === 'account_not_found' || (telegramCode && telegramCode.startsWith('company_inn'))) {
    return (
      <>
        <Hero subtitle="Новый аккаунт. Кто вы?" />
        <div className="role-pick">
          <button className={isDriver === false ? 'active' : ''} onClick={() => setIsDriver(false)}>
            Клиент
            <small>Отправляю грузы</small>
          </button>
          <button className={isDriver === true ? 'active' : ''} onClick={() => setIsDriver(true)}>
            Водитель
            <small>Перевожу грузы</small>
          </button>
        </div>
        {isDriver === false && (
          <label className="field">
            <span>ИНН компании (9 цифр)</span>
            <input
              className="input"
              inputMode="numeric"
              maxLength={14}
              value={inn}
              onChange={(e) => setInn(e.target.value.replace(/\D/g, ''))}
            />
          </label>
        )}
        <ErrorBox error={localError ?? (telegramCode !== 'account_not_found' ? telegramError : null)} />
        <button
          className="btn block"
          disabled={busy || isDriver === null || (isDriver === false && inn.length < 9)}
          onClick={register}
        >
          Зарегистрироваться
        </button>
      </>
    );
  }

  const needsPhone = telegramCode === 'phone_required';
  return (
    <>
      <Hero subtitle="Грузоперевозки по Узбекистану прямо в Telegram" />
      {needsPhone ? (
        <>
          <p className="muted" style={{ textAlign: 'center' }}>
            Поделитесь номером телефона (+998), чтобы войти или создать аккаунт.
          </p>
          <ErrorBox error={localError} />
          <button className="btn block" disabled={busy} onClick={sharePhone}>
            Поделиться номером
          </button>
        </>
      ) : (
        <>
          <ErrorBox error={localError ?? telegramError} />
          <button className="btn block" disabled={busy} onClick={() => run(() => loginWithTelegram())}>
            Войти через Telegram
          </button>
        </>
      )}
    </>
  );
}

/** Outside Telegram (local dev / desktop browser): legacy phone + password login. */
function PasswordLogin() {
  const { loginWithPassword } = useAuth();
  const [phone, setPhone] = useState('+998');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = async (e?: FormEvent, override?: { phone: string; password: string }) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await loginWithPassword(override?.phone ?? phone, override?.password ?? password);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Hero subtitle="Откройте приложение через бота в Telegram или войдите по паролю" />
      <form onSubmit={submit} className="card">
        <label className="field">
          <span>Телефон</span>
          <input className="input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        <label className="field">
          <span>Пароль</span>
          <input
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <ErrorBox error={error} />
        <button className="btn block" disabled={busy || !password}>
          Войти
        </button>
      </form>
      {import.meta.env.DEV && (
        <>
          <div className="section-title">Демо-аккаунты (только локально)</div>
          <div className="btn-row">
            {DEMO.map((d) => (
              <button
                key={d.phone}
                className="btn secondary"
                disabled={busy}
                onClick={() => submit(undefined, { phone: d.phone, password: 'demo12345' })}
              >
                {d.label}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}
