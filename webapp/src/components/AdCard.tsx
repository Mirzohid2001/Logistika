import { Link } from 'react-router-dom';
import type { Advertisement } from '../api/types';
import { CARGO_CATEGORIES, date, money, route, weight } from '../format';
import { t } from '../i18n';
import Icon from './Icon';
import TrustBadges from './TrustBadges';
import { useAuth } from '../auth';

export function RouteLine({ ad }: { ad: Pick<Advertisement, 'departure_city' | 'destination_city'> }) {
  const r = route(ad);
  return (
    <div className="route">
      <span className="city">{r.from}</span>
      <span className="arrow" aria-hidden="true">
        <Icon name="arrowRight" size={16} strokeWidth={2.2} />
      </span>
      <span className="city">{r.to}</span>
    </div>
  );
}

export default function AdCard({ ad, extra }: { ad: Advertisement; extra?: React.ReactNode }) {
  const { user } = useAuth();
  // Trust marks describe the counterpart — not shown on the client's own cargo.
  const counterpart = !ad.source && ad.client_user && ad.client_user.id !== user?.id ? ad.client_user : null;
  return (
    <Link to={`/ads/${ad.id}`} className="card link">
      <div className="card-head">
        <div className="grow">
          <RouteLine ad={ad} />
          <div className="muted small ellipsis ad-sub">{ad.title}</div>
        </div>
        <div className="price">{money(ad.proposed_cost, ad.currency)}</div>
      </div>
      <div className="meta">
        {ad.source === 'telegram' && <span className="badge">{t('Из Telegram')}</span>}
        <span>
          <Icon name="weight" size={14} />
          {weight(ad.weight)}
        </span>
        <span>
          <Icon name="box" size={14} />
          {CARGO_CATEGORIES[ad.cargo_category] ?? ad.cargo_category}
        </span>
        {ad.pickup_window_start && (
          <span>
            <Icon name="calendar" size={14} />
            {t('Погрузка {date}', { date: date(ad.pickup_window_start) })}
          </span>
        )}
        {ad.requires_reefer && (
          <span>
            <Icon name="snowflake" size={14} />
            {t('Реф')}
          </span>
        )}
        {ad.requires_adr && <span className="badge warning plain">ADR</span>}
        {counterpart && <TrustBadges user={counterpart} compact />}
        {extra}
      </div>
    </Link>
  );
}
