import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bids } from '../../api/endpoints';
import { Empty, ErrorBox, PageHeader, SkeletonList, useAsync } from '../../components/ui';
import { bidState, date, money } from '../../format';
import { t } from '../../i18n';

export default function MyBids() {
  const { data, error, loading } = useAsync(() => Bids.mine());
  const [tab, setTab] = useState<'active' | 'history'>('active');
  const list = (data ?? [])
    .filter((b) => (tab === 'active' ? bidState(b).active : !bidState(b).active))
    .sort((a, b) => b.id - a.id);

  return (
    <div className="page">
      <PageHeader title={t('Мои ставки')} />
      <div className="chips segmented">
        <button className={`chip ${tab === 'active' ? 'active' : ''}`} onClick={() => setTab('active')}>
          {t('Активные')}
        </button>
        <button className={`chip ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>
          {t('История')}
        </button>
      </div>
      <ErrorBox error={error} />
      {loading ? (
        <SkeletonList />
      ) : list.length === 0 ? (
        <Empty icon="tag">{tab === 'active' ? t('Нет активных ставок.') : t('История пуста.')}</Empty>
      ) : (
        list.map((bid) => {
          const s = bidState(bid);
          return (
            <Link key={bid.id} to={`/ads/${bid.advertisement}`} className="card link">
              <div className="row between">
                <b>{t('Груз №{id}', { id: bid.advertisement })}</b>
                <span className="price">{money(bid.current_amount, bid.currency)}</span>
              </div>
              <div className="card-foot">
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
