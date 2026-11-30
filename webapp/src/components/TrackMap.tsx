import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Orders } from '../api/endpoints';
import type { Order, TrackPoint } from '../api/types';
import { formatDate, t } from '../i18n';

const POLL_MS = 20_000;

function ago(iso: string) {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return t('только что');
  if (min < 60) return t('{n} мин назад', { n: min });
  const h = Math.floor(min / 60);
  return h < 24 ? t('{n} ч назад', { n: h }) : formatDate(new Date(iso));
}

/** Driver's route on an OpenStreetMap map, refreshed while the order is moving. */
export default function TrackMap({ order, live }: { order: Order; live: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const fitted = useRef(false);
  const [points, setPoints] = useState<TrackPoint[] | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      Orders.track(order.id)
        .then((p) => alive && setPoints(p))
        .catch(() => alive && setPoints((prev) => prev ?? []));
    load();
    if (!live) return () => void (alive = false);
    const timer = setInterval(() => document.visibilityState === 'visible' && load(), POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [order.id, live]);

  useEffect(() => {
    if (!box.current || map.current) return;
    map.current = L.map(box.current, { zoomControl: false, attributionControl: true }).setView([41.3, 69.24], 6);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '© OpenStreetMap',
    }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => {
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    const group = layer.current;
    if (!m || !group || !points) return;
    group.clearLayers();
    const bounds: L.LatLngExpression[] = [];

    for (const stop of order.route_stops ?? []) {
      if (stop.lat == null || stop.lng == null) continue;
      const ll: L.LatLngExpression = [Number(stop.lat), Number(stop.lng)];
      bounds.push(ll);
      L.circleMarker(ll, {
        radius: 7,
        color: '#fff',
        weight: 2,
        fillColor: stop.stop_type === 'pickup' ? '#2E7D32' : '#C62828',
        fillOpacity: 1,
      })
        .bindTooltip(
          stop.stop_type === 'pickup'
            ? t('Погрузка: {address}', { address: stop.address })
            : t('Выгрузка: {address}', { address: stop.address }),
        )
        .addTo(group);
    }

    // API returns newest first.
    const path = [...points].reverse().map((p) => [Number(p.lat), Number(p.lng)] as L.LatLngTuple);
    if (path.length) {
      L.polyline(path, { color: '#18C5C8', weight: 4, opacity: 0.85 }).addTo(group);
      const head = path[path.length - 1];
      L.circleMarker(head, { radius: 9, color: '#fff', weight: 3, fillColor: '#0E8F92', fillOpacity: 1 })
        .bindTooltip(t('Водитель'))
        .addTo(group);
      bounds.push(...path);
    }

    if (!fitted.current && bounds.length) {
      fitted.current = true;
      if (bounds.length === 1) m.setView(bounds[0], 12);
      else m.fitBounds(L.latLngBounds(bounds), { padding: [24, 24] });
    }
  }, [points, order.route_stops]);

  const latest = points?.[0];
  return (
    <div className="card map-card">
      <div ref={box} className="map" />
      <div className="row between small" style={{ padding: '10px 2px 0' }}>
        <span className="muted">
          {points === null
            ? t('Загружаем трек…')
            : latest
              ? t('Последняя точка: {time}', { time: ago(latest.timestamp) })
              : live
                ? t('Водитель ещё не передавал геолокацию')
                : t('Трек поездки не сохранился')}
        </span>
        {live && latest && <span className="badge success">{t('онлайн')}</span>}
      </div>
    </div>
  );
}
