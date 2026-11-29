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
  requestContact(cb: (ok: boolean, result?: { response?: string }) => void): void;
  showConfirm(message: string, cb: (ok: boolean) => void): void;
  showAlert(message: string, cb?: () => void): void;
  openLink(url: string): void;
  onEvent(event: string, cb: (...args: unknown[]) => void): void;
  offEvent(event: string, cb: (...args: unknown[]) => void): void;
  BackButton: TgButton;
  MainButton: TgMainButton;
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
