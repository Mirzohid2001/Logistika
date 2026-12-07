import type { Advertisement } from '../api/types';
import { BODY_TYPES, CARGO_CATEGORIES, date, money, weight } from '../format';
import { RouteLine } from './AdCard';
import Icon from './Icon';
import { t } from '../i18n';

/**
 * Top card of a cargo screen: route, price and the few facts needed to
 * decide, with the screen's main action passed as children.
 */
export function AdHero({ ad, badge, children }: { ad: Advertisement; badge?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="card trip-card">
      <div className="row between">
        <div>{badge}</div>
        <span className="price">{money(ad.proposed_cost, ad.currency)}</span>
      </div>
      <RouteLine ad={ad} />
      {ad.title && <div className="muted small ad-sub">{ad.title}</div>}
      <div className="meta">
        <span>
          <Icon name="weight" size={14} />
          {weight(ad.weight)}
        </span>
        {ad.required_body_type && (
          <span>
            <Icon name="truck" size={14} />
            {BODY_TYPES[ad.required_body_type] ?? ad.required_body_type}
          </span>
        )}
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
      </div>
      {children}
    </div>
  );
}

/** Shared cargo summary card for client and driver detail screens. */
export default function AdInfo({ ad, withRoute = true }: { ad: Advertisement; withRoute?: boolean }) {
  const rows: [string, React.ReactNode][] = [
    [t('Цена клиента'), withRoute ? <b key="p">{money(ad.proposed_cost, ad.currency)}</b> : null],
    [t('Вес'), weight(ad.weight)],
    [t('Объём'), ad.volume_m3 ? t('{n} м³', { n: ad.volume_m3 }) : null],
    [t('Категория'), CARGO_CATEGORIES[ad.cargo_category] ?? ad.cargo_category],
    [t('Кузов'), ad.required_body_type ? BODY_TYPES[ad.required_body_type] ?? ad.required_body_type : t('Любой')],
    [t('Погрузка'), ad.pickup_window_start ? date(ad.pickup_window_start, true) : null],
    [t('Доставить до'), ad.delivery_deadline ? date(ad.delivery_deadline, true) : null],
    [t('Откуда'), ad.departure_address],
    [t('Куда'), ad.destination_address],
    [t('Получатель'), [ad.receiver_name, ad.receiver_phone].filter(Boolean).join(', ') || null],
  ];
  const divider = { marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--hairline)' };
  return (
    <div className="card">
      {withRoute && (
        <>
          <RouteLine ad={ad} />
          <div className="muted small" style={{ margin: '2px 0 0' }}>
            {ad.title}
          </div>
        </>
      )}
      <dl className="kv" style={withRoute ? divider : undefined}>
        {rows
          .filter(([, v]) => v !== null && v !== undefined && v !== '')
          .map(([k, v]) => (
            <div key={k} style={{ display: 'contents' }}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
      </dl>
      {ad.description && (
        <p className="small" style={{ margin: '14px 0 0', paddingTop: 12, borderTop: '1px solid var(--hairline)', whiteSpace: 'pre-wrap' }}>
          {ad.description}
        </p>
      )}
    </div>
  );
}
