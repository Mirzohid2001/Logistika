import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Orders as OrdersApi } from '../api/endpoints';
import { RouteLine } from '../components/AdCard';
import { Empty, ErrorBox, Spinner, useAsync } from '../components/ui';
import { ORDER_STATUS, date, fullName, money } from '../format';
import { useAuth } from '../auth';

export default function Orders() {
  const { user } = useAuth();
  const [tab, setTab] = useState<'active' | 'history'>('active');
  const { data, error, loading } = useAsync(() => OrdersApi.list(tab), [tab]);
  const list = data?.results ?? [];

  return (
    <div className="page">
      <h1 className="page-title">Заказы</h1>
      <div className="chips">
        <button className={`chip ${tab === 'active' ? 'active' : ''}`} onClick={() => setTab('active')}>
          Текущие
        </button>
        <button className={`chip ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>
          История
        </button>
      </div>
      <ErrorBox error={error} />
      {loading ? (
        <Spinner />
      ) : list.length === 0 ? (
        <Empty>{tab === 'active' ? 'Текущих заказов нет.' : 'История пуста.'}</Empty>
      ) : (
        list.map((order) => {
          const st = ORDER_STATUS[order.status.code] ?? { label: order.status.name, tone: '' };
          const other = user?.is_driver ? order.client : order.driver;
          return (
            <Link key={order.id} to={`/orders/${order.id}`} className="card link">
              <div className="row between">
                <div className="grow">
                  <RouteLine ad={order.advertisement} />
                  <div className="muted small ellipsis">
                    №{order.id} · {user?.is_driver ? 'Клиент' : 'Водитель'}: {fullName(other)}
                  </div>
                </div>
                <div className="price">{money(order.total_amount, order.advertisement.currency)}</div>
              </div>
              <div className="row between" style={{ marginTop: 8 }}>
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
