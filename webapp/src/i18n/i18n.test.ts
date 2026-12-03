import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The language is fixed at import time, so each test imports a fresh module copy. */
async function loadI18n(lang: 'ru' | 'uz' | 'en') {
  vi.resetModules();
  localStorage.setItem('lg.lang', lang);
  return import('./index');
}

describe('i18n', () => {
  beforeEach(() => localStorage.clear());

  it('returns Russian source text in ru and interpolates placeholders', async () => {
    const { t, lang } = await loadI18n('ru');
    expect(lang).toBe('ru');
    expect(t('Заказ №{id}', { id: 7 })).toBe('Заказ №7');
  });

  it('translates to Uzbek and keeps placeholders working', async () => {
    const { t } = await loadI18n('uz');
    expect(t('Заказы')).toBe('Buyurtmalar');
    expect(t('Заказ №{id}', { id: 7 })).toBe('Buyurtma №7');
  });

  it('falls back to the Russian text for unknown keys', async () => {
    const { t } = await loadI18n('uz');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(t('Несуществующая строка')).toBe('Несуществующая строка');
  });

  it('picks Uzbek from the Telegram language when nothing is saved', async () => {
    vi.resetModules();
    window.Telegram = { WebApp: { initDataUnsafe: { user: { id: 1, language_code: 'uz' } } } } as never;
    try {
      const { lang } = await import('./index');
      expect(lang).toBe('uz');
    } finally {
      delete window.Telegram;
    }
  });

  it('formats Uzbek dates by hand (browsers lack Uzbek month names)', async () => {
    const { formatDate } = await loadI18n('uz');
    const d = new Date(2026, 10, 29, 20, 19);
    expect(formatDate(d)).toBe('29-noy');
    expect(formatDate(d, { month: 'long', year: true })).toBe('29-noyabr, 2026');
    expect(formatDate(d, { time: true })).toBe('29-noy, 20:19');
  });

  it('formats Russian dates with Intl', async () => {
    const { formatDate } = await loadI18n('ru');
    expect(formatDate(new Date(2026, 10, 29))).toMatch(/^29 нояб/);
  });

  it('setLang saves the choice and reloads', async () => {
    const { setLang } = await loadI18n('ru');
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    setLang('uz');
    expect(localStorage.getItem('lg.lang')).toBe('uz');
    expect(reload).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
