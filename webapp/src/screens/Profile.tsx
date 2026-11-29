import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Me } from '../api/endpoints';
import { ErrorBox, toast, useAsync } from '../components/ui';
import { fullName, money } from '../format';
import { useAuth } from '../auth';
import { insideTelegram } from '../telegram';
import { useUnread } from '../unread';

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
  not_submitted: { label: 'Документы не загружены', tone: 'warning' },
  pending: { label: 'На проверке', tone: 'warning' },
  approved: { label: 'Проверен', tone: 'success' },
  rejected: { label: 'Отклонено', tone: 'danger' },
};

export default function Profile() {
  const { user, logout, refreshUser } = useAuth();
  const unread = useUnread();
  const role = user?.is_driver ? 'driver' : 'client';
  const balances = useAsync(() => Me.balances(role), [role]);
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
      toast('ИНН сохранён');
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <h1 className="page-title">Профиль</h1>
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
            {user.is_driver ? 'Водитель' : 'Клиент'}
            {user.average_rating ? ` · ★ ${Number(user.average_rating).toFixed(1)}` : ''}
          </div>
        </div>
      </div>

      {user.is_client && (
        <>
          <div className="section-title">Компания</div>
          <div className="card">
            {user.company_inn ? (
              <dl className="kv">
                <dt>ИНН</dt>
                <dd>{user.company_inn}</dd>
              </dl>
            ) : (
              <>
                <label className="field">
                  <span>ИНН компании (9 цифр)</span>
                  <input
                    className="input"
                    inputMode="numeric"
                    value={inn}
                    onChange={(e) => setInn(e.target.value.replace(/\D/g, ''))}
                  />
                </label>
                <ErrorBox error={error} />
                <button className="btn block" disabled={busy || inn.length < 9} onClick={saveInn}>
                  Сохранить
                </button>
              </>
            )}
          </div>
        </>
      )}

      <div className="section-title">Аккаунт</div>
      <div className="menu">
        <MenuItem
          to="/notifications"
          title="Уведомления"
          badge={unread.notifications > 0 ? <span className="counter">{unread.notifications}</span> : null}
        />
        <MenuItem
          to="/wallet"
          title="Баланс и платежи"
          hint={
            balances.loading
              ? 'Загрузка…'
              : (balances.data?.balances ?? [])
                  .map((b) => `${b.type === 'order' ? 'Заказы' : 'Комиссия'}: ${money(b.available, b.base_currency)}`)
                  .join(' · ') || undefined
          }
        />
        {user.is_driver && (
          <>
            <MenuItem
              to="/documents"
              title="Документы"
              badge={verification ? <span className={`badge ${verification.tone}`}>{verification.label}</span> : null}
            />
            <MenuItem to="/vehicles" title="Мои машины" />
          </>
        )}
        <MenuItem
          to="/reviews"
          title="Отзывы и жалобы"
          hint={user.total_ratings ? `★ ${Number(user.average_rating).toFixed(1)} · ${user.total_ratings} оценок` : undefined}
        />
      </div>

      {!insideTelegram && (
        <button className="btn ghost block" style={{ marginTop: 20 }} onClick={logout}>
          Выйти
        </button>
      )}
    </div>
  );
}
