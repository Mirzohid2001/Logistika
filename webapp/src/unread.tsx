import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Chats, Notifications } from './api/endpoints';

interface Unread {
  notifications: number;
  chats: number;
  refresh: () => void;
}

const UnreadContext = createContext<Unread>({ notifications: 0, chats: 0, refresh: () => undefined });
const POLL_MS = 30_000;

/** Unread counters for the tab bar badges; polled while the Mini App is visible. */
export function UnreadProvider({ children }: { children: ReactNode }) {
  const [notifications, setNotifications] = useState(0);
  const [chats, setChats] = useState(0);

  const refresh = useCallback(() => {
    Notifications.unread()
      .then((r) => setNotifications(r.unread_count))
      .catch(() => undefined);
    Chats.list()
      .then((page) => setChats(page.results.reduce((sum, c) => sum + (c.unread_count || 0), 0)))
      .catch(() => undefined);
  }, []);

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

  return <UnreadContext.Provider value={{ notifications, chats, refresh }}>{children}</UnreadContext.Provider>;
}

export const useUnread = () => useContext(UnreadContext);
