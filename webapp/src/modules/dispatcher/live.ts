/**
 * Real-time helpers for the dispatcher operations screens.
 *
 * Mirrors mobile's realtimeChannelService: a WebSocket to /ws/dispatcher/tracking/ (authorised with a
 * one-off ticket from POST /chats/ws-ticket/) for instant driver positions and alerts, with REST
 * polling always running underneath — so the screens stay correct when the socket can't connect
 * (e.g. a proxy without WebSocket support or an origin the backend does not allow).
 */
import { useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { Dispatcher, type DriverLocation, type Presence } from './api';

/** Run `cb` every `ms` while the page is visible, and once right after it becomes visible again. */
export function useVisibleInterval(cb: () => void, ms: number, enabled = true) {
  const ref = useRef(cb);
  ref.current = cb;
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => document.visibilityState === 'visible' && ref.current(), ms);
    const onVis = () => document.visibilityState === 'visible' && ref.current();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [ms, enabled]);
}

/** Current time, re-rendered every `ms`. */
export function useNow(ms = 5000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

export type SocketState = 'connecting' | 'live' | 'off';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type LiveMessage = { type: string; [key: string]: any };

function wsBase(): string {
  const api = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '');
  const origin = api || window.location.origin;
  return origin.replace(/^http/, 'ws');
}

const MAX_ATTEMPTS = 5;

/** Dispatcher tracking WebSocket with ticket auth, ping keep-alive and limited reconnects. */
export function useDispatcherSocket(onMessage: (msg: LiveMessage) => void): SocketState {
  const [state, setState] = useState<SocketState>('connecting');
  const handler = useRef(onMessage);
  handler.current = onMessage;

  useEffect(() => {
    let ws: WebSocket | null = null;
    let stopped = false;
    let attempts = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let ping: ReturnType<typeof setInterval> | undefined;

    const schedule = () => {
      if (stopped) return;
      clearInterval(ping);
      if (attempts >= MAX_ATTEMPTS) {
        setState('off');
        return;
      }
      setState('connecting');
      retry = setTimeout(connect, Math.min(15000, 1500 * 2 ** attempts));
    };

    const connect = async () => {
      if (stopped) return;
      attempts += 1;
      try {
        const { ticket } = await Dispatcher.wsTicket();
        if (stopped) return;
        ws = new WebSocket(`${wsBase()}/ws/dispatcher/tracking/?ticket=${encodeURIComponent(ticket)}`);
      } catch {
        schedule();
        return;
      }
      ws.onopen = () => {
        attempts = 0;
        setState('live');
        ping = setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send('{"type":"ping"}'), 25000);
      };
      ws.onmessage = (e) => {
        try {
          const msg = JSON.parse(String(e.data)) as LiveMessage;
          if (msg && typeof msg.type === 'string' && msg.type !== 'pong') handler.current(msg);
        } catch {
          /* ignore malformed frames */
        }
      };
      ws.onclose = () => {
        ws = null;
        schedule();
      };
    };

    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearInterval(ping);
      ws?.close();
    };
  }, []);

  return state;
}

// ---- presence & geometry ----

export type PresenceLevel = 'online' | 'warning' | 'stale' | 'offline';

/** Same rules as mobile: trust the backend level, else derive from the last-seen age. */
export function presenceLevel(d: Pick<DriverLocation, 'driver_presence' | 'driver_last_seen_at' | 'location_updated_at'>, now: number): PresenceLevel {
  const lvl = d.driver_presence?.stale_level;
  if (lvl === 'online' || lvl === 'warning' || lvl === 'stale' || lvl === 'offline') return lvl;
  const seen = d.driver_last_seen_at || d.location_updated_at;
  if (!seen) return 'offline';
  const age = (now - Date.parse(seen)) / 1000;
  if (age <= 30) return 'online';
  if (age <= 60) return 'warning';
  if (age <= 180) return 'stale';
  return 'offline';
}

export const PRESENCE_TONE: Record<PresenceLevel, string> = {
  online: 'success',
  warning: 'warning',
  stale: 'danger',
  offline: 'muted',
};

export function presenceLabel(level: PresenceLevel): string {
  return {
    online: t('на связи'),
    warning: t('связь слабая'),
    stale: t('нет сигнала'),
    offline: t('офлайн'),
  }[level];
}

/** "12 с", "5 мин", "3 ч" — compact age for live data. */
export function ageShort(seconds: number): string {
  if (seconds < 60) return t('{n} с', { n: Math.max(0, Math.round(seconds)) });
  if (seconds < 3600) return t('{n} мин', { n: Math.round(seconds / 60) });
  return t('{n} ч', { n: Math.round(seconds / 3600) });
}

export function num(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

export function toPoints(list?: { lat?: unknown; lng?: unknown }[] | null): [number, number][] {
  const out: [number, number][] = [];
  for (const p of list ?? []) {
    const lat = num(p.lat);
    const lng = num(p.lng);
    if (lat != null && lng != null) out.push([lat, lng]);
  }
  return out;
}

/** A fresher WebSocket fix for a driver (applied only if not older than what we have). */
export interface LocationPatch {
  lat: number;
  lng: number;
  status_code?: string;
  updated_at?: string;
  driver_presence?: Presence | null;
  tracking_summary?: DriverLocation['tracking_summary'];
  estimated_eta_minutes?: number | null;
}

export function applyPatches(drivers: DriverLocation[], patches: Map<number, LocationPatch>): DriverLocation[] {
  if (!patches.size) return drivers;
  return drivers.map((d) => {
    const p = patches.get(d.driver.id);
    if (!p) return d;
    const prev = Date.parse(d.driver_last_seen_at || d.location_updated_at || '');
    const next = Date.parse(p.updated_at || '');
    if (Number.isFinite(prev) && Number.isFinite(next) && next < prev) return d;
    return {
      ...d,
      order: d.order && p.status_code ? { ...d.order, status: { ...d.order.status, code: p.status_code } } : d.order,
      location: { lat: p.lat, lng: p.lng },
      location_updated_at: p.updated_at || d.location_updated_at,
      driver_last_seen_at: p.updated_at || d.driver_last_seen_at,
      driver_presence: p.driver_presence ?? { status: 'online', stale_level: 'online', age_seconds: 0 },
      tracking_summary: p.tracking_summary ?? d.tracking_summary,
      estimated_eta_minutes: p.estimated_eta_minutes !== undefined ? p.estimated_eta_minutes : d.estimated_eta_minutes,
    };
  });
}
