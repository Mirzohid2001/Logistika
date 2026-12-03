/**
 * Monotonic merge helpers — ported from mobile/src/utils/trackingUpdates.ts
 * so REST catch-up polls cannot roll a newer WebSocket fix backwards.
 */
import type { LiveFix, Order, TrackPoint } from '../api/types';

export function trackingTimestampMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Keep live motion when an older REST request resolves after a WebSocket packet. */
export function mergeOrderTrackingSnapshot(current: Order | null, incoming: Order): Order {
  if (!current || current.id !== incoming.id) return incoming;
  const currentAt = trackingTimestampMs(current.driver_last_seen_at);
  const incomingAt = trackingTimestampMs(incoming.driver_last_seen_at);
  if (currentAt == null || incomingAt == null || incomingAt >= currentAt) {
    return incoming;
  }
  return {
    ...incoming,
    current_location_lat: current.current_location_lat,
    current_location_lng: current.current_location_lng,
    driver_last_seen_at: current.driver_last_seen_at,
    driver_app_state: current.driver_app_state,
    driver_presence: current.driver_presence,
    estimated_eta_minutes: current.estimated_eta_minutes,
  };
}

/** Prefer the newer of liveFix vs order fields when seeding / reconciling. */
export function mergeLiveFix(prev: LiveFix | null, next: LiveFix | null): LiveFix | null {
  if (!next) return prev;
  if (!prev) return next;
  const prevAt = trackingTimestampMs(prev.at);
  const nextAt = trackingTimestampMs(next.at);
  if (prevAt != null && nextAt != null && nextAt < prevAt) return prev;
  return next;
}

export function isNewerLiveFix(prev: LiveFix | null, next: LiveFix): boolean {
  return mergeLiveFix(prev, next) === next;
}

export function liveFixFromOrder(order: Order): LiveFix | null {
  if (order.current_location_lat == null || order.current_location_lng == null) return null;
  const lat = Number(order.current_location_lat);
  const lng = Number(order.current_location_lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng, at: order.driver_last_seen_at ?? undefined };
}

/** Merge polling history with live points without rolling the route backwards. */
export function mergeLocationTracks(
  current: TrackPoint[],
  incoming: TrackPoint[],
  maxPoints = 200,
): TrackPoint[] {
  const byKey = new Map<string, TrackPoint>();
  for (const track of [...current, ...incoming]) {
    const key = `${track.timestamp}|${Number(track.lat).toFixed(7)}|${Number(track.lng).toFixed(7)}`;
    if (!byKey.has(key)) byKey.set(key, track);
  }
  return [...byKey.values()]
    .sort((a, b) => (trackingTimestampMs(b.timestamp) ?? 0) - (trackingTimestampMs(a.timestamp) ?? 0))
    .slice(0, maxPoints);
}

export function appendLiveTrackPoint(
  tracks: TrackPoint[],
  fix: LiveFix,
  maxPoints = 200,
): TrackPoint[] {
  const timestamp = fix.at || new Date().toISOString();
  const last = tracks[0];
  const lastAt = trackingTimestampMs(last?.timestamp);
  const nextAt = trackingTimestampMs(timestamp);
  if (lastAt != null && nextAt != null && nextAt < lastAt) return tracks;
  if (
    last &&
    Number(last.lat) === fix.lat &&
    Number(last.lng) === fix.lng &&
    last.timestamp === timestamp
  ) {
    return tracks;
  }
  const next: TrackPoint = {
    id: Date.now(),
    lat: String(fix.lat),
    lng: String(fix.lng),
    timestamp,
  };
  return [next, ...tracks].slice(0, maxPoints);
}

/** Reject older public-share polls that arrive out of order. */
export function isNewerPublicShare(
  current: { driver_last_seen_at?: string | null; updated_at?: string } | null,
  incoming: { driver_last_seen_at?: string | null; updated_at?: string },
): boolean {
  if (!current) return true;
  const cur = trackingTimestampMs(current.driver_last_seen_at || current.updated_at);
  const next = trackingTimestampMs(incoming.driver_last_seen_at || incoming.updated_at);
  if (cur == null || next == null) return true;
  return next >= cur;
}

/** Events that require a full order refresh (status / money / stops / SOS). */
export const ORDER_REFRESH_EVENTS = new Set([
  'order_status_changed',
  'order_payment_updated',
  'order_client_payment_confirmed',
  'order_client_payment_reported',
  'order_pod_submitted',
  'order_delivery_confirmed',
  'route_stop_arrived',
  'route_stop_completed',
  'driver_sos',
  'stop_alert',
]);
