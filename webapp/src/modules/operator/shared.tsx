import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { OrderStatus } from '../../api/types';
import { ORDER_STATUS, date, fullName, money } from '../../format';
import { t, tMap } from '../../i18n';
import type { OpOrder } from './api';

/** Codes the operator may never set — they belong to the driver flow (backend updater_policy). */
export const FORBIDDEN_STATUS = new Set<OrderStatus>(['completed', 'in_transit', 'in_progress', 'approved_by_client']);
/** Terminal statuses cannot be changed by the operator at all. */
export const TERMINAL_STATUS = new Set<OrderStatus>(['completed', 'cancelled', 'rejected', 'stopped']);
/** Statuses for which the backend accepts location updates (and the driver streams GPS). */
export const TRACKING_STATUS = new Set<OrderStatus>(['approved_by_client', 'in_progress', 'in_transit']);
/** Status codes the operator can choose from, in display order. */
export const SETTABLE_STATUS: OrderStatus[] = ['new', 'pending', 'stopped', 'rejected', 'cancelled'];

export const PAYMENT_STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: t('Ожидает'), tone: 'warning' },
  processing: { label: t('В обработке'), tone: '' },
  completed: { label: t('Оплачен'), tone: 'success' },
  failed: { label: t('Ошибка'), tone: 'danger' },
  cancelled: { label: t('Отменён'), tone: 'muted' },
  refunded: { label: t('Возвращён'), tone: 'muted' },
};

export const PAYMENT_PURPOSE: Record<string, string> = tMap({
  order: 'Оплата заказа',
  balance_top_up: 'Пополнение баланса',
  completion_fee: 'Комиссия за заказ',
});

export const UPDATE_TYPE: Record<string, string> = tMap({
  status: 'Статус',
  location: 'Местоположение',
  payment: 'Оплата',
  other: 'Комплексное',
});

export function StatusBadge({ order }: { order: Pick<OpOrder, 'status'> }) {
  const code = order.status?.code;
  const known = code ? ORDER_STATUS[code] : undefined;
  return <span className={`badge ${known?.tone ?? ''}`}>{known?.label ?? order.status?.name ?? '—'}</span>;
}

export function statusLabel(code: unknown): string {
  if (typeof code !== 'string' || !code) return '—';
  return ORDER_STATUS[code as OrderStatus]?.label ?? code;
}

export function orderRoute(order: OpOrder) {
  const ad = order.advertisement;
  return {
    from: ad?.departure_city?.name ?? ad?.departure_address ?? '—',
    to: ad?.destination_city?.name ?? ad?.destination_address ?? '—',
  };
}

/** Compact order row used by every operator list. */
export function OrderCard({ order, extra }: { order: OpOrder; extra?: ReactNode }) {
  const r = orderRoute(order);
  const alert = order.tracking_summary?.alert_level && order.tracking_summary.alert_message;
  return (
    <Link to={`/orders/${order.id}`} className="card link">
      <div className="row between">
        <b>{t('Заказ №{id}', { id: order.id })}</b>
        <StatusBadge order={order} />
      </div>
      <div className="route" style={{ marginTop: 6 }}>
        {r.from}
        <span className="arrow">→</span>
        {r.to}
      </div>
      <div className="meta">
        <span>{order.driver ? t('Водитель: {name}', { name: fullName(order.driver) }) : t('Водитель не назначен')}</span>
        {order.total_amount != null && <span>{money(order.total_amount, order.advertisement?.currency)}</span>}
        <span>{date(order.updated_at ?? order.created_at, true)}</span>
      </div>
      {alert && (
        <div className={`op-alert ${order.tracking_summary?.alert_level === 'critical' ? 'critical' : ''}`}>
          {order.tracking_summary?.alert_message}
        </div>
      )}
      {extra}
    </Link>
  );
}

export function Tile({ value, label, tone, to }: { value: ReactNode; label: string; tone?: string; to?: string }) {
  const body = (
    <>
      <div className={`op-tile-value ${tone ?? ''}`}>{value}</div>
      <div className="op-tile-label">{label}</div>
    </>
  );
  return to ? (
    <Link to={to} className="card link op-tile">
      {body}
    </Link>
  ) : (
    <div className="card op-tile">{body}</div>
  );
}

/** Horizontal CSS bars: one row per item, width relative to the maximum. */
export function Bars({ items }: { items: { label: string; value: number }[] }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="op-bars">
      {items.map((i) => (
        <div key={i.label} className="op-bar-row">
          <span className="op-bar-label">{i.label}</span>
          <span className="op-bar-track">
            <span className="op-bar-fill" style={{ width: `${(i.value / max) * 100}%` }} />
          </span>
          <span className="op-bar-value">{i.value}</span>
        </div>
      ))}
    </div>
  );
}

/** Vertical CSS column chart (for 24 hours / 7 days). */
export function Columns({ items }: { items: { label: string; value: number; title?: string }[] }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="op-cols">
      {items.map((i, idx) => (
        <div key={idx} className="op-col" title={`${i.title ?? i.label}: ${i.value}`}>
          <span className="op-col-value">{i.value || ''}</span>
          <span className="op-col-slot">
            <span className="op-col-bar" style={{ height: `${Math.max(2, (i.value / max) * 100)}%` }} />
          </span>
          <span className="op-col-label">{i.label}</span>
        </div>
      ))}
    </div>
  );
}

/** Call `fn` every `ms` while the page is visible. */
export function usePoll(fn: () => void, ms: number, enabled = true) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => document.visibilityState === 'visible' && ref.current(), ms);
    return () => clearInterval(id);
  }, [ms, enabled]);
}
