import { useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Me } from '../api/endpoints';
import { ErrorBox, PageHeader, toast, useAsync } from '../components/ui';
import Icon, { type IconName } from '../components/Icon';
import { fullName, money } from '../format';
import { useAuth } from '../auth';
import { confirmDialog } from '../telegram';
import { useUnread } from '../unread';
import { LANGS, lang, setLang, t } from '../i18n';
import * as driverExtras from '../modules/driverExtras';
import * as clientExtras from '../modules/clientExtras';
import * as commonExtras from '../modules/commonExtras';
import type { MarketplaceRole } from '../utils/marketplaceRole';
import { userHasPassword } from './account/logic';
import TrustScoreCard from '../components/TrustScoreCard';
import { useThemePreference } from '../theme/ThemeContext';

/** Leading icon per menu destination (module items included, matched by path). */
const MENU_ICONS: Record<string, IconName> = {
  '/notifications': 'bell',
  '/wallet': 'wallet',
  '/documents': 'shield',
  '/vehicles': 'truck',
  '/reviews': 'star',
  '/earnings': 'chart',
  '/matches': 'target',
  '/lanes': 'route',
  '/saved-searches': 'bookmark',
  '/favorites': 'heart',
  '/news': 'news',
  '/settings/notifications': 'settings',
  '/company': 'users',
  '/subscription': 'crown',
  '/statistics': 'chart',
  '/client-analytics': 'chart',
  '/browse': 'search',
  '/settings/password': 'shield',
  '/invite': 'users',
};

function MenuItem({ to, title, hint, badge }: { to: string; title: string; hint?: ReactNode; badge?: ReactNode }) {
  const icon = MENU_ICONS[to] ?? (to.startsWith('/content/') ? 'file' : 'info');
  return (
    <Link to={to} className="menu-item has-icon">
      <span className="menu-icon">
        <Icon name={icon} size={18} />
      </span>
      <span className="grow">
        <b>{title}</b>
        {hint && <div className="muted small ellipsis">{hint}</div>}
      </span>
      {badge}
      <Icon name="chevronRight" size={18} className="chev" />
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
  const { user, logout, refreshUser, marketplaceRole, canSwitchRole, setMarketplaceRole } = useAuth();
  const navigate = useNavigate();
  const unread = useUnread();
  const { preference: themePreference, cyclePreference } = useThemePreference();
  const role: MarketplaceRole = marketplaceRole === 'driver' ? 'driver' : 'client';
  const themeLabel =
    themePreference === 'dark'
      ? t('Тёмная')
      : themePreference === 'light'
        ? t('Светлая')
        : t('Системная');

  const switchRole = (next: MarketplaceRole) => {
    if (next === role) return;
    setMarketplaceRole(next);
    navigate('/', { replace: true });
  };
  const marketplace = Boolean(user?.is_driver || user?.is_client);
  const balances = useAsync(() => (marketplace ? Me.balances(role) : Promise.resolve(null)), [role, marketplace]);
  const extraMenu = [...driverExtras.menu, ...clientExtras.menu, ...commonExtras.menu].filter(
    (m) => !m.roles || m.roles.includes(role),
  );
  const [inn, setInn] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const avatarRef = useRef<HTMLInputElement>(null);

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

  const uploadAvatar = async (file: File | null) => {
    if (!file) return;
    setBusy(true);
    try {
      await Me.uploadAvatar(file);
      await refreshUser();
      toast(t('Фото обновлено'));
    } catch (e) {
      toast(e instanceof Error ? e.message : t('Не удалось загрузить фото'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <PageHeader title={t('Профиль')} />
      <div className="card row profile-card gap-3">
        <button
          type="button"
          className="avatar lg"
          onClick={() => avatarRef.current?.click()}
          aria-label={t('Сменить фото')}
        >
          {user.telegram_photo_url || user.avatar ? (
            <img src={user.telegram_photo_url || user.avatar || ''} alt="" width={60} height={60} />
          ) : (
            (user.first_name || '?')[0]
          )}
        </button>
        <input
          ref={avatarRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={(e) => uploadAvatar(e.target.files?.[0] ?? null)}
        />
        <div className="grow">
          <span className="profile-name">{fullName(user)}</span>
          <div className="muted small">{user.phone}</div>
          <div className="muted small">
            {user.is_dispatcher
              ? t('Диспетчер')
              : user.is_updater || user.is_operator
                ? t('Оператор')
                : role === 'driver'
                  ? t('Водитель')
                  : t('Клиент')}
            {user.average_rating ? (
              <>
                {' · '}
                <span className="inline-icon">
                  <Icon name="star" size={13} filled />
                  {Number(user.average_rating).toFixed(1)}
                </span>
              </>
            ) : (
              ''
            )}
          </div>
        </div>
      </div>


      {canSwitchRole && (
        <>
          <div className="section-title">{t('Режим')}</div>
          <div className="chips segmented">
            <button className={`chip ${role === 'client' ? 'active' : ''}`} onClick={() => switchRole('client')}>
              {t('Клиент')}
            </button>
            <button className={`chip ${role === 'driver' ? 'active' : ''}`} onClick={() => switchRole('driver')}>
              {t('Водитель')}
            </button>
          </div>
        </>
      )}

      {role === 'client' && user.is_client && (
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
        {role === 'driver' && user.is_driver && (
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
        <MenuItem
          to="/settings/password"
          title={t('Пароль для входа')}
          hint={userHasPassword(user) ? t('Задан') : t('Не задан')}
        />
        {extraMenu.map((m) => (
          <MenuItem key={m.to} to={m.to} title={m.title} hint={m.hint} />
        ))}
      </div>
      </>
      )}

      <div className="section-title">{t('Репутация')}</div>
      <TrustScoreCard trust_score={user.trust_score} trust_tier={user.trust_tier} />

      <div className="section-title">{t('Оформление')}</div>
      <div className="menu">
        <button type="button" className="menu-item has-icon" onClick={cyclePreference}>
          <span className="menu-icon">
            <Icon name="settings" size={18} />
          </span>
          <span className="grow">
            <b>{t('Тема')}</b>
            <div className="muted small">{themeLabel}</div>
          </span>
          <Icon name="chevronRight" size={18} className="chev" />
        </button>
      </div>

      <div className="section-title">{t('Язык')}</div>
      <div className="chips segmented">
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

      <button
        className="btn ghost danger block"
        style={{ marginTop: 20 }}
        onClick={async () => {
          if (await confirmDialog(t('Выйти из аккаунта? Чтобы вернуться, нажмите «Войти через Telegram».'))) logout();
        }}
      >
        <Icon name="logout" size={18} />
        {t('Выйти из аккаунта')}
      </button>
    </div>
  );
}
