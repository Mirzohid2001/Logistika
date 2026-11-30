import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BackHeader, Empty, ErrorBox, Spinner, useAsync } from '../../components/ui';
import { fullName, route } from '../../format';
import { t } from '../../i18n';
import { Dispatcher, type MapOrder } from './api';
import { StatusBadge } from './common';
import FleetMap, { type FleetMarker, type FleetStop } from './FleetMap';
import { num, toPoints, useVisibleInterval } from './live';

const POLL_MS = 20_000;

function orderTone(code: string) {
  if (code === 'stopped' || code === 'rejected') return 'danger';
  if (code === 'pending' || code === 'new') return 'warning';
  return 'accent';
}

/** Planned path: optimized polyline → route stops → planned points (same order as mobile). */
export function plannedRoute(o: Pick<MapOrder, 'optimized_route_polyline' | 'route_stops' | 'planned_route_points'>) {
  const optimized = toPoints(o.optimized_route_polyline);
  if (optimized.length > 1) return optimized;
  const stops = toPoints([...(o.route_stops ?? [])].sort((a, b) => a.sequence - b.sequence));
  if (stops.length > 1) return stops;
  return toPoints(o.planned_route_points);
}

export function routeStops(o: Pick<MapOrder, 'route_stops'>): FleetStop[] {
  const out: FleetStop[] = [];
  for (const s of [...(o.route_stops ?? [])].sort((a, b) => a.sequence - b.sequence)) {
    const lat = num(s.lat);
    const lng = num(s.lng);
    if (lat == null || lng == null) continue;
    const pickup = s.stop_type === 'pickup';
    out.push({
      lat,
      lng,
      pickup,
      label: pickup ? t('Погрузка: {address}', { address: s.address }) : t('Выгрузка: {address}', { address: s.address }),
    });
  }
  return out;
}

/** Active orders on a map, positioned at the driver's last reported location. */
export default function OrdersMap() {
  const orders = useAsync(() => Dispatcher.ordersMap(), []);
  const [selected, setSelected] = useState<number | null>(null);
  useVisibleInterval(() => void orders.reload(), POLL_MS);

  const located = useMemo(
    () =>
      (orders.data ?? [])
        .map((o) => ({ o, lat: num(o.current_location_lat), lng: num(o.current_location_lng) }))
        .filter((x): x is { o: MapOrder; lat: number; lng: number } => x.lat != null && x.lng != null),
    [orders.data],
  );
  const sel = located.find((x) => x.o.id === selected) ?? null;

  const markers: FleetMarker[] = useMemo(
    () =>
      located.map(({ o, lat, lng }) => ({
        id: String(o.id),
        lat,
        lng,
        tone: orderTone(o.status.code),
        label: t('Заказ №{id}', { id: o.id }),
        selected: o.id === selected,
      })),
    [located, selected],
  );
  const planned = useMemo(() => (sel ? plannedRoute(sel.o) : []), [sel]);
  const stops = useMemo(() => (sel ? routeStops(sel.o) : []), [sel]);
  const focus = sel ? [[sel.lat, sel.lng] as [number, number], ...planned, ...stops.map((s) => [s.lat, s.lng] as [number, number])] : undefined;

  return (
    <div className="page">
      <BackHeader title={t('Карта заказов')} />
      <ErrorBox error={orders.error} />
      {orders.loading && !orders.data ? (
        <Spinner />
      ) : !located.length ? (
        <Empty>{t('Нет активных заказов с геолокацией')}</Empty>
      ) : (
        <>
          <div className="card map-card">
            <FleetMap
              markers={markers}
              onSelect={(id) => setSelected(Number(id))}
              route={planned}
              stops={stops}
              focus={focus}
              fitKey={selected ?? 'all'}
              tall
            />
            <div className="muted small" style={{ padding: '8px 2px 0' }}>
              {t('На карте: {n}. Нажмите на точку, чтобы увидеть маршрут.', { n: located.length })}
            </div>
          </div>

          {sel && (
            <div className="card">
              <div className="row between">
                <b>{t('Заказ №{id}', { id: sel.o.id })}</b>
                <StatusBadge code={sel.o.status.code} name={sel.o.status.name} />
              </div>
              <div className="route" style={{ marginTop: 6 }}>
                {route(sel.o.advertisement).from}
                <span className="arrow">→</span>
                {route(sel.o.advertisement).to}
              </div>
              <div className="meta">
                <span>
                  {t('Водитель')}: {sel.o.driver ? fullName(sel.o.driver) : t('не назначен')}
                </span>
                {stops.length > 0 && <span>{t('Точек маршрута: {n}', { n: stops.length })}</span>}
                {sel.o.estimated_eta_minutes != null && (
                  <span>{t('ETA ~{n} мин', { n: sel.o.estimated_eta_minutes })}</span>
                )}
              </div>
              <div className="btn-row">
                <Link to={`/orders/${sel.o.id}`} className="btn secondary">
                  {t('Открыть заказ')}
                </Link>
                <button className="btn ghost" onClick={() => setSelected(null)}>
                  {t('Все заказы')}
                </button>
              </div>
            </div>
          )}

          <div className="section-title">{t('Заказы на карте')}</div>
          {located.map(({ o }) => (
            <button
              key={o.id}
              type="button"
              className={`card link row dsp-pick ${o.id === selected ? 'selected' : ''}`}
              onClick={() => {
                setSelected(o.id);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              <div className="grow">
                <div className="row between">
                  <b>{t('Заказ №{id}', { id: o.id })}</b>
                  <StatusBadge code={o.status.code} name={o.status.name} />
                </div>
                <div className="muted small ellipsis">
                  {route(o.advertisement).from} → {route(o.advertisement).to}
                  {o.driver ? ` · ${fullName(o.driver)}` : ''}
                </div>
              </div>
            </button>
          ))}
        </>
      )}
    </div>
  );
}
