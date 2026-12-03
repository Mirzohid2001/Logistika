import { afterEach, describe, expect, it, vi } from 'vitest';
import { miniAppLink, telegramShareUrl } from './share';
import { resolveDeepLink } from './telegram';
import { usableHint, type PriceHint } from './api/growth';

describe('share links', () => {
  it('builds a Mini App deep link with the short name', () => {
    expect(miniAppLink('ad_42', { bot: 'logivo_bot', shortName: 'app' })).toBe(
      'https://t.me/logivo_bot/app?startapp=ad_42',
    );
  });

  it('falls back to the bot main app when the short name is empty', () => {
    expect(miniAppLink('order_7', { bot: 'logivo_bot', shortName: '' })).toBe('https://t.me/logivo_bot?startapp=order_7');
  });

  it('uses the env defaults and strips characters Telegram rejects', () => {
    expect(miniAppLink('ad 5!')).toBe('https://t.me/logivo_bot/app?startapp=ad5');
    expect(miniAppLink()).toBe('https://t.me/logivo_bot/app');
  });

  it('builds the Telegram share sheet URL', () => {
    expect(telegramShareUrl('https://t.me/b/app?startapp=ad_1', 'Груз: A → B')).toBe(
      'https://t.me/share/url?url=https%3A%2F%2Ft.me%2Fb%2Fapp%3Fstartapp%3Dad_1&text=%D0%93%D1%80%D1%83%D0%B7%3A%20A%20%E2%86%92%20B',
    );
  });
});

describe('shareLink', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
    delete window.Telegram;
  });

  it('opens the Telegram share sheet inside the Mini App', async () => {
    vi.resetModules();
    const openTelegramLink = vi.fn();
    window.Telegram = {
      WebApp: { initData: 'signed', initDataUnsafe: {}, openTelegramLink, HapticFeedback: { impactOccurred: vi.fn() } },
    } as never;
    const { shareLink } = await import('./share');
    await expect(shareLink({ url: 'https://t.me/x/app?startapp=ad_1', text: 'hi' })).resolves.toBe('telegram');
    expect(openTelegramLink).toHaveBeenCalledWith(
      'https://t.me/share/url?url=https%3A%2F%2Ft.me%2Fx%2Fapp%3Fstartapp%3Dad_1&text=hi',
    );
  });

  it('copies to the clipboard outside Telegram without navigator.share', async () => {
    vi.resetModules();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, share: undefined, clipboard: { writeText } });
    const { shareLink } = await import('./share');
    await expect(shareLink({ url: 'https://x.test/a', text: 'Груз' })).resolves.toBe('copied');
    expect(writeText).toHaveBeenCalledWith('Груз\nhttps://x.test/a');
  });

  it('uses the system share sheet when available', async () => {
    vi.resetModules();
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, share });
    const { shareLink } = await import('./share');
    await expect(shareLink({ url: 'https://x.test/a', text: 't', title: 'T' })).resolves.toBe('native');
    expect(share).toHaveBeenCalledWith({ title: 'T', text: 't', url: 'https://x.test/a' });
  });
});

describe('deep links', () => {
  it('maps start params to routes', () => {
    expect(resolveDeepLink('ad_12')).toBe('/ads/12');
    expect(resolveDeepLink('order_7')).toBe('/orders/7');
    expect(resolveDeepLink('chat_3')).toBe('/chats/3');
    expect(resolveDeepLink('track_abcDEF-1')).toBe('/track/abcDEF-1');
    expect(resolveDeepLink('something')).toBeNull();
  });
});

describe('price hint visibility', () => {
  const base: PriceHint = { count: 5, currency: 'UZS', median: 2000000, p25: 1800000, p75: 2400000, basis: 'orders' };
  it('shows only with ≥3 samples and a real basis', () => {
    expect(usableHint(base)).toBe(true);
    expect(usableHint({ ...base, basis: 'ads' })).toBe(true);
    expect(usableHint({ ...base, count: 2 })).toBe(false);
    expect(usableHint({ ...base, basis: 'none' })).toBe(false);
    expect(usableHint({ ...base, median: null })).toBe(false);
    expect(usableHint(null)).toBe(false);
  });
});

describe('Uzbek Cyrillic UI', () => {
  afterEach(() => localStorage.clear());

  it('transliterates the Latin dictionary and talks to the API in uz', async () => {
    vi.resetModules();
    localStorage.setItem('lg.lang', 'uz-Cyrl');
    const { t, lang, apiLang, LANGS, formatDate } = await import('./i18n');
    expect(lang).toBe('uz-Cyrl');
    expect(apiLang).toBe('uz');
    expect(LANGS.map((l) => l.id)).toContain('uz-Cyrl');
    expect(t('Заказы')).toBe('Буюртмалар');
    expect(t('Заказ №{id}', { id: 7 })).toBe('Буюртма №7');
    expect(formatDate(new Date(2026, 10, 29), { month: 'long', year: true })).toBe('29-ноябр, 2026');
  });

  it('sends Accept-Language: uz for the Cyrillic UI', async () => {
    vi.resetModules();
    localStorage.setItem('lg.lang', 'uz-Cyrl');
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { api } = await import('./api/client');
    await api('/x/');
    expect((fetchMock.mock.calls[0][1] as RequestInit & { headers: Record<string, string> }).headers['Accept-Language']).toBe('uz');
    vi.unstubAllGlobals();
  });
});
