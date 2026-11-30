import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Me } from '../api/endpoints';
import { ErrorBox, toast, useAsync } from '../components/ui';
import { fullName, money } from '../format';
import { useAuth } from '../auth';
import { insideTelegram } from '../telegram';
import { useUnread } from '../unread';
import { LANGS, lang, setLang, t } from '../i18n';
import * as driverExtras from '../modules/driverExtras';
import * as commonExtras from '../modules/commonExtras';

function MenuItem({ to, title, hint, badge }: { to: string; title: string; hint?: ReactNode; badge?: ReactNode }) {
  return (
    <Link to={to} className="menu-item">
      <span className="grow">
        <b>{title}</b>
        {hint && <div className="muted small">{hint}</div>}
      </span>
      {badge}
      <span className="muted">›</span>
    </Link>
  );
}

const VERIFICATION: Record<string, { label: string; tone: string }> = {
  not_submitted: { label: t('Документы не загружены'), tone: 'warning' },
  pending: { label: t('На проверке'), tone: 'warning' },
  approved: { label: t('Проверен'), tone: 'success' },
  rejected: { label: t('Отклонено'), tone: 'danger' },
};

export default function Profile() {
  const { user, logout, refreshUser } = useAuth();
  const unread = useUnread();
  const role = user?.is_driver ? 'driver' : 'client';
  // Dispatcher/operator reuse this screen for language and logout only.
  const marketplace = Boolean(user?.is_driver || user?.is_client);
  const balances = useAsync(() => (marketplace ? Me.balances(role) : Promise.resolve(null)), [role, marketplace]);
  const extraMenu = [...driverExtras.menu, ...commonExtras.menu].filter((m) => !m.roles || m.roles.includes(role));
  const [inn, setInn] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  if (!user) return null;
  const verification = VERIFICATION[user.verification_status];

  const saveInn = async () => {
    setBusy(true);
    setError(null);
    try {
      await Me.update({ company_inn: inn });
      await refreshUser();
      toast(t('ИНН сохранён'));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <h1 className="page-title">{t('Профиль')}</h1>
      <div className="card row">
        {user.telegram_photo_url || user.avatar ? (
          <img
            src={user.telegram_photo_url || user.avatar || ''}
            alt=""
            width={52}
            height={52}
            style={{ borderRadius: '50%', objectFit: 'cover' }}
          />
        ) : (
          <div className="hero" style={{ padding: 0 }}>
            <div className="logo" style={{ width: 52, height: 52, margin: 0, fontSize: 22 }}>
              {(user.first_name || '?')[0]}
            </div>
          </div>
        )}
        <div className="grow">
          <b>{fullName(user)}</b>
          <div className="muted small">{user.phone}</div>
          <div className="muted small">
            {user.is_dispatcher
              ? t('Диспетчер')
              : user.is_updater || user.is_operator
                ? t('Оператор')
                : user.is_driver
                  ? t('Водитель')
                  : t('Клиент')}
            {user.average_rating ? ` · ★ ${Number(user.average_rating).toFixed(1)}` : ''}
          </div>
        </div>
      </div>

      {user.is_client && (
        <>
          <div className="section-title">{t('Компания')}</div>
          <div className="card">
            {user.company_inn ? (
              <dl className="kv">
                <dt>{t('ИНН')}</dt>
                <dd>{user.company_inn}</dd>
              </dl>
            ) : (
              <>
                <label className="field">
                  <span>{t('ИНН компании (9 цифр)')}</span>
                  <input
                    className="input"
                    inputMode="numeric"
                    value={inn}
                    onChange={(e) => setInn(e.target.value.replace(/\D/g, ''))}
                  />
                </label>
                <ErrorBox error={error} />
                <button className="btn block" disabled={busy || inn.length < 9} onClick={saveInn}>
                  {t('Сохранить')}
                </button>
              </>
            )}
          </div>
        </>
      )}

      {marketplace && (
      <>
      <div className="section-title">{t('Аккаунт')}</div>
      <div className="menu">
        <MenuItem
          to="/notifications"
          title={t('Уведомления')}
          badge={unread.notifications > 0 ? <span className="counter">{unread.notifications}</span> : null}
        />
        <MenuItem
          to="/wallet"
          title={t('Баланс и платежи')}
          hint={
            balances.loading
              ? t('Загрузка…')
              : (balances.data?.balances ?? [])
                  .map((b) =>
                    t(b.type === 'order' ? 'Заказы: {amount}' : 'Комиссия: {amount}', {
                      amount: money(b.available, b.base_currency),
                    }),
                  )
                  .join(' · ') || undefined
          }
        />
        {user.is_driver && (
          <>
            <MenuItem
              to="/documents"
              title={t('Документы')}
              badge={verification ? <span className={`badge ${verification.tone}`}>{verification.label}</span> : null}
            />
            <MenuItem to="/vehicles" title={t('Мои машины')} />
          </>
        )}
        <MenuItem
          to="/reviews"
          title={t('Отзывы и жалобы')}
          hint={
            user.total_ratings
              ? t('★ {rating} · {count} оценок', {
                  rating: Number(user.average_rating).toFixed(1),
                  count: user.total_ratings,
                })
              : undefined
          }
        />
        {extraMenu.map((m) => (
          <MenuItem key={m.to} to={m.to} title={m.title} hint={m.hint} />
        ))}
      </div>
      </>
      )}

      <div className="section-title">{t('Язык')}</div>
      <div className="chips">
        {LANGS.map((l) => (
          <button
            key={l.id}
            className={`chip ${lang === l.id ? 'active' : ''}`}
            aria-pressed={lang === l.id}
            onClick={() => setLang(l.id)}
          >
            {l.label}
          </button>
        ))}
      </div>

      {!insideTelegram && (
        <button className="btn ghost block" style={{ marginTop: 20 }} onClick={logout}>
          {t('Выйти')}
        </button>
      )}
    </div>
  );
}
