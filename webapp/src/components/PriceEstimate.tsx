import { useEffect } from 'react';
import { getPriceInsight } from '../api/growth';
import type { Advertisement } from '../api/types';
import { money } from '../format';
import { t } from '../i18n';
import Icon from './Icon';
import { useAsync } from './ui';

/** Approximate price for a cargo posted without one, so the driver knows what to bid. */
export default function PriceEstimate({ ad, onSuggest }: { ad: Advertisement; onSuggest?: (amount: string) => void }) {
  const { data } = useAsync(() => getPriceInsight(ad), [ad.id]);
  const suggested = data && (!ad.source ? data.currency === ad.currency : true) ? String(Math.round(data.suggested_amount)) : '';
  useEffect(() => {
    if (suggested) onSuggest?.(suggested);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggested]);

  if (!data) return null;
  const from = money(data.min_amount, data.currency);
  const to = money(data.max_amount, data.currency);
  return (
    <div className="notice" style={{ marginTop: 12, marginBottom: 0 }}>
      <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
        <Icon name="chart" size={18} />
        <div className="grow">
          <div className="small">{t('Примерная цена')}</div>
          <b>{from === to ? `≈ ${from}` : `${from} – ${to}`}</b>
          <div className="small muted">
            {data.confidence === 'low'
              ? t('Грубая оценка по похожим грузам: {n}', { n: data.sample_count })
              : t('По грузам на этом маршруте: {n}', { n: data.sample_count })}
          </div>
        </div>
      </div>
    </div>
  );
}
