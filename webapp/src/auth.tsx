import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, ApiError, hasSession, onSessionExpired, setTokens } from './api/client';
import type { User } from './api/types';
import { insideTelegram, tg } from './telegram';

type Status = 'loading' | 'ready' | 'anonymous';

interface AuthState {
  status: Status;
  user: User | null;
  /** Error code from the last Telegram attempt (phone_required, account_not_found, ...). */
  telegramCode: string | null;
  telegramError: unknown;
  loginWithTelegram: (extra?: TelegramExtra) => Promise<void>;
  loginWithPassword: (phone: string, password: string) => Promise<void>;
  refreshUser: () => Promise<void>;
  logout: () => void;
}

export interface TelegramExtra {
  contact?: string;
  mode?: 'login' | 'register';
  is_driver?: boolean;
  company_inn?: string;
}

interface TokenResponse {
  user: User;
  access: string;
  refresh: string;
}

const AuthContext = createContext<AuthState | null>(null);

function deviceId(): string {
  const key = 'lg.device';
  try {
    let id = localStorage.getItem(key);
    if (!id) {
      id = `webapp-${crypto.randomUUID?.() ?? Date.now().toString(36)}`;
      localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return `webapp-${Date.now().toString(36)}`;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<User | null>(null);
  const [telegramCode, setTelegramCode] = useState<string | null>(null);
  const [telegramError, setTelegramError] = useState<unknown>(null);
  const [contact, setContact] = useState<string | undefined>();

  const accept = useCallback((data: TokenResponse) => {
    setTokens(data.access, data.refresh);
    setUser(data.user);
    setTelegramCode(null);
    setTelegramError(null);
    setStatus('ready');
  }, []);

  const loginWithTelegram = useCallback(
    async (extra: TelegramExtra = {}) => {
      if (!tg?.initData) return;
      const signedContact = extra.contact ?? contact;
      if (extra.contact) setContact(extra.contact);
      try {
        const data = await api<TokenResponse>('/auth/telegram/webapp/', {
          method: 'POST',
          auth: false,
          body: {
            init_data: tg.initData,
            contact: signedContact,
            mode: extra.mode ?? 'login',
            is_driver: extra.is_driver,
            company_inn: extra.company_inn,
            device_id: deviceId(),
          },
        });
        accept(data);
      } catch (e) {
        setTelegramCode(e instanceof ApiError ? e.code ?? null : null);
        setTelegramError(e);
        setStatus('anonymous');
        throw e;
      }
    },
    [accept, contact],
  );

  const loginWithPassword = useCallback(
    async (phone: string, password: string) => {
      const data = await api<TokenResponse>('/auth/login/', {
        method: 'POST',
        auth: false,
        body: { phone, password, device_id: deviceId() },
      });
      accept(data);
    },
    [accept],
  );

  const refreshUser = useCallback(async () => {
    setUser(await api<User>('/auth/me/'));
  }, []);

  const logout = useCallback(() => {
    setTokens(null, null);
    setUser(null);
    setStatus('anonymous');
  }, []);

  useEffect(() => {
    onSessionExpired(() => {
      setUser(null);
      setStatus('anonymous');
    });
    (async () => {
      if (hasSession()) {
        try {
          setUser(await api<User>('/auth/me/'));
          setStatus('ready');
          return;
        } catch {
          setTokens(null, null);
        }
      }
      if (insideTelegram) {
        await loginWithTelegram().catch(() => undefined);
      } else {
        setStatus('anonymous');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <AuthContext.Provider
      value={{
        status,
        user,
        telegramCode,
        telegramError,
        loginWithTelegram,
        loginWithPassword,
        refreshUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
