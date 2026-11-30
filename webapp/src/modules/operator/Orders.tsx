import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Empty, ErrorBox, Spinner, useAsync } from '../../components/ui';
import { t } from '../../i18n';
import { Updater, type OpOrder } from './api';
import { OrderCard, orderRoute, usePoll } from './shared';

type Tab = 'active' | 'pending';

function matches(order: OpOrder, q: string) {
  if (!q) return true;
  const r = orderRoute(order);
  const hay = [
    String(order.id),
    r.from,
    r.to,
    order.advertisement?.title,
    order.driver?.first_name,
    order.driver?.last_name,
    order.driver?.phone,
    order.client?.first_name,
    order.client?.last_name,
    order.client?.phone,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return hay.includes(q.toLowerCase());
}

/** Active tracking (orders on the road with GPS) and pending updates (all open orders). */
export default function Orders() {
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'pending' ? 'pending' : 'active';
  const [q, setQ] = useState('');
  const { data, error, loading, setData } = useAsync(
    () => (tab === 'active' ? Updater.activeTracking() : Updater.pendingUpdates()),
    [tab],
  );

  usePoll(
    () => {
      Updater.activeTracking().then(setData).catch(() => undefined);
    },
    30_000,
    tab === 'active',
  );

  const list = useMemo(() => (data ?? []).filter((o) => matches(o, q.trim())), [data, q]);

  return (
    <div className="page">
      <h1 className="page-title">{t('Заказы')}</h1>
      <div className="chips">
        <button className={`chip ${tab === 'active' ? 'active' : ''}`} onClick={() => setParams({}, { replace: true })}>
          {t('Активное отслеживание')}
        </button>
        <button
          className={`chip ${tab === 'pending' ? 'active' : ''}`}
          onClick={() => setParams({ tab: 'pending' }, { replace: true })}
        >
          {t('Ожидают обновления')}
        </button>
      </div>
      <input
        className="input"
        style={{ marginBottom: 12 }}
        type="search"
        placeholder={t('Поиск: номер, город, водитель')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <ErrorBox error={error} />
      {loading && !data ? (
        <Spinner />
      ) : list.length ? (
        <>
          <div className="muted small" style={{ margin: '0 4px 8px' }}>
            {tab === 'pending'
              ? t('Показаны последние {n} незавершённых заказов', { n: list.length })
              : t('В пути с геолокацией: {n}', { n: list.length })}
          </div>
          {list.map((o) => (
            <OrderCard key={o.id} order={o} />
          ))}
        </>
      ) : (
        <Empty>{q ? t('Ничего не найдено') : tab === 'active' ? t('Сейчас нет заказов в пути') : t('Нет незавершённых заказов')}</Empty>
      )}
    </div>
  );
}
