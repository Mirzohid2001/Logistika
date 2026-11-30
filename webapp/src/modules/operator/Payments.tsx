import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BackHeader, Empty, ErrorBox, Spinner, useAsync } from '../../components/ui';
import { date, money, paymentMethodLabel } from '../../format';
import { t } from '../../i18n';
import { Updater } from './api';
import { PAYMENT_PURPOSE, PAYMENT_STATUS } from './shared';

const FILTERS = ['all', 'pending', 'completed', 'failed'] as const;
type Filter = (typeof FILTERS)[number];

/** Read-only: order payments are settled between driver and client, the operator only watches. */
export default function Payments() {
  const { data, error, loading } = useAsync(() => Updater.paymentMonitoring(), []);
  const [filter, setFilter] = useState<Filter>('all');

  const list = useMemo(
    () =>
      (data ?? []).filter((p) =>
        filter === 'all' ? true : filter === 'pending' ? ['pending', 'processing'].includes(p.payment_status) : p.payment_status === filter,
      ),
    [data, filter],
  );

  const totals = useMemo(() => {
    const out: Record<string, number> = {};
    for (const p of data ?? []) {
      if (p.payment_status !== 'completed') continue;
      out[p.currency] = (out[p.currency] ?? 0) + Number(p.amount || 0);
    }
    return out;
  }, [data]);

  const labels: Record<Filter, string> = {
    all: t('Все'),
    pending: t('Ожидают'),
    completed: t('Оплачены'),
    failed: t('Ошибки'),
  };

  return (
    <div className="page">
      <BackHeader title={t('Платежи')} />
      <ErrorBox error={error} />
      {loading && !data ? (
        <Spinner />
      ) : (
        <>
          {data && data.length > 0 && (
            <div className="op-grid">
              <div className="card op-tile">
                <div className="op-tile-value">{data.length}</div>
                <div className="op-tile-label">{t('Последних платежей')}</div>
              </div>
              <div className="card op-tile">
                <div className="op-tile-value success op-tile-money">
                  {Object.keys(totals).length
                    ? Object.entries(totals).map(([cur, sum]) => <div key={cur}>{money(sum, cur)}</div>)
                    : '—'}
                </div>
                <div className="op-tile-label">{t('Оплачено')}</div>
              </div>
            </div>
          )}
          <div className="chips" style={{ marginTop: 12 }}>
            {FILTERS.map((f) => (
              <button key={f} className={`chip ${filter === f ? 'active' : ''}`} onClick={() => setFilter(f)}>
                {labels[f]}
              </button>
            ))}
          </div>
          {list.length ? (
            list.map((p) => {
              const st = PAYMENT_STATUS[p.payment_status];
              return (
                <div key={p.id} className="card">
                  <div className="row between">
                    <span className="price">{money(p.amount, p.currency)}</span>
                    <span className={`badge ${st?.tone ?? ''}`}>{st?.label ?? p.payment_status}</span>
                  </div>
                  <div className="meta">
                    <span>{PAYMENT_PURPOSE[p.purpose] ?? p.purpose}</span>
                    {p.order != null && <Link to={`/orders/${p.order}`}>{t('Заказ №{id}', { id: p.order })}</Link>}
                    <span>{paymentMethodLabel(p.payment_method)}</span>
                    <span>{date(p.paid_at ?? p.created_at, true)}</span>
                  </div>
                  {p.is_refunded && <div className="muted small" style={{ marginTop: 6 }}>{t('Возврат: {amount}', { amount: money(p.refund_amount, p.currency) })}</div>}
                </div>
              );
            })
          ) : (
            <Empty>{t('Платежей нет')}</Empty>
          )}
          <p className="muted small" style={{ margin: '14px 4px' }}>
            {t('Оплата заказа проходит между водителем и клиентом — оператор только наблюдает за платежами.')}
          </p>
        </>
      )}
    </div>
  );
}
