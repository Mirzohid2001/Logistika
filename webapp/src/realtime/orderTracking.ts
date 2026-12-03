/**
 * Order tracking realtime channel — same protocol as mobile
 * (mobile realtimeChannelService + ws/orders/{id}/tracking/).
 *
 * Auth: one-shot POST /api/chats/ws-ticket/ → ?ticket= (shared WS middleware).
 * Server events: location_update, order_status_changed, route_stop_*, stop_alert,
 * route_deviation, geofence_event, driver_sos, …
 * Client: ping → pong. REST poll fills gaps while the socket is down.
 */
import { api } from '../api/client';
import type { Order } from '../api/types';

export type OrderTrackingEvent =
  | {
      type: 'location_update';
      order_id: number;
      driver_id?: number;
      lat: number;
      lng: number;
      speed_mps?: number | null;
      heading?: number | null;
      updated_at?: string;
      status_code?: string;
      estimated_eta_minutes?: number | null;
      driver_last_seen_at?: string | null;
      driver_presence?: Order['driver_presence'];
      tracking_summary?: unknown;
    }
  | { type: 'order_status_changed'; order_id: number; status_code?: string; updated_at?: string; message?: string }
  | { type: 'order_payment_updated'; order_id: number }
  | { type: 'order_client_payment_confirmed'; order_id: number }
  | { type: 'order_client_payment_reported'; order_id: number }
  | { type: 'order_pod_submitted'; order_id: number }
  | { type: 'order_delivery_confirmed'; order_id: number }
  | { type: 'route_stop_arrived'; order_id: number }
  | { type: 'route_stop_completed'; order_id: number }
  | { type: 'stop_alert'; order_id: number; message?: string; level?: string }
  | {
      type: 'route_deviation';
      order_id: number;
      message?: string;
      distance_meters?: number;
      threshold_meters?: number;
    }
  | { type: 'geofence_event'; order_id: number; message?: string; event?: string }
  | { type: 'driver_sos'; order_id: number }
  | { type: 'pong' };

export interface OrderTrackingChannelOptions {
  orderId: number;
  onEvent: (event: OrderTrackingEvent) => void;
  onPoll: () => void | Promise<void>;
  onConnectionChange?: (connected: boolean) => void;
  /** Fallback REST poll while socket is down (mobile uses ~1–5s; we use 5s). */
  pollIntervalMs?: number;
}

export interface OrderTrackingChannel {
  isConnected: () => boolean;
  stop: () => void;
}

const HEARTBEAT_MS = 20_000;
const PONG_TIMEOUT_MS = 10_000;
const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 15_000;

function wsOrigin(): string {
  const base = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '');
  const url = new URL(base || window.location.origin);
  return `${url.protocol === 'https:' ? 'wss:' : 'ws:'}//${url.host}`;
}

export function orderTrackingSocketUrl(orderId: number, ticket: string): string {
  return `${wsOrigin()}/ws/orders/${orderId}/tracking/?ticket=${encodeURIComponent(ticket)}`;
}

export function openOrderTrackingChannel(options: OrderTrackingChannelOptions): OrderTrackingChannel {
  const { orderId, onEvent, onPoll, onConnectionChange, pollIntervalMs = 5_000 } = options;

  let ws: WebSocket | null = null;
  let running = true;
  let connecting = false;
  let attempts = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let pongTimer: ReturnType<typeof setTimeout> | null = null;
  let pollInFlight = false;

  const visible = () => document.visibilityState === 'visible';
  const isConnected = () => ws !== null && ws.readyState === WebSocket.OPEN;

  const runPoll = async (force = false) => {
    if (!running || pollInFlight || !visible()) return;
    if (!force && isConnected()) return;
    pollInFlight = true;
    try {
      await onPoll();
    } catch {
      /* screen handles errors */
    } finally {
      pollInFlight = false;
    }
  };

  const clearPong = () => {
    if (pongTimer) clearTimeout(pongTimer);
    pongTimer = null;
  };
  const stopHeartbeat = () => {
    if (heartbeat) clearInterval(heartbeat);
    heartbeat = null;
    clearPong();
  };
  const startHeartbeat = () => {
    stopHeartbeat();
    heartbeat = setInterval(() => {
      if (!isConnected()) return;
      ws!.send(JSON.stringify({ type: 'ping' }));
      clearPong();
      pongTimer = setTimeout(() => ws?.close(), PONG_TIMEOUT_MS);
    }, HEARTBEAT_MS);
  };

  const scheduleReconnect = () => {
    if (!running || !visible() || reconnectTimer) return;
    attempts += 1;
    const delay = Math.min(RECONNECT_BASE_MS * 2 ** Math.min(attempts - 1, 10), RECONNECT_MAX_MS);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      void connect();
    }, delay);
  };

  const detach = (socket: WebSocket) => {
    socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
    if (socket.readyState < WebSocket.CLOSING) socket.close();
  };

  async function connect() {
    if (!running || !visible() || connecting) return;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    connecting = true;
    try {
      const { ticket } = await api<{ ticket: string; expires_in: number }>('/chats/ws-ticket/', {
        method: 'POST',
        body: {},
      });
      if (!running || !visible()) return;
      const socket = new WebSocket(orderTrackingSocketUrl(orderId, ticket));
      ws = socket;

      socket.onopen = () => {
        if (ws !== socket) return detach(socket);
        attempts = 0;
        startHeartbeat();
        onConnectionChange?.(true);
        void runPoll(true);
      };

      socket.onmessage = (ev) => {
        if (ws !== socket) return;
        let data: OrderTrackingEvent;
        try {
          data = JSON.parse(String(ev.data)) as OrderTrackingEvent;
        } catch {
          return;
        }
        if ((data as { type?: string }).type === 'pong') return clearPong();
        if (data?.type) onEvent(data);
      };

      socket.onerror = () => {
        if (ws === socket && socket.readyState < WebSocket.CLOSING) socket.close();
      };

      socket.onclose = () => {
        if (ws !== socket) return;
        ws = null;
        stopHeartbeat();
        onConnectionChange?.(false);
        void runPoll(true);
        scheduleReconnect();
      };
    } catch {
      scheduleReconnect();
    } finally {
      connecting = false;
    }
  }

  const pollTimer = setInterval(() => void runPoll(), pollIntervalMs);

  const onVisibility = () => {
    if (!running) return;
    if (visible()) {
      attempts = 0;
      void runPoll(true);
      void connect();
    } else {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = null;
      stopHeartbeat();
      if (ws) {
        const socket = ws;
        ws = null;
        detach(socket);
        onConnectionChange?.(false);
      }
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  void connect();

  return {
    isConnected,
    stop: () => {
      running = false;
      clearInterval(pollTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = null;
      stopHeartbeat();
      document.removeEventListener('visibilitychange', onVisibility);
      if (ws) {
        const socket = ws;
        ws = null;
        detach(socket);
      }
    },
  };
}
