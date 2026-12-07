import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Orders } from '../api/endpoints';
import type { LiveFix, Order, TrackPoint } from '../api/types';
import { formatDate, t } from '../i18n';
import { appendLiveTrackPoint, mergeLocationTracks } from '../realtime/trackingUpdates';

/** History poll — WS drives the live marker; REST fills the polyline. */
const HISTORY_POLL_MS = 30_000;

function ago(iso: string) {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return t('только что');
  if (min < 60) return t('{n} мин назад', { n: min });
  const h = Math.floor(min / 60);
  return h < 24 ? t('{n} ч назад', { n: h }) : formatDate(new Date(iso));
}

function driverIcon(heading?: number | null) {
  const moving = heading != null && Number.isFinite(heading);
  const rot = moving ? heading : 0;
  const body = moving
    ? `<span style="display:block;width:0;height:0;border-left:7px solid transparent;border-right:7px solid transparent;border-bottom:16px solid #0E8F92;filter:drop-shadow(0 1px 2px rgba(0,0,0,.4));transform:rotate(${rot}deg);transform-origin:50% 70%"></span>`
    : `<span style="display:block;width:16px;height:16px;border-radius:50%;background:#0E8F92;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35)"></span>`;
  return L.divIcon({
    className: 'driver-marker',
    html: body,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  });
}

function stopIcon(letter: string, color: string) {
  return L.divIcon({
    className: 'stop-marker',
    html: `<span style="display:flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;background:${color};color:#fff;font:700 13px/1 system-ui,sans-serif;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)">${letter}</span>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

/** Interpolate marker position briefly for smoother live motion. */
function easeMarker(marker: L.Marker, to: L.LatLngExpression, ms = 280) {
  const from = marker.getLatLng();
  const target = L.latLng(to);
  const t0 = performance.now();
  const step = (now: number) => {
    const p = Math.min(1, (now - t0) / ms);
    const k = 1 - (1 - p) ** 2;
    marker.setLatLng([from.lat + (target.lat - from.lat) * k, from.lng + (target.lng - from.lng) * k]);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** Driver's route on an OpenStreetMap map; liveFix moves the marker without waiting for REST. */
export default function TrackMap({
  order,
  live,
  liveFix = null,
}: {
  order: Order;
  live: boolean;
  liveFix?: LiveFix | null;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const driverMarker = useRef<L.Marker | null>(null);
  const fitted = useRef(false);
  const fittedStops = useRef('');
  const follow = useRef(true);
  const liveFixRef = useRef(liveFix);
  liveFixRef.current = liveFix;
  const [points, setPoints] = useState<TrackPoint[] | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      Orders.track(order.id)
        .then((p) => {
          if (!alive) return;
          setPoints((prev) => (prev ? mergeLocationTracks(prev, p) : p));
        })
        .catch(() => alive && setPoints((prev) => prev ?? []));
    load();
    if (!live) return () => void (alive = false);
    const timer = setInterval(() => document.visibilityState === 'visible' && load(), HISTORY_POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [order.id, live]);

  // Extend the polyline immediately on each WS fix (mobile appendLocationTrack).
  useEffect(() => {
    if (!liveFix || !Number.isFinite(liveFix.lat) || !Number.isFinite(liveFix.lng)) return;
    setPoints((prev) => appendLiveTrackPoint(prev ?? [], liveFix));
  }, [liveFix?.lat, liveFix?.lng, liveFix?.at]);

  useEffect(() => {
    if (!box.current || map.current) return;
    map.current = L.map(box.current, { zoomControl: false, attributionControl: true }).setView([41.3, 69.24], 6);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '© OpenStreetMap',
    }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    map.current.on('dragstart', () => {
      follow.current = false;
    });
    return () => {
      map.current?.remove();
      map.current = null;
      driverMarker.current = null;
    };
  }, []);

  // Stops + historical polyline (driver marker is managed separately for live updates).
  useEffect(() => {
    const m = map.current;
    const group = layer.current;
    if (!m || !group) return;
    group.clearLayers();
    const bounds: L.LatLngExpression[] = [];

    // Pickup/delivery show right away — they must not wait for the GPS history.
    const stops = (order.route_stops ?? [])
      .filter((s) => s.lat != null && s.lng != null)
      .sort((a, b) => a.sequence - b.sequence);
    const stopLine = stops.map((s) => [Number(s.lat), Number(s.lng)] as L.LatLngTuple);
    if (stopLine.length > 1) {
      L.polyline(stopLine, { color: '#5B6B7A', weight: 3, opacity: 0.7, dashArray: '6 8' }).addTo(group);
    }
    stops.forEach((stop, i) => {
      const ll = stopLine[i];
      bounds.push(ll);
      const pickup = stop.stop_type === 'pickup';
      L.marker(ll, { icon: stopIcon(String.fromCharCode(65 + i), pickup ? '#2E7D32' : '#C62828'), zIndexOffset: 400 })
        .bindTooltip(
          pickup
            ? t('Погрузка: {address}', { address: stop.address })
            : t('Выгрузка: {address}', { address: stop.address }),
        )
        .addTo(group);
    });
    const stopsKey = stopLine.map((p) => p.join(',')).join(';');

    // API returns newest first.
    const path = [...(points ?? [])].reverse().map((p) => [Number(p.lat), Number(p.lng)] as L.LatLngTuple);
    if (path.length) {
      L.polyline(path, { color: '#18C5C8', weight: 4, opacity: 0.85 }).addTo(group);
      bounds.push(...path);
      const head = path[path.length - 1];
      // Prefer live WS fix for marker; otherwise follow the newest history point.
      const fix = liveFixRef.current;
      const markerAt: L.LatLngExpression =
        fix && Number.isFinite(fix.lat) && Number.isFinite(fix.lng) ? [fix.lat, fix.lng] : head;
      if (!driverMarker.current) {
        driverMarker.current = L.marker(markerAt, {
          icon: driverIcon(fix?.heading),
          zIndexOffset: 500,
        })
          .bindTooltip(t('Водитель'))
          .addTo(m);
      } else if (!fix) {
        driverMarker.current.setLatLng(head);
      }
    }

    // Fit once, and again when the stops first appear, so both A and B stay on screen
    // even if a live fix already zoomed the map onto the driver.
    const fix = liveFixRef.current;
    if (fix && Number.isFinite(fix.lat) && Number.isFinite(fix.lng)) bounds.push([fix.lat, fix.lng]);
    if (bounds.length && (!fitted.current || (stopsKey && fittedStops.current !== stopsKey))) {
      fitted.current = true;
      fittedStops.current = stopsKey;
      if (bounds.length === 1) m.setView(bounds[0], 12);
      else m.fitBounds(L.latLngBounds(bounds), { padding: [28, 28] });
    }
  }, [points, order.route_stops]);

  // Live marker — updates on every WS fix without redrawing the track.
  useEffect(() => {
    const m = map.current;
    if (!m || !liveFix || !Number.isFinite(liveFix.lat) || !Number.isFinite(liveFix.lng)) return;
    const ll: L.LatLngExpression = [liveFix.lat, liveFix.lng];
    const icon = driverIcon(liveFix.heading);
    if (!driverMarker.current) {
      driverMarker.current = L.marker(ll, { icon, zIndexOffset: 500 })
        .bindTooltip(t('Водитель'))
        .addTo(m);
      if (!fitted.current) {
        fitted.current = true;
        m.setView(ll, 13);
      }
    } else {
      driverMarker.current.setIcon(icon);
      if (live) easeMarker(driverMarker.current, ll);
      else driverMarker.current.setLatLng(ll);
    }
    if (follow.current && live) m.panTo(ll, { animate: true, duration: 0.4 });
  }, [liveFix?.lat, liveFix?.lng, liveFix?.at, liveFix?.heading, live]);

  const latestAt = liveFix?.at ?? points?.[0]?.timestamp;
  const hasDriver = Boolean(liveFix) || Boolean(points?.[0]);

  return (
    <div className="card map-card">
      <div ref={box} className="map" />
      <div className="row between small" style={{ padding: '10px 2px 0' }}>
        <span className="muted">
          {points === null && !liveFix
            ? t('Загружаем трек…')
            : hasDriver && latestAt
              ? t('Последняя точка: {time}', { time: ago(latestAt) })
              : hasDriver
                ? t('только что')
                : live
                  ? t('Водитель ещё не передавал геолокацию')
                  : t('Трек поездки не сохранился')}
        </span>
        {live && hasDriver && <span className="badge success">{t('онлайн')}</span>}
      </div>
    </div>
  );
}
