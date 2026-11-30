import { Link, useSearchParams } from 'react-router-dom';
import { BackHeader, Empty, ErrorBox, Spinner, useAsync } from '../../components/ui';
import { date } from '../../format';
import { t } from '../../i18n';
import { Updater, type UpdateLog } from './api';
import { UPDATE_TYPE, statusLabel } from './shared';

const TYPES = ['', 'status', 'location', 'other'] as const;

function coords(v: unknown): string {
  if (!v || typeof v !== 'object') return '—';
  const { lat, lng } = v as { lat?: number | null; lng?: number | null };
  return lat != null && lng != null ? `${Number(lat).toFixed(4)}, ${Number(lng).toFixed(4)}` : '—';
}

/** Human-readable "old → new" for a log entry. */
function change(log: UpdateLog): string {
  const o = log.old_value ?? {};
  const n = log.new_value ?? {};
  switch (log.update_type) {
    case 'status':
      return `${statusLabel(o.status)} → ${statusLabel(n.status)}`;
    case 'location':
      return `${coords(o)} → ${coords(n)}`;
    case 'payment':
      return `${String(o.payment_status ?? '—')} → ${String(n.payment_status ?? '—')}`;
    default: {
      const parts: string[] = [];
      if ('status' in n) parts.push(`${statusLabel(o.status)} → ${statusLabel(n.status)}`);
      if ('location' in n) parts.push(`${coords(o.location)} → ${coords(n.location)}`);
      if ('payment_status' in n) parts.push(`${String(o.payment_status ?? '—')} → ${String(n.payment_status)}`);
      return parts.join('; ') || '—';
    }
  }
}

/** The operator's own update log (GET /updater/logs/ returns only the caller's entries). */
export default function Logs() {
  const [params, setParams] = useSearchParams();
  const type = params.get('type') ?? '';
  const orderId = params.get('order') ?? '';
  const { data, error, loading } = useAsync(
    () => Updater.logs({ update_type: type || undefined, order_id: orderId || undefined }),
    [type, orderId],
  );

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  return (
    <div className="page">
      <BackHeader title={t('Журнал')} />
      {orderId && (
        <div className="notice row between">
          <span>{t('Только заказ №{id}', { id: orderId })}</span>
          <button className="btn ghost" onClick={() => setParam('order', '')}>
            {t('Сбросить')}
          </button>
        </div>
      )}
      <div className="chips">
        {TYPES.map((k) => (
          <button key={k || 'all'} className={`chip ${type === k ? 'active' : ''}`} onClick={() => setParam('type', k)}>
            {k ? UPDATE_TYPE[k] : t('Все')}
          </button>
        ))}
      </div>
      <ErrorBox error={error} />
      {loading ? (
        <Spinner />
      ) : data?.length ? (
        data.map((log) => (
          <div key={log.id} className="card">
            <div className="row between">
              <Link to={`/orders/${log.order?.id}`}>
                <b>{t('Заказ №{id}', { id: log.order?.id ?? '—' })}</b>
              </Link>
              <span className="badge">{UPDATE_TYPE[log.update_type] ?? log.update_type}</span>
            </div>
            <div style={{ marginTop: 6 }}>{change(log)}</div>
            {log.description && <div className="muted small" style={{ marginTop: 4 }}>{log.description}</div>}
            <div className="meta">
              <span>{date(log.created_at, true)}</span>
            </div>
          </div>
        ))
      ) : (
        <Empty>{t('Записей пока нет')}</Empty>
      )}
    </div>
  );
}
