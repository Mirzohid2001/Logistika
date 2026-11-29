import type { Advertisement } from '../api/types';
import { BODY_TYPES, CARGO_CATEGORIES, date, money, weight } from '../format';
import { RouteLine } from './AdCard';

/** Shared cargo summary card for client and driver detail screens. */
export default function AdInfo({ ad }: { ad: Advertisement }) {
  const rows: [string, React.ReactNode][] = [
    ['Цена клиента', <b key="p">{money(ad.proposed_cost, ad.currency)}</b>],
    ['Вес', weight(ad.weight)],
    ['Объём', ad.volume_m3 ? `${ad.volume_m3} м³` : null],
    ['Категория', CARGO_CATEGORIES[ad.cargo_category] ?? ad.cargo_category],
    ['Кузов', ad.required_body_type ? BODY_TYPES[ad.required_body_type] ?? ad.required_body_type : 'Любой'],
    ['Погрузка', ad.pickup_window_start ? date(ad.pickup_window_start, true) : null],
    ['Доставить до', ad.delivery_deadline ? date(ad.delivery_deadline, true) : null],
    ['Откуда', ad.departure_address],
    ['Куда', ad.destination_address],
    ['Получатель', [ad.receiver_name, ad.receiver_phone].filter(Boolean).join(', ') || null],
  ];
  return (
    <div className="card">
      <RouteLine ad={ad} />
      <div className="muted" style={{ margin: '2px 0 12px' }}>
        {ad.title}
      </div>
      <dl className="kv">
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
        <p className="small" style={{ marginBottom: 0, whiteSpace: 'pre-wrap' }}>
          {ad.description}
        </p>
      )}
    </div>
  );
}
