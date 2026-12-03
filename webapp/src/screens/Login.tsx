import { useState, type FormEvent } from 'react';
import { useAuth, wasLoggedOut } from '../auth';
import { ErrorBox } from '../components/ui';
import Icon from '../components/Icon';
import { insideTelegram, requestContact } from '../telegram';
import { t, tMap } from '../i18n';
import { ApiError } from '../api/client';

/** Steps of the sign-up flow, not errors: the screen itself reacts to them. */
const FLOW_CODES = new Set(['phone_required', 'account_not_found']);

const TELEGRAM_ERRORS: Record<string, string> = tMap({
  init_data_missing: 'Откройте приложение через бота в Telegram.',
  init_data_invalid: 'Не удалось проверить данные Telegram. Закройте и снова откройте приложение.',
  init_data_expired: 'Сессия Telegram устарела. Закройте и снова откройте приложение.',
  contact_mismatch: 'Можно поделиться только своим номером телефона.',
  phone_invalid: 'Нужен узбекский номер телефона (+998).',
  phone_not_shared: 'Без номера телефона вход невозможен.',
  phone_already_linked: 'Этот номер уже привязан к другому аккаунту Telegram.',
  account_blocked: 'Аккаунт заблокирован. Обратитесь в поддержку.',
  company_inn_invalid: 'ИНН должен состоять из 9 цифр.',
  company_inn_registered: 'Аккаунт с этим ИНН уже существует. Войдите в него.',
  telegram_webapp_unavailable: 'Вход через Telegram временно недоступен.',
});

/** Error box for the Telegram flow: hides flow codes and translates known ones. */
export function TgError({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.code) {
    if (FLOW_CODES.has(error.code)) return null;
    const known = TELEGRAM_ERRORS[error.code];
    if (known) return <ErrorBox error={new Error(known)} />;
  }
  return <ErrorBox error={error} />;
}

const DEMO = [
  { label: t('Клиент'), phone: '+998901000101' },
  { label: t('Водитель'), phone: '+998901000102' },
];

/** Bot username for the "open in Telegram" link (VITE_TELEGRAM_BOT, without @). */
const BOT = ((import.meta.env.VITE_TELEGRAM_BOT as string | undefined) || 'logivo_bot').replace(/^@/, '');

export default function Login() {
  // Same rule as the mobile app: sign-in is Telegram-only; the password form exists for local dev.
  return (
    <div className="page">
      {insideTelegram ? <TelegramOnboarding /> : import.meta.env.DEV ? <PasswordLogin /> : <OpenInTelegram />}
    </div>
  );
}

/** Production page opened outside Telegram: point to the bot. */
export function OpenInTelegram() {
  return (
    <>
      <Hero subtitle={t('Вход только через Telegram. Откройте приложение в боте.')} />
      <a className="btn block" href={`https://t.me/${BOT}`} target="_blank" rel="noreferrer">
        {t('Открыть @{bot}', { bot: BOT })}
      </a>
    </>
  );
}

function Hero({ subtitle }: { subtitle: string }) {
  return (
    <div className="hero hero-compact">
      <div className="logo">
        <Icon name="truck" size={36} />
      </div>
      <h1 className="page-title">Logivo</h1>
      <p className="muted mb-0">{subtitle}</p>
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
      if (!contact) throw new Error(t('Без номера телефона вход невозможен.'));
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
        <Hero subtitle={t('Новый аккаунт. Кто вы?')} />
        <div className="role-pick">
          <button className={isDriver === false ? 'active' : ''} aria-pressed={isDriver === false} onClick={() => setIsDriver(false)}>
            <Icon name="box" size={28} />
            {t('Клиент')}
            <small>{t('Отправляю грузы')}</small>
          </button>
          <button className={isDriver === true ? 'active' : ''} aria-pressed={isDriver === true} onClick={() => setIsDriver(true)}>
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
        <TgError error={localError} />
        <button
          className="btn block"
          disabled={busy || isDriver === null || (isDriver === false && inn.length < 9)}
          onClick={register}
        >
          {t('Зарегистрироваться')}
        </button>
      </>
    );
  }

  const needsPhone = telegramCode === 'phone_required';
  return (
    <>
      <Hero subtitle={t('Грузоперевозки по Узбекистану прямо в Telegram')} />
      {needsPhone ? (
        <>
          <p className="muted" style={{ textAlign: 'center', margin: '0 8px 16px' }}>
            {t('Поделитесь номером телефона (+998), чтобы войти или создать аккаунт.')}
          </p>
          <TgError error={localError} />
          <button className="btn block" disabled={busy} onClick={sharePhone}>
            <Icon name="phone" size={18} />
            {t('Поделиться номером')}
          </button>
        </>
      ) : (
        <>
          {wasLoggedOut() && !localError && !telegramError && (
            <p className="muted" style={{ textAlign: 'center' }}>
              {t('Вы вышли из аккаунта.')}
            </p>
          )}
          <TgError error={localError ?? telegramError} />
          <button className="btn block" disabled={busy} onClick={() => run(() => loginWithTelegram())}>
            {t('Войти через Telegram')}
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
      <Hero subtitle={t('Откройте приложение через бота в Telegram или войдите по паролю')} />
      <form onSubmit={submit} className="card">
        <label className="field">
          <span>{t('Телефон')}</span>
          <input className="input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        <label className="field">
          <span>{t('Пароль')}</span>
          <input
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <ErrorBox error={error} />
        <button className="btn block" disabled={busy || !password} style={{ marginTop: 4 }}>
          {t('Войти')}
        </button>
      </form>
      {import.meta.env.DEV && (
        <>
          <div className="section-title">{t('Демо-аккаунты (только локально)')}</div>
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
