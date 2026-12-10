import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiError, hasSession, onSessionExpired, setTokens } from './api/client';
import type { User } from './api/types';
import { stopDriverLocationSession } from './realtime/driverLocationSession';
import { Auth, type AuthTokens, type RegisterInput } from './api/endpoints';
import { insideTelegram, tg } from './telegram';
import { captureReferral, clearReferral, storedReferral } from './screens/account/logic';
import {
  canSwitchMarketplaceRole,
  resolveMarketplaceRole,
  setStoredMarketplaceRole,
  type MarketplaceRole,
} from './utils/marketplaceRole';

type Status = 'loading' | 'ready' | 'anonymous';

interface AuthState {
  status: Status;
  user: User | null;
  /** Active marketplace shell when user has both client and driver roles. */
  marketplaceRole: MarketplaceRole | null;
  canSwitchRole: boolean;
  setMarketplaceRole: (role: MarketplaceRole) => void;
  /** Error code from the last Telegram attempt (phone_required, account_not_found, ...). */
  telegramCode: string | null;
  telegramError: unknown;
  loginWithTelegram: (extra?: TelegramExtra) => Promise<void>;
  loginWithPassword: (phone: string, password: string) => Promise<void>;
  /** SMS-verified password sign-up (only when /auth/methods/ allows it). */
  registerWithPassword: (input: Omit<RegisterInput, 'device_id' | 'referral_code'>) => Promise<void>;
  refreshUser: () => Promise<void>;
  logout: () => void;
}

export interface TelegramExtra {
  contact?: string;
  mode?: 'login' | 'register';
  is_driver?: boolean;
  company_inn?: string;
}

type TokenResponse = AuthTokens;

/** Remember a referral code from the launch (start_param ref_<code>, ?ref=<code>). */
export function captureLaunchReferral(): string | null {
  const unsafe = tg?.initDataUnsafe as Record<string, unknown> | undefined;
  try {
    return captureReferral({
      startParam: unsafe?.start_param,
      search: window.location.search,
      hash: window.location.hash,
    });
  } catch {
    return storedReferral();
  }
}

const AuthContext = createContext<AuthState | null>(null);

/**
 * Set after an explicit logout. Inside Telegram the app would otherwise sign straight back in
 * from initData on the next open; with the flag it waits for "Войти через Telegram" instead.
 * Logout is client-side only, like in the mobile app (tokens are dropped; there is no API call).
 */
const LOGGED_OUT_KEY = 'lg.loggedOut';

function setLoggedOut(value: boolean) {
  try {
    if (value) localStorage.setItem(LOGGED_OUT_KEY, '1');
    else localStorage.removeItem(LOGGED_OUT_KEY);
  } catch {
    /* storage unavailable */
  }
}

export function wasLoggedOut(): boolean {
  try {
    return localStorage.getItem(LOGGED_OUT_KEY) === '1';
  } catch {
    return false;
  }
}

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
  const [marketplaceRole, setMarketplaceRoleState] = useState<MarketplaceRole | null>(null);
  const [telegramCode, setTelegramCode] = useState<string | null>(null);
  const [telegramError, setTelegramError] = useState<unknown>(null);
  const [contact, setContact] = useState<string | undefined>();

  const applyUser = useCallback((next: User | null) => {
    setUser(next);
    setMarketplaceRoleState(resolveMarketplaceRole(next));
  }, []);

  const accept = useCallback(
    (data: TokenResponse) => {
      setTokens(data.access, data.refresh);
      setLoggedOut(false);
      clearReferral();
      applyUser(data.user);
      setTelegramCode(null);
      setTelegramError(null);
      setStatus('ready');
    },
    [applyUser],
  );

  const setMarketplaceRole = useCallback(
    (role: MarketplaceRole) => {
      if (!canSwitchMarketplaceRole(user)) return;
      setStoredMarketplaceRole(role);
      setMarketplaceRoleState(role);
    },
    [user],
  );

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
            referral_code: storedReferral() ?? undefined,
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

  const registerWithPassword = useCallback(
    async (input: Omit<RegisterInput, 'device_id' | 'referral_code'>) => {
      const data = await Auth.register({
        ...input,
        device_id: deviceId(),
        referral_code: storedReferral() ?? undefined,
      });
      accept(data);
    },
    [accept],
  );

  const refreshUser = useCallback(async () => {
    applyUser(await api<User>('/auth/me/'));
  }, [applyUser]);

  const logout = useCallback(() => {
    stopDriverLocationSession();
    setLoggedOut(true);
    setTokens(null, null);
    applyUser(null);
    setStatus('anonymous');
  }, [applyUser]);

  useEffect(() => {
    captureLaunchReferral();
    onSessionExpired(() => {
      stopDriverLocationSession();
      applyUser(null);
      setStatus('anonymous');
    });
    (async () => {
      if (hasSession()) {
        try {
          applyUser(await api<User>('/auth/me/'));
          setStatus('ready');
          return;
        } catch {
          setTokens(null, null);
        }
      }
      if (insideTelegram && !wasLoggedOut()) {
        await loginWithTelegram().catch(() => undefined);
      } else {
        setStatus('anonymous');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value = useMemo(
    () => ({
      status,
      user,
      marketplaceRole,
      canSwitchRole: canSwitchMarketplaceRole(user),
      setMarketplaceRole,
      telegramCode,
      telegramError,
      loginWithTelegram,
      loginWithPassword,
      registerWithPassword,
      refreshUser,
      logout,
    }),
    [
      status,
      user,
      marketplaceRole,
      setMarketplaceRole,
      telegramCode,
      telegramError,
      loginWithTelegram,
      loginWithPassword,
      registerWithPassword,
      refreshUser,
      logout,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
