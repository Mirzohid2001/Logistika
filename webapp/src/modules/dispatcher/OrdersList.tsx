import { useState } from 'react';
import PeriodFilter, { nextDay, type Period } from '../../components/PeriodFilter';
import { useSearchParams } from 'react-router-dom';
import { Empty, ErrorBox, Spinner, useAsync } from '../../components/ui';
import { t, tMap } from '../../i18n';
import { Dispatcher } from './api';
import { OrderCard, useDebounced } from './common';

const FILTERS = tMap({
  '': 'Все',
  active: 'Активные',
  pending: 'Ждут водителя',
  problematic: 'Проблемные',
  new: 'Новые',
  approved_by_client: 'Подтверждены',
  in_progress: 'На погрузке',
  in_transit: 'В пути',
  completed: 'Выполнены',
  cancelled: 'Отменены',
});

export default function OrdersList() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const [search, setSearch] = useState(params.get('q') ?? '');
  const q = useDebounced(search.trim());

  const [period, setPeriod] = useState<Period>({});
  const orders = useAsync(
    () =>
      Dispatcher.orders({
        status: status || undefined,
        search: q || undefined,
        date_from: period.date_from,
        // The dispatcher API compares date_to with midnight, so pass the next day to include it.
        date_to: period.date_to ? nextDay(period.date_to) : undefined,
      }),
    [status, q, period.date_from, period.date_to],
  );

  const pick = (s: string) => {
    const next = new URLSearchParams(params);
    if (s) next.set('status', s);
    else next.delete('status');
    setParams(next, { replace: true });
  };

  return (
    <div className="page">
      <h1 className="page-title">{t('Заказы')}</h1>
      <input
        className="input"
        type="search"
        placeholder={t('Номер заказа, груз или телефон')}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        style={{ marginBottom: 10 }}
      />
      <div className="chips">
        {Object.entries(FILTERS).map(([key, label]) => (
          <button key={key || 'all'} className={`chip ${status === key ? 'active' : ''}`} onClick={() => pick(key)}>
            {label}
          </button>
        ))}
      </div>
      <PeriodFilter value={period} onChange={setPeriod} />
      <ErrorBox error={orders.error} />
      {orders.loading && !orders.data ? (
        <Spinner />
      ) : orders.data?.length ? (
        <>
          <div className="muted small" style={{ margin: '0 4px 8px' }}>
            {t('Найдено: {n}', { n: orders.data.length })}
          </div>
          {orders.data.map((o) => (
            <OrderCard key={o.id} order={o} />
          ))}
        </>
      ) : (
        <Empty>{t('Заказов не найдено')}</Empty>
      )}
    </div>
  );
}
