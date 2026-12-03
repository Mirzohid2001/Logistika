import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ads, Bids } from '../../api/endpoints';
import type { Advertisement, Bid } from '../../api/types';
import { Empty, ErrorBox, PageHeader, SkeletonList, useAsync } from '../../components/ui';
import { bidState, date, money, route } from '../../format';
import { t } from '../../i18n';

export default function MyBids() {
  const { data, error, loading } = useAsync(() => Bids.mine());
  const [tab, setTab] = useState<'active' | 'history'>('active');
  const [adCache, setAdCache] = useState<Record<number, Advertisement>>({});

  // Fetch ad details to enrich cards
  useEffect(() => {
    if (!data?.length) return;
    const adIds = [...new Set(data.map((b) => b.advertisement))];
    const missing = adIds.filter((id) => !adCache[id]);
    if (!missing.length) return;
    let alive = true;
    Promise.allSettled(missing.map((id) => Ads.get(id))).then((results) => {
      if (!alive) return;
      const newCache: Record<number, Advertisement> = {};
      results.forEach((r) => {
        if (r.status === 'fulfilled') newCache[r.value.id] = r.value;
      });
      setAdCache((prev) => ({ ...prev, ...newCache }));
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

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
        list.map((bid) => <BidCard key={bid.id} bid={bid} ad={adCache[bid.advertisement]} />)
      )}
    </div>
  );
}

function BidCard({ bid, ad }: { bid: Bid; ad?: Advertisement }) {
  const s = bidState(bid);
  const r = ad ? route(ad) : null;
  return (
    <Link key={bid.id} to={`/ads/${bid.advertisement}`} className="card link">
      <div className="row between">
        <b className="ellipsis grow">{ad?.title || t('Груз №{id}', { id: bid.advertisement })}</b>
        <span className="price">{money(bid.current_amount, bid.currency)}</span>
      </div>
      {r && (
        <div className="muted small" style={{ marginTop: 2 }}>
          {r.from} → {r.to}
        </div>
      )}
      <div className="card-foot">
        <span className={`badge ${s.tone}`}>{s.label}</span>
        <span className="muted small">{date(bid.created_at, true)}</span>
      </div>
    </Link>
  );
}
