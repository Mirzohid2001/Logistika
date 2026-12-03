/**
 * Share links into the Mini App (t.me/<bot>/<app>?startapp=<param>) and a single
 * "share" action that works inside Telegram, in a mobile browser and on desktop.
 */
import { toast } from './components/ui';
import { t } from './i18n';
import { haptic, insideTelegram, openTelegramLink } from './telegram';

const env = import.meta.env as Record<string, string | undefined>;

/** Bot username without "@" (VITE_TELEGRAM_BOT). */
export const TELEGRAM_BOT = (env.VITE_TELEGRAM_BOT || 'logivo_bot').replace(/^@/, '');

/** Mini App short name from BotFather (VITE_TELEGRAM_APP_SHORT_NAME); empty → bot's main app. */
export const TELEGRAM_APP_SHORT_NAME = (
  env.VITE_TELEGRAM_APP_SHORT_NAME === undefined ? 'app' : env.VITE_TELEGRAM_APP_SHORT_NAME
)
  .trim()
  .replace(/^\/+|\/+$/g, '');

/**
 * https://t.me/<bot>/<short>?startapp=<param>, or https://t.me/<bot>?startapp=<param>
 * when no short name is configured (opens the bot's main Mini App).
 */
export function miniAppLink(
  param?: string,
  { bot = TELEGRAM_BOT, shortName = TELEGRAM_APP_SHORT_NAME }: { bot?: string; shortName?: string } = {},
): string {
  const base = shortName ? `https://t.me/${bot}/${shortName}` : `https://t.me/${bot}`;
  // start_param allows only [A-Za-z0-9_-], up to 512 chars.
  const safe = (param ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 512);
  return safe ? `${base}?startapp=${safe}` : base;
}

/** Telegram's share sheet: pick a chat and send url + text. */
export function telegramShareUrl(url: string, text?: string): string {
  const q = `url=${encodeURIComponent(url)}`;
  return `https://t.me/share/url?${q}${text ? `&text=${encodeURIComponent(text)}` : ''}`;
}

export type ShareResult = 'telegram' | 'native' | 'copied' | 'cancelled' | 'failed';

async function copy(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Share a link: Telegram share sheet inside the Mini App, the system sheet
 * (navigator.share) in mobile browsers, otherwise copy to the clipboard with a toast.
 */
export async function shareLink({
  url,
  text,
  title,
}: {
  url: string;
  text?: string;
  title?: string;
}): Promise<ShareResult> {
  if (insideTelegram && openTelegramLink(telegramShareUrl(url, text))) {
    haptic('light');
    return 'telegram';
  }
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url });
      haptic('success');
      return 'native';
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return 'cancelled';
      /* share sheet unavailable (desktop, permissions) → copy instead */
    }
  }
  const ok = await copy(text ? `${text}\n${url}` : url);
  if (ok) {
    haptic('success');
    toast(t('Ссылка скопирована'));
    return 'copied';
  }
  haptic('error');
  toast(t('Не удалось поделиться'));
  return 'failed';
}

/** Copy only (for an explicit "Копировать" button). */
export async function copyLink(text: string): Promise<boolean> {
  const ok = await copy(text);
  if (ok) {
    haptic('success');
    toast(t('Ссылка скопирована'));
  } else {
    haptic('error');
    toast(t('Не удалось скопировать'));
  }
  return ok;
}
