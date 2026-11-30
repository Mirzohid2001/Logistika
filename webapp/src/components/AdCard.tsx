import { Link } from 'react-router-dom';
import type { Advertisement } from '../api/types';
import { CARGO_CATEGORIES, date, money, route, weight } from '../format';
import { t } from '../i18n';

export function RouteLine({ ad }: { ad: Pick<Advertisement, 'departure_city' | 'destination_city'> }) {
  const r = route(ad);
  return (
    <div className="route ellipsis">
      {r.from}
      <span className="arrow">→</span>
      {r.to}
    </div>
  );
}

export default function AdCard({ ad, extra }: { ad: Advertisement; extra?: React.ReactNode }) {
  return (
    <Link to={`/ads/${ad.id}`} className="card link">
      <div className="row between">
        <div className="grow">
          <RouteLine ad={ad} />
          <div className="muted small ellipsis">{ad.title}</div>
        </div>
        <div className="price">{money(ad.proposed_cost, ad.currency)}</div>
      </div>
      <div className="meta">
        <span>{weight(ad.weight)}</span>
        <span>{CARGO_CATEGORIES[ad.cargo_category] ?? ad.cargo_category}</span>
        {ad.pickup_window_start && <span>{t('Погрузка {date}', { date: date(ad.pickup_window_start) })}</span>}
        {ad.requires_reefer && <span>❄ {t('Реф')}</span>}
        {ad.requires_adr && <span>ADR</span>}
        {extra}
      </div>
    </Link>
  );
}
