/** Thin, typed wrapper over window.Telegram.WebApp (loaded from telegram-web-app.js). */

interface TgButton {
  show(): void;
  hide(): void;
  onClick(cb: () => void): void;
  offClick(cb: () => void): void;
}

interface TgMainButton extends TgButton {
  setText(text: string): void;
  enable(): void;
  disable(): void;
  showProgress(leaveActive?: boolean): void;
  hideProgress(): void;
}

interface TgLocationData {
  latitude: number;
  longitude: number;
  altitude?: number | null;
  course?: number | null;
  speed?: number | null;
  horizontal_accuracy?: number | null;
  vertical_accuracy?: number | null;
}

interface TgLocationManager {
  isInited: boolean;
  isLocationAvailable: boolean;
  isAccessRequested: boolean;
  isAccessGranted: boolean;
  init(cb?: () => void): TgLocationManager;
  getLocation(cb: (data: TgLocationData | null) => void): TgLocationManager;
  openSettings(): TgLocationManager;
}

interface TgWebApp {
  initData: string;
  initDataUnsafe: { user?: { id: number; first_name?: string; language_code?: string } };
  colorScheme: 'light' | 'dark';
  version: string;
  platform: string;
  ready(): void;
  expand(): void;
  close(): void;
  isVersionAtLeast(version: string): boolean;
  enableClosingConfirmation(): void;
  disableClosingConfirmation(): void;
  disableVerticalSwipes(): void;
  enableVerticalSwipes(): void;
  requestContact(cb: (ok: boolean, result?: { response?: string }) => void): void;
  showConfirm(message: string, cb: (ok: boolean) => void): void;
  showAlert(message: string, cb?: () => void): void;
  openLink(url: string): void;
  /** Opens a t.me link natively (share sheet, bot, chat) — Bot API 6.1+. */
  openTelegramLink?(url: string): void;
  onEvent(event: string, cb: (...args: unknown[]) => void): void;
  offEvent(event: string, cb: (...args: unknown[]) => void): void;
  BackButton: TgButton;
  MainButton: TgMainButton;
  LocationManager?: TgLocationManager;
  HapticFeedback: {
    impactOccurred(style: 'light' | 'medium' | 'heavy'): void;
    notificationOccurred(type: 'error' | 'success' | 'warning'): void;
  };
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TgWebApp };
  }
}

export const tg: TgWebApp | undefined = window.Telegram?.WebApp;

/** True only when opened inside Telegram (initData is present and signed). */
export const insideTelegram = Boolean(tg && tg.initData);

export function initTelegram() {
  if (!insideTelegram || !tg) return;
  tg.ready();
  tg.expand();
}

export function haptic(kind: 'success' | 'error' | 'light' = 'light') {
  if (!insideTelegram || !tg) return;
  try {
    if (kind === 'light') tg.HapticFeedback.impactOccurred('light');
    else tg.HapticFeedback.notificationOccurred(kind);
  } catch {
    /* older clients */
  }
}

export function confirmDialog(message: string): Promise<boolean> {
  if (insideTelegram && tg) {
    return new Promise((resolve) => tg.showConfirm(message, resolve));
  }
  return Promise.resolve(window.confirm(message));
}

/** Ask Telegram to share the user's phone; resolves to the signed contact payload. */
export function requestContact(): Promise<string | null> {
  if (!insideTelegram || !tg) return Promise.resolve(null);
  return new Promise((resolve) => {
    tg.requestContact((ok, result) => resolve(ok && result?.response ? result.response : null));
  });
}

/** Open a payment page or other external URL (Telegram keeps the Mini App open). */
export function openExternal(url: string) {
  if (insideTelegram && tg) tg.openLink(url);
  else window.open(url, '_blank', 'noopener');
}

/** Open a https://t.me/… link inside Telegram (share sheet, chats). Returns false outside Telegram. */
export function openTelegramLink(url: string): boolean {
  if (!insideTelegram || !tg) return false;
  try {
    if (typeof tg.openTelegramLink === 'function') {
      tg.openTelegramLink(url);
      return true;
    }
    tg.openLink(url);
    return true;
  } catch {
    return false;
  }
}

/**
 * Go to the bot's own chat. The Mini App is opened from that chat, so
 * openTelegramLink to it does nothing visible: Telegram keeps the Mini App on
 * top. Closing the Mini App right after reveals the chat underneath.
 */
export function openOwnBotChat(url: string): void {
  if (!insideTelegram || !tg) {
    window.open(url, '_blank', 'noopener');
    return;
  }
  try {
    tg.disableClosingConfirmation();
  } catch {
    /* older clients */
  }
  openTelegramLink(url);
  window.setTimeout(() => tg?.close(), 300);
}

/** Ask before closing while a trip is active (Bot API 6.2+). */
export function enableClosingConfirmation() {
  try {
    tg?.enableClosingConfirmation?.();
  } catch {
    /* older clients */
  }
}

export function disableClosingConfirmation() {
  try {
    tg?.disableClosingConfirmation?.();
  } catch {
    /* older clients */
  }
}

/** Reduce accidental swipe-close while GPS is active (Bot API 7.7+). */
export function disableVerticalSwipes() {
  try {
    tg?.disableVerticalSwipes?.();
  } catch {
    /* older clients */
  }
}

export function enableVerticalSwipes() {
  try {
    tg?.enableVerticalSwipes?.();
  } catch {
    /* older clients */
  }
}

/**
 * Bot API 8.0+ LocationManager — more reliable permission than browser GPS inside Telegram.
 * Falls back to null when unavailable so callers can use navigator.geolocation.
 */
export function requestTelegramLocation(): Promise<{
  latitude: number;
  longitude: number;
  speed: number | null;
  course: number | null;
} | null> {
  const lm = tg?.LocationManager;
  if (!insideTelegram || !tg || !lm || !tg.isVersionAtLeast?.('8.0')) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const finish = (data: TgLocationData | null) => {
      if (!data || typeof data.latitude !== 'number' || typeof data.longitude !== 'number') {
        resolve(null);
        return;
      }
      resolve({
        latitude: data.latitude,
        longitude: data.longitude,
        speed: typeof data.speed === 'number' ? data.speed : null,
        course: typeof data.course === 'number' ? data.course : null,
      });
    };
    try {
      const run = () => {
        try {
          lm.getLocation(finish);
        } catch {
          resolve(null);
        }
      };
      if (lm.isInited) run();
      else lm.init(run);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Parse Telegram WebApp start_param or URL hash query for deep-linking.
 * Returns a path to navigate to, e.g. "/orders/123" for start_param "order_123".
 */
export function parseDeepLink(): string | null {
  // 1. Try Telegram initDataUnsafe.start_param
  const startParam = tg?.initDataUnsafe && (tg.initDataUnsafe as Record<string, unknown>).start_param;
  if (typeof startParam === 'string' && startParam) {
    return resolveDeepLink(startParam);
  }
  // 2. Try URL hash query ?startapp= (some Telegram clients) and Telegram's own
  //    tgWebAppStartParam (passed in the query or the hash of direct links).
  try {
    const search = new URLSearchParams(window.location.search);
    const fromSearch = search.get('tgWebAppStartParam') || search.get('startapp');
    if (fromSearch) return resolveDeepLink(fromSearch);
    const tgHash = window.location.hash.match(/[#&?]tgWebAppStartParam=([^&]+)/);
    if (tgHash) return resolveDeepLink(decodeURIComponent(tgHash[1]));
    const hash = window.location.hash;
    const qIdx = hash.indexOf('?');
    if (qIdx >= 0) {
      const params = new URLSearchParams(hash.slice(qIdx + 1));
      const sa = params.get('startapp') || params.get('start_param');
      if (sa) return resolveDeepLink(sa);
    }
  } catch {
    /* ignore */
  }
  return null;
}

/** Map a start_param (ad_5, order_7, chat_3, track_TOKEN) to an in-app route. */
export function resolveDeepLink(param: string): string | null {
  // order_123 → /orders/123
  const orderMatch = param.match(/^order[_-]?(\d+)$/i);
  if (orderMatch) return `/orders/${orderMatch[1]}`;
  // ad_123 → /ads/123
  const adMatch = param.match(/^ad[_-]?(\d+)$/i);
  if (adMatch) return `/ads/${adMatch[1]}`;
  // chat_123 → /chats/123
  const chatMatch = param.match(/^chat[_-]?(\d+)$/i);
  if (chatMatch) return `/chats/${chatMatch[1]}`;
  // track_TOKEN → /track/TOKEN
  const trackMatch = param.match(/^track[_-](.+)$/i);
  if (trackMatch) return `/track/${trackMatch[1]}`;
  return null;
}
