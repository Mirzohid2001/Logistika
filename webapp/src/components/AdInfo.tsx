import type { Advertisement } from '../api/types';
import { BODY_TYPES, CARGO_CATEGORIES, date, money, weight } from '../format';
import { RouteLine } from './AdCard';
import { t } from '../i18n';

/** Shared cargo summary card for client and driver detail screens. */
export default function AdInfo({ ad }: { ad: Advertisement }) {
  const rows: [string, React.ReactNode][] = [
    [t('Цена клиента'), <b key="p">{money(ad.proposed_cost, ad.currency)}</b>],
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
  return (
    <div className="card">
      <RouteLine ad={ad} />
      <div className="muted small" style={{ margin: '2px 0 0' }}>
        {ad.title}
      </div>
      <dl className="kv" style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--hairline)' }}>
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
