/**
 * Chat realtime channel, wire-compatible with the mobile app
 * (mobile/src/services/websocketService.ts + realtimeChannelService.ts):
 *
 *   1. POST /api/chats/ws-ticket/            -> { ticket, expires_in }  (one-shot, 60 s)
 *   2. WebSocket <same origin>/ws/chat/<id>/?ticket=<ticket>
 *   3. server -> client: new_message | typing | user_status | pong
 *      client -> server: ping | typing | read_receipt
 *
 * The channel polls REST while the socket is down and once after every
 * (re)connect / disconnect to fill the gap, exactly like the mobile channel.
 */
import { api } from '../api/client';
import type { Message } from '../api/types';

export type ChatSocketEvent =
  | { type: 'new_message'; message: Message }
  | { type: 'typing'; user_id: number; user_name: string; is_typing: boolean }
  | { type: 'user_status'; user_id: number; status: 'online' | 'offline' };

export interface ChatChannelOptions {
  chatId: number;
  onEvent: (event: ChatSocketEvent) => void;
  /** REST refresh: runs on an interval while the socket is down and once per (re)connect/disconnect. */
  onPoll: () => void | Promise<void>;
  onConnectionChange?: (connected: boolean) => void;
  pollIntervalMs?: number;
}

export interface ChatChannel {
  sendTyping: (isTyping: boolean) => void;
  sendReadReceipt: (messageId: number) => void;
  isConnected: () => boolean;
  stop: () => void;
}

const HEARTBEAT_MS = 20_000;
const PONG_TIMEOUT_MS = 10_000;
const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 15_000; // same cap as mobile REALTIME_RECONNECT_MAX_DELAY_MS

/** ws(s)://host of the API: VITE_API_BASE_URL when set, otherwise the page origin (proxied). */
function wsOrigin(): string {
  const base = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '');
  const url = new URL(base || window.location.origin);
  return `${url.protocol === 'https:' ? 'wss:' : 'ws:'}//${url.host}`;
}

export function chatSocketUrl(chatId: number, ticket: string): string {
  return `${wsOrigin()}/ws/chat/${chatId}/?ticket=${encodeURIComponent(ticket)}`;
}

/* ---- tiny app-wide bus so other parts (tab badges) can react to chat activity ---- */

export type ChatActivity = { chatId: number; kind: 'message' | 'read' };
const activityListeners = new Set<(a: ChatActivity) => void>();

export function onChatActivity(cb: (a: ChatActivity) => void): () => void {
  activityListeners.add(cb);
  return () => activityListeners.delete(cb);
}

export function emitChatActivity(a: ChatActivity) {
  activityListeners.forEach((cb) => {
    try {
      cb(a);
    } catch {
      /* listener errors must not break the socket */
    }
  });
}

/* ---- channel ---- */

export function openChatChannel(options: ChatChannelOptions): ChatChannel {
  const { chatId, onEvent, onPoll, onConnectionChange, pollIntervalMs = 5000 } = options;

  let ws: WebSocket | null = null;
  let running = true;
  let connecting = false;
  let attempts = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let pongTimer: ReturnType<typeof setTimeout> | null = null;
  let pollInFlight = false;
  const seen: number[] = [];

  const visible = () => document.visibilityState === 'visible';
  const isConnected = () => ws !== null && ws.readyState === WebSocket.OPEN;

  const runPoll = async (force = false) => {
    if (!running || pollInFlight || !visible()) return;
    if (!force && isConnected()) return;
    pollInFlight = true;
    try {
      await onPoll();
    } catch {
      /* the screen shows its own errors */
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
      const socket = new WebSocket(chatSocketUrl(chatId, ticket));
      ws = socket;

      socket.onopen = () => {
        if (ws !== socket) return detach(socket);
        attempts = 0;
        startHeartbeat();
        onConnectionChange?.(true);
        void runPoll(true); // fill the gap between the last poll and the handshake
      };

      socket.onmessage = (ev) => {
        if (ws !== socket) return;
        let data: { type?: string; message?: Message } & Record<string, unknown>;
        try {
          data = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        if (data.type === 'pong') return clearPong();
        if (data.type === 'new_message') {
          const id = data.message?.id;
          if (!id || seen.includes(id)) return;
          seen.push(id);
          if (seen.length > 200) seen.shift();
          emitChatActivity({ chatId, kind: 'message' });
        }
        if (data.type === 'new_message' || data.type === 'typing' || data.type === 'user_status') {
          onEvent(data as ChatSocketEvent);
        }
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

  // REST fallback while the socket is down.
  const pollTimer = setInterval(() => void runPoll(), pollIntervalMs);

  // Telegram/WebView backgrounding: drop the socket while hidden, reconnect + catch up on return.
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

  const send = (payload: unknown) => {
    if (isConnected()) ws!.send(JSON.stringify(payload));
  };

  return {
    sendTyping: (isTyping) => send({ type: 'typing', is_typing: isTyping }),
    sendReadReceipt: (messageId) => send({ type: 'read_receipt', message_id: messageId }),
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
