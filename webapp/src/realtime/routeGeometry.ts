/**
 * Route geometry shared by the order maps. Ported from the mobile app
 * (mobile/src/utils/routeStops.ts, mapTracking.ts, orderRoute.ts) so the
 * Mini App draws the trip exactly the same way.
 */
import type { Order, OrderStatus, RouteStop } from '../api/types';
import { t } from '../i18n';

export type LatLng = [number, number];
export type NavPhase = 'inactive' | 'to_pickup' | 'to_destination' | 'finished';

function coord(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const n = parseFloat(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function stopPoint(stop: RouteStop): LatLng | null {
  const lat = coord(stop.lat);
  const lng = coord(stop.lng);
  return lat == null || lng == null ? null : [lat, lng];
}

export function sortedStops(stops?: RouteStop[] | null): RouteStop[] {
  return [...(stops ?? [])].sort((a, b) => a.sequence - b.sequence);
}

/** Mobile getActiveRouteStop: the stop the driver is at, else the next pending one. */
export function activeRouteStop(stops?: RouteStop[] | null): RouteStop | null {
  const sorted = sortedStops(stops);
  return (
    sorted.find((s) => s.status === 'arrived') ??
    sorted.find((s) => (s.status ?? 'pending') === 'pending') ??
    null
  );
}

type RawPoint = { lat?: unknown; lng?: unknown };

function toPoints(raw: unknown): LatLng[] {
  if (!Array.isArray(raw)) return [];
  return (raw as RawPoint[])
    .map((p) => [coord(p?.lat), coord(p?.lng)] as const)
    .filter((p): p is readonly [number, number] => p[0] != null && p[1] != null)
    .map((p) => [p[0], p[1]] as LatLng);
}

/** Mobile getPlannedRouteCoordinates: road polyline, else stops, else planned points. */
export function plannedRoute(order: Order): LatLng[] {
  const extra = order as Order & { optimized_route_polyline?: unknown; planned_route_points?: unknown };
  const optimized = toPoints(extra.optimized_route_polyline);
  if (optimized.length > 1) return optimized;
  const fromStops = sortedStops(order.route_stops)
    .map(stopPoint)
    .filter((p): p is LatLng => p != null);
  if (fromStops.length > 1) return fromStops;
  return toPoints(extra.planned_route_points);
}

export function driverNavPhase(code?: OrderStatus | string): NavPhase {
  switch (code) {
    case 'approved_by_client':
    case 'in_progress':
      return 'to_pickup';
    case 'in_transit':
      return 'to_destination';
    case 'completed':
      return 'finished';
    default:
      return 'inactive';
  }
}

/** Mobile phase badge text. */
export function phaseLabel(order: Order): string | null {
  const code = order.status.code;
  if (code === 'in_progress') {
    const atPickup = (order.route_stops ?? []).some((s) => s.stop_type === 'pickup' && s.status === 'arrived');
    return atPickup ? t('На погрузке') : t('К погрузке');
  }
  const phase = driverNavPhase(code);
  if (phase === 'to_pickup') return t('К погрузке');
  if (phase === 'to_destination') return t('К назначению');
  return null;
}

/** Mobile getActiveNavigationTarget: active stop, else the phase endpoint. */
export function navigationTarget(order: Order): { point: LatLng; address: string } | null {
  const stop = activeRouteStop(order.route_stops);
  const point = stop ? stopPoint(stop) : null;
  if (stop && point) return { point, address: stop.address };
  const stops = sortedStops(order.route_stops).filter((s) => stopPoint(s));
  const phase = driverNavPhase(order.status.code);
  const pick = phase === 'to_pickup' ? stops[0] : phase === 'to_destination' ? stops[stops.length - 1] : null;
  return pick ? { point: stopPoint(pick)!, address: pick.address } : null;
}

/** Mobile web fallback for openYandexNavigatorToPoint (https: safe inside Telegram). */
export function yandexNavigatorUrl([lat, lng]: LatLng): string {
  return `https://yandex.ru/maps/?rtext=~${lat.toFixed(6)},${lng.toFixed(6)}&rtt=auto`;
}

const R = 6371000;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = rad(b[0] - a[0]);
  const dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function cumulativeMeters(points: LatLng[]): number[] {
  const out = [0];
  for (let i = 1; i < points.length; i += 1) out.push(out[i - 1] + haversineMeters(points[i - 1], points[i]));
  return out;
}

function project(p: LatLng, a: LatLng, b: LatLng): { point: LatLng; t: number } {
  const dx = b[1] - a[1];
  const dy = b[0] - a[0];
  const len2 = dx * dx + dy * dy;
  if (len2 <= 0) return { point: a, t: 0 };
  const k = Math.max(0, Math.min(1, ((p[1] - a[1]) * dx + (p[0] - a[0]) * dy) / len2));
  return { point: [a[0] + k * dy, a[1] + k * dx], t: k };
}

/** Meters along the polyline nearest to `point`. */
export function nearestProgressOnRoute(points: LatLng[], point: LatLng): number {
  if (points.length < 2) return 0;
  const cum = cumulativeMeters(points);
  let best = Number.POSITIVE_INFINITY;
  let progress = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    const pr = project(point, points[i], points[i + 1]);
    const d = haversineMeters(point, pr.point);
    if (d < best) {
      best = d;
      progress = cum[i] + pr.t * (cum[i + 1] - cum[i]);
    }
  }
  return progress;
}

function pointAlong(points: LatLng[], progress: number, cum: number[]): LatLng | null {
  if (points.length < 2) return null;
  const total = cum[cum.length - 1];
  const m = Math.max(0, Math.min(total, progress));
  for (let i = 0; i < points.length - 1; i += 1) {
    if (m <= cum[i + 1] || i === points.length - 2) {
      const seg = cum[i + 1] - cum[i];
      const k = seg > 0 ? (m - cum[i]) / seg : 0;
      const [a, b] = [points[i], points[i + 1]];
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    }
  }
  return null;
}

/** Split a planned route into traveled + remaining (taxi-style rendering). */
export function splitRouteByProgress(points: LatLng[], progress: number): { traveled: LatLng[]; remaining: LatLng[] } {
  if (points.length < 2) return { traveled: [], remaining: points };
  const cum = cumulativeMeters(points);
  const along = pointAlong(points, progress, cum);
  if (!along) return { traveled: [], remaining: points };
  const traveled: LatLng[] = [];
  const remaining: LatLng[] = [along];
  for (let i = 0; i < points.length; i += 1) {
    if (cum[i] < progress - 0.5) traveled.push(points[i]);
    else if (cum[i] > progress + 0.5) remaining.push(points[i]);
  }
  traveled.push(along);
  if (traveled.length < 2) return { traveled: [], remaining: points };
  return { traveled, remaining };
}
