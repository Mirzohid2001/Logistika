import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Orders } from '../api/endpoints';
import type { LiveFix, Order, TrackPoint } from '../api/types';
import { formatDate, t } from '../i18n';
import { appendLiveTrackPoint, mergeLocationTracks } from '../realtime/trackingUpdates';
import {
  activeRouteStop,
  driverNavPhase,
  nearestProgressOnRoute,
  phaseLabel,
  plannedRoute,
  sortedStops,
  splitRouteByProgress,
  stopPoint,
  type LatLng,
} from '../realtime/routeGeometry';

// Mobile theme colours (mobile/src/theme/colors.ts, LogistikaPolyline, RoutePin).
const COLORS = {
  primary: '#18C5C8',
  traveled: '#A8B4C4',
  pickup: '#22A979',
  dropoff: '#F2A65A',
  done: '#51656E',
};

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
  const fittedRoute = useRef('');
  const [following, setFollowing] = useState(true);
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
      setFollowing(false);
    });
    return () => {
      map.current?.remove();
      map.current = null;
      driverMarker.current = null;
    };
  }, []);

  // Route + stops, drawn the way the mobile driver map does (OrderTrackingScreen):
  // planned route split into traveled (grey) and remaining (brand colour), numbered
  // stop pins with the current one highlighted, and the raw GPS track only when
  // there is no planned route. The driver marker is managed separately below.
  useEffect(() => {
    const m = map.current;
    const group = layer.current;
    if (!m || !group) return;
    group.clearLayers();

    const planned = plannedRoute(order);
    // API returns newest first.
    const track = [...(points ?? [])].reverse().map((p) => [Number(p.lat), Number(p.lng)] as LatLng);
    const fix = liveFixRef.current;
    const driver: LatLng | null =
      fix && Number.isFinite(fix.lat) && Number.isFinite(fix.lng)
        ? [fix.lat, fix.lng]
        : track.length
          ? track[track.length - 1]
          : null;

    const split = splitRouteByProgress(planned, driver && planned.length > 1 ? nearestProgressOnRoute(planned, driver) : 0);
    if (split.traveled.length > 1) {
      L.polyline(split.traveled, { color: COLORS.traveled, weight: 6.5, opacity: 0.62 }).addTo(group);
    }
    if (split.remaining.length > 1) {
      L.polyline(split.remaining, { color: '#fff', weight: 11, opacity: 1 }).addTo(group);
      L.polyline(split.remaining, { color: COLORS.primary, weight: 7, opacity: 1 }).addTo(group);
    }

    const active = activeRouteStop(order.route_stops);
    const phase = driverNavPhase(order.status.code);
    const activePoint = active ? stopPoint(active) : null;
    if (split.remaining.length < 2 && driver && activePoint) {
      L.polyline([driver, activePoint], {
        color: phase === 'to_destination' ? COLORS.dropoff : COLORS.primary,
        weight: 7,
      }).addTo(group);
    }
    if (planned.length < 2 && track.length > 1) {
      L.polyline(track, { color: COLORS.primary, weight: 5.5, opacity: 0.95 }).addTo(group);
    }

    sortedStops(order.route_stops).forEach((stop, i) => {
      const ll = stopPoint(stop);
      if (!ll) return;
      const isActive = active != null && active.sequence === stop.sequence;
      const color =
        stop.status === 'completed'
          ? COLORS.done
          : isActive
            ? COLORS.primary
            : stop.stop_type === 'pickup'
              ? COLORS.pickup
              : COLORS.dropoff;
      const marker = L.marker(ll, { icon: stopIcon(String(i + 1), color), zIndexOffset: isActive ? 450 : 400 });
      if (isActive) {
        marker.bindTooltip(t('Текущая точка'), { permanent: true, direction: 'top', offset: [0, -14] });
      } else {
        marker.bindTooltip(
          stop.stop_type === 'pickup'
            ? t('Погрузка: {address}', { address: stop.address })
            : t('Выгрузка: {address}', { address: stop.address }),
        );
      }
      marker.addTo(group);
    });

    if (track.length && !driverMarker.current) {
      driverMarker.current = L.marker(driver ?? track[track.length - 1], {
        icon: driverIcon(fix?.heading),
        zIndexOffset: 500,
      })
        .bindTooltip(t('Водитель'))
        .addTo(m);
    } else if (driverMarker.current && !fix && track.length) {
      driverMarker.current.setLatLng(track[track.length - 1]);
    }

    // Mobile mapRegion: the whole route plus the driver. Refit when the route first
    // appears, so a live fix that zoomed onto the driver never hides A and B.
    const bounds: LatLng[] = planned.length ? [...planned] : [...track];
    if (driver) bounds.push(driver);
    const routeKey = planned.map((p) => p.join(',')).join(';');
    if (bounds.length && (!fitted.current || (routeKey && fittedRoute.current !== routeKey))) {
      fitted.current = true;
      fittedRoute.current = routeKey;
      if (bounds.length === 1) m.setView(bounds[0], 12);
      else m.fitBounds(L.latLngBounds(bounds), { padding: [36, 36] });
    }
  }, [points, order, liveFix?.lat, liveFix?.lng]);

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

  const phase = phaseLabel(order);
  const recenter = () => {
    const m = map.current;
    const at = driverMarker.current?.getLatLng();
    if (!m || !at) return;
    follow.current = true;
    setFollowing(true);
    m.setView(at, Math.max(m.getZoom(), 13), { animate: true });
  };

  return (
    <div className="card map-card">
      <div className="map-wrap">
        <div ref={box} className="map" />
        {phase && <span className="map-phase">{phase}</span>}
        {!following && hasDriver && (
          <button type="button" className="map-recenter" onClick={recenter}>
            {t('Ко мне')}
          </button>
        )}
      </div>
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
