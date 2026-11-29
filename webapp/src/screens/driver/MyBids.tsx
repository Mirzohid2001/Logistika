import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bids } from '../../api/endpoints';
import { Empty, ErrorBox, Spinner, useAsync } from '../../components/ui';
import { bidState, date, money } from '../../format';

export default function MyBids() {
  const { data, error, loading } = useAsync(() => Bids.mine());
  const [tab, setTab] = useState<'active' | 'history'>('active');
  const list = (data ?? [])
    .filter((b) => (tab === 'active' ? bidState(b).active : !bidState(b).active))
    .sort((a, b) => b.id - a.id);

  return (
    <div className="page">
      <h1 className="page-title">Мои ставки</h1>
      <div className="chips">
        <button className={`chip ${tab === 'active' ? 'active' : ''}`} onClick={() => setTab('active')}>
          Активные
        </button>
        <button className={`chip ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>
          История
        </button>
      </div>
      <ErrorBox error={error} />
      {loading ? (
        <Spinner />
      ) : list.length === 0 ? (
        <Empty>{tab === 'active' ? 'Нет активных ставок.' : 'История пуста.'}</Empty>
      ) : (
        list.map((bid) => {
          const s = bidState(bid);
          return (
            <Link key={bid.id} to={`/ads/${bid.advertisement}`} className="card link">
              <div className="row between">
                <b>Груз №{bid.advertisement}</b>
                <span className="price">{money(bid.current_amount, bid.currency)}</span>
              </div>
              <div className="row between" style={{ marginTop: 8 }}>
                <span className={`badge ${s.tone}`}>{s.label}</span>
                <span className="muted small">{date(bid.created_at, true)}</span>
              </div>
            </Link>
          );
        })
      )}
    </div>
  );
}
