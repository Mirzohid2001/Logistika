/**
 * Public share-link tracking channel — no JWT ticket.
 * Connects to /ws/orders/share/{token}/tracking/ (PublicOrderTrackingConsumer).
 * REST poll fills gaps while the socket is down (same pattern as authenticated tracking).
 */

export type PublicTrackingEvent =
  | {
      type: 'location_update';
      order_id: number;
      lat: number;
      lng: number;
      speed_mps?: number | null;
      heading?: number | null;
      updated_at?: string;
      status_code?: string;
      estimated_eta_minutes?: number | null;
      driver_last_seen_at?: string | null;
    }
  | { type: 'order_status_changed'; order_id: number; status_code?: string; updated_at?: string }
  | { type: 'pong' };

export interface PublicOrderTrackingChannelOptions {
  token: string;
  onEvent: (event: PublicTrackingEvent) => void;
  onPoll: () => void | Promise<void>;
  onConnectionChange?: (connected: boolean) => void;
  pollIntervalMs?: number;
}

export interface PublicOrderTrackingChannel {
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

export function publicOrderTrackingSocketUrl(token: string): string {
  return `${wsOrigin()}/ws/orders/share/${encodeURIComponent(token)}/tracking/`;
}

export function openPublicOrderTrackingChannel(
  options: PublicOrderTrackingChannelOptions,
): PublicOrderTrackingChannel {
  const { token, onEvent, onPoll, onConnectionChange, pollIntervalMs = 5_000 } = options;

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
      if (!running || !visible()) return;
      const socket = new WebSocket(publicOrderTrackingSocketUrl(token));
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
        let data: PublicTrackingEvent;
        try {
          data = JSON.parse(String(ev.data)) as PublicTrackingEvent;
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
