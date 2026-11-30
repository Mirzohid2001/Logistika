import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Orders as OrdersApi } from '../api/endpoints';
import { RouteLine } from '../components/AdCard';
import PeriodFilter, { type Period } from '../components/PeriodFilter';
import { Empty, ErrorBox, PageHeader, SkeletonList, useAsync } from '../components/ui';
import { ORDER_STATUS, date, fullName, money } from '../format';
import { useAuth } from '../auth';
import { t } from '../i18n';

export default function Orders() {
  const { user } = useAuth();
  const [tab, setTab] = useState<'active' | 'history'>('active');
  const [period, setPeriod] = useState<Period>({});
  const { data, error, loading } = useAsync(
    () => OrdersApi.list(tab, period),
    [tab, period.date_from, period.date_to],
  );
  const list = data?.results ?? [];

  return (
    <div className="page">
      <PageHeader title={t('Заказы')} />
      <div className="chips segmented">
        <button className={`chip ${tab === 'active' ? 'active' : ''}`} onClick={() => setTab('active')}>
          {t('Текущие')}
        </button>
        <button className={`chip ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>
          {t('История')}
        </button>
      </div>
      <PeriodFilter value={period} onChange={setPeriod} />
      <ErrorBox error={error} />
      {loading ? (
        <SkeletonList />
      ) : list.length === 0 ? (
        <Empty icon="truck">{tab === 'active' ? t('Текущих заказов нет.') : t('История пуста.')}</Empty>
      ) : (
        list.map((order) => {
          const st = ORDER_STATUS[order.status.code] ?? { label: order.status.name, tone: '' };
          const other = user?.is_driver ? order.client : order.driver;
          return (
            <Link key={order.id} to={`/orders/${order.id}`} className="card link">
              <div className="card-head">
                <div className="grow">
                  <RouteLine ad={order.advertisement} />
                  <div className="muted small ellipsis">
                    {user?.is_driver
                      ? t('№{id} · Клиент: {name}', { id: order.id, name: fullName(other) })
                      : t('№{id} · Водитель: {name}', { id: order.id, name: fullName(other) })}
                  </div>
                </div>
                <div className="price">{money(order.total_amount, order.advertisement.currency)}</div>
              </div>
              <div className="card-foot">
                <span className={`badge ${st.tone}`}>{st.label}</span>
                <span className="muted small">{date(order.created_at, true)}</span>
              </div>
            </Link>
          );
        })
      )}
    </div>
  );
}
