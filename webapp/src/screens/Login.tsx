import { useEffect, useState, type FormEvent } from 'react';
import { useAuth, wasLoggedOut } from '../auth';
import { ErrorBox } from '../components/ui';
import Icon from '../components/Icon';
import { insideTelegram, requestContact } from '../telegram';
import { t, tMap } from '../i18n';
import { ApiError } from '../api/client';
import { Auth, type AuthMethods } from '../api/endpoints';
import { isValidUzPhone, loginPlan, normalizeUzPhone, type LoginPlan } from './account/logic';
import { PasswordError, PhoneField } from './account/PasswordFields';
import SmsRegister from './account/SmsRegister';
import SmsReset from './account/SmsReset';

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
  return <LoginScreen inTelegram={insideTelegram} dev={import.meta.env.DEV} />;
}

let methodsCache: Promise<AuthMethods | null> | null = null;

/** GET /auth/methods/ once per page load; null when the server does not answer. */
function useAuthMethods(): AuthMethods | null {
  const [methods, setMethods] = useState<AuthMethods | null>(null);
  useEffect(() => {
    let alive = true;
    methodsCache ??= Auth.methods().catch(() => {
      methodsCache = null; // try again on the next mount
      return null;
    });
    methodsCache.then((m) => alive && setMethods(m));
    return () => {
      alive = false;
    };
  }, []);
  return methods;
}

type View = 'main' | 'password' | 'register' | 'reset';

/**
 * Inside Telegram: Telegram onboarding first, password form behind "Войти по паролю".
 * Outside Telegram (production too): phone + password form. See loginPlan().
 */
export function LoginScreen({ inTelegram, dev }: { inTelegram: boolean; dev: boolean }) {
  const methods = useAuthMethods();
  const plan = loginPlan({ insideTelegram: inTelegram, dev }, methods);
  const [view, setView] = useState<View>('main');
  const [notice, setNotice] = useState<string | null>(null);
  const [phone, setPhone] = useState('+998');

  if (view === 'register' && plan.smsRegistration) {
    return (
      <div className="page">
        <SmsRegister initialPhone={phone} onBack={() => setView(plan.primary === 'telegram' ? 'password' : 'main')} />
      </div>
    );
  }
  if (view === 'reset' && plan.smsReset) {
    return (
      <div className="page">
        <SmsReset
          initialPhone={phone}
          onBack={() => setView(plan.primary === 'telegram' ? 'password' : 'main')}
          onDone={(p) => {
            setPhone(p);
            setNotice(t('Пароль обновлён. Войдите с новым паролем.'));
            setView(plan.primary === 'telegram' ? 'password' : 'main');
          }}
        />
      </div>
    );
  }

  const showPassword = plan.primary === 'password' || view === 'password';
  return (
    <div className="page">
      {showPassword ? (
        <PasswordLogin
          plan={plan}
          phone={phone}
          onPhone={setPhone}
          notice={notice}
          onRegister={() => setView('register')}
          onReset={() => setView('reset')}
          onTelegram={plan.passwordBehindToggle ? () => setView('main') : undefined}
        />
      ) : (
        <>
          <TelegramOnboarding />
          <button type="button" className="btn ghost block mt-3" onClick={() => setView('password')}>
            {t('Войти по паролю')}
          </button>
        </>
      )}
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

/** Phone + password sign-in (works in production; demo buttons only in local dev). */
function PasswordLogin({
  plan,
  phone,
  onPhone,
  notice,
  onRegister,
  onReset,
  onTelegram,
}: {
  plan: LoginPlan;
  phone: string;
  onPhone: (v: string) => void;
  notice: string | null;
  onRegister: () => void;
  onReset: () => void;
  /** Inside Telegram: back to the Telegram sign-in. */
  onTelegram?: () => void;
}) {
  const { loginWithPassword } = useAuth();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = async (e?: FormEvent, override?: { phone: string; password: string }) => {
    e?.preventDefault();
    const target = override?.phone ?? phone;
    if (!override && !isValidUzPhone(target)) {
      setError(new Error(t('Нужен узбекский номер телефона (+998).')));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await loginWithPassword(normalizeUzPhone(target), override?.password ?? password);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Hero subtitle={t('Войдите по номеру телефона и паролю')} />
      {notice && <div className="notice mb-3">{notice}</div>}
      <form onSubmit={submit} className="card" aria-label={t('Вход по паролю')}>
        <PhoneField value={phone} onChange={onPhone} />
        <label className="field">
          <span>{t('Пароль')}</span>
          <input
            className="input"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <PasswordError error={error} />
        <button className="btn block" disabled={busy || !password} style={{ marginTop: 4 }}>
          {t('Войти')}
        </button>
        {plan.smsReset ? (
          <button type="button" className="btn ghost block mt-2" onClick={onReset}>
            {t('Забыли пароль?')}
          </button>
        ) : (
          <p className="muted small mb-0 mt-3" style={{ textAlign: 'center' }}>
            {t('Забыли пароль? Откройте бота и задайте новый пароль в профиле')}
          </p>
        )}
      </form>
      {plan.smsRegistration && (
        <button type="button" className="btn secondary block mt-3" onClick={onRegister}>
          {t('Регистрация')}
        </button>
      )}
      {onTelegram ? (
        <button type="button" className="btn ghost block mt-3" onClick={onTelegram}>
          {t('Войти через Telegram')}
        </button>
      ) : (
        plan.openInTelegram && (
          <a className="btn ghost block mt-3" href={`https://t.me/${BOT}`} target="_blank" rel="noreferrer">
            {t('Открыть в Telegram')}
          </a>
        )
      )}
      {plan.demoAccounts && (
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
