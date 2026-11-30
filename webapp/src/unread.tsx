import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Chats, Notifications } from './api/endpoints';
import { onChatActivity } from './realtime/socket';

interface Unread {
  notifications: number;
  chats: number;
  refresh: () => void;
}

const UnreadContext = createContext<Unread>({ notifications: 0, chats: 0, refresh: () => undefined });
/**
 * Fallback polling. The backend has no per-user realtime channel (only per-chat sockets),
 * so badges for chats that are not open still come from REST.
 */
const POLL_MS = 30_000;
/** Coalesce bursts of socket events (message + read receipt) into one REST refresh. */
const ACTIVITY_DEBOUNCE_MS = 800;

/** Unread counters for the tab bar badges; polled while the Mini App is visible. */
export function UnreadProvider({ children }: { children: ReactNode }) {
  const [notifications, setNotifications] = useState(0);
  const [chats, setChats] = useState(0);

  const refreshChats = useCallback(() => {
    Chats.list()
      .then((page) => setChats(page.results.reduce((sum, c) => sum + (c.unread_count || 0), 0)))
      .catch(() => undefined);
  }, []);

  const refresh = useCallback(() => {
    Notifications.unread()
      .then((r) => setNotifications(r.unread_count))
      .catch(() => undefined);
    refreshChats();
  }, [refreshChats]);

  useEffect(() => {
    refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, POLL_MS);
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  // Live update from the open chat's WebSocket (new message / read receipt sent).
  useEffect(() => {
    let pending: ReturnType<typeof setTimeout> | null = null;
    const off = onChatActivity(() => {
      if (pending) clearTimeout(pending);
      pending = setTimeout(() => {
        pending = null;
        refreshChats();
      }, ACTIVITY_DEBOUNCE_MS);
    });
    return () => {
      off();
      if (pending) clearTimeout(pending);
    };
  }, [refreshChats]);

  return <UnreadContext.Provider value={{ notifications, chats, refresh }}>{children}</UnreadContext.Provider>;
}

export const useUnread = () => useContext(UnreadContext);
