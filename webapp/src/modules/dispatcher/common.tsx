import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ORDER_STATUS, date, fullName, money, route } from '../../format';
import { t } from '../../i18n';
import type { DOrder, StaffUser } from './api';

export function StatusBadge({ code, name }: { code: string; name?: string }) {
  const s = ORDER_STATUS[code as keyof typeof ORDER_STATUS];
  return <span className={`badge ${s?.tone ?? ''}`}>{s?.label ?? name ?? code}</span>;
}

/** Order row used by every list (orders, driver orders, client orders). */
export function OrderCard({ order }: { order: DOrder }) {
  const r = route(order.advertisement);
  return (
    <Link to={`/orders/${order.id}`} className="card link">
      <div className="row between">
        <span className="muted small">{t('Заказ №{id}', { id: order.id })}</span>
        <StatusBadge code={order.status.code} name={order.status.name} />
      </div>
      <div className="route" style={{ marginTop: 6 }}>
        {r.from}
        <span className="arrow">→</span>
        {r.to}
      </div>
      <div className="ellipsis small" style={{ marginTop: 2 }}>
        {order.advertisement.title}
      </div>
      <div className="meta">
        <span>{money(order.total_amount ?? order.advertisement.proposed_cost, order.advertisement.currency)}</span>
        <span>
          {t('Водитель')}: {order.driver ? fullName(order.driver) : <span className="warn-text">{t('не назначен')}</span>}
        </span>
        <span>{date(order.created_at, true)}</span>
      </div>
    </Link>
  );
}

export function Initial({ user }: { user: Pick<StaffUser, 'first_name' | 'last_name'> }) {
  return <div className="avatar">{(user.first_name || user.last_name || '?')[0].toUpperCase()}</div>;
}

/** Person row for drivers/clients lists. */
export function PersonCard({ user, to, aside }: { user: StaffUser; to: string; aside?: ReactNode }) {
  return (
    <Link to={to} className="card link row">
      <Initial user={user} />
      <div className="grow">
        <b className="ellipsis" style={{ display: 'block' }}>
          {fullName(user)}
        </b>
        <div className="muted small">{user.phone}</div>
      </div>
      {aside}
      <span className="muted">›</span>
    </Link>
  );
}

export function rating(user: Pick<StaffUser, 'average_rating' | 'total_ratings'>) {
  const v = Number(user.average_rating || 0);
  return user.total_ratings ? `★ ${v.toFixed(1)} (${user.total_ratings})` : t('нет оценок');
}

export function Stat({ value, label, tone, to }: { value: ReactNode; label: string; tone?: string; to?: string }) {
  const body = (
    <>
      <div className={`dsp-stat-value ${tone ?? ''}`}>{value}</div>
      <div className="dsp-stat-label">{label}</div>
    </>
  );
  return to ? (
    <Link to={to} className="card link dsp-stat">
      {body}
    </Link>
  ) : (
    <div className="card dsp-stat">{body}</div>
  );
}

/** Horizontal CSS bars: label, bar, value. */
export function Bars({ items }: { items: { key: string; label: string; value: number; tone?: string }[] }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="dsp-bars">
      {items.map((i) => (
        <div key={i.key} className="dsp-bar-row">
          <span className="dsp-bar-label ellipsis">{i.label}</span>
          <span className="dsp-bar-track">
            <span className={`dsp-bar-fill ${i.tone ?? ''}`} style={{ width: `${(i.value / max) * 100}%` }} />
          </span>
          <b className="dsp-bar-value">{i.value}</b>
        </div>
      ))}
    </div>
  );
}

/** Vertical mini histogram (daily / hourly). */
export function Columns({ items }: { items: { key: string; label: string; value: number }[] }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="dsp-cols" role="img">
      {items.map((i) => (
        <span key={i.key} className="dsp-col" title={`${i.label}: ${i.value}`}>
          <span className="dsp-col-fill" style={{ height: `${Math.max(i.value ? 6 : 0, (i.value / max) * 100)}%` }} />
        </span>
      ))}
    </div>
  );
}

export function useDebounced<T>(value: T, ms = 350): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

export function matches(user: StaffUser, q: string) {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return [user.first_name, user.last_name, user.phone, String(user.id)].some((x) => x?.toLowerCase().includes(s));
}
