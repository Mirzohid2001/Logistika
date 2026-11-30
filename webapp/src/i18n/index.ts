/**
 * Tiny i18n: Russian source strings are the keys, Uzbek (Latin) lives in uz/*.ts.
 * The language is fixed for a page load; switching saves it and reloads.
 *
 *   t('Заказы')                      → 'Buyurtmalar'
 *   t('Заказ №{id}', { id: 5 })      → 'Buyurtma №5'
 *
 * A string missing from the dictionary falls back to Russian (and warns in dev).
 */
import uzCommon from './uz/common';
import uzScreens from './uz/screens';
import uzMore from './uz/more';
import uzDriverExtras from './uz/driverExtras';
import uzCommonExtras from './uz/commonExtras';
import uzDispatcher from './uz/dispatcher';
import uzOperator from './uz/operator';
import uzParity from './uz/parity';

export type Lang = 'ru' | 'uz';
export const LANGS: { id: Lang; label: string }[] = [
  { id: 'uz', label: "O'zbekcha" },
  { id: 'ru', label: 'Русский' },
];

const STORAGE_KEY = 'lg.lang';

function detect(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'ru' || saved === 'uz') return saved;
  } catch {
    /* storage unavailable */
  }
  const tgLang = window.Telegram?.WebApp?.initDataUnsafe?.user?.language_code;
  const browser = navigator.language;
  const code = (tgLang || browser || 'ru').toLowerCase();
  return code.startsWith('uz') ? 'uz' : 'ru';
}

export const lang: Lang = detect();
document.documentElement.lang = lang;


const UZ: Record<string, string> = {
  ...uzCommon,
  ...uzScreens,
  ...uzMore,
  ...uzDriverExtras,
  ...uzCommonExtras,
  ...uzDispatcher,
  ...uzOperator,
  ...uzParity,
};
const missing = new Set<string>();

export function t(text: string, vars?: Record<string, string | number>): string {
  let out = text;
  if (lang === 'uz') {
    const hit = UZ[text];
    if (hit) out = hit;
    else if (import.meta.env.DEV && !missing.has(text)) {
      missing.add(text);
      console.warn('[i18n] missing uz:', text);
    }
  }
  if (vars) out = out.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return out;
}

/** Translate the values of a label map once at import time. */
export function tMap<K extends string>(map: Record<K, string>): Record<K, string> {
  return Object.fromEntries(Object.entries(map).map(([k, v]) => [k, t(v as string)])) as Record<K, string>;
}

export function setLang(next: Lang) {
  if (next === lang) return;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    /* storage unavailable */
  }
  window.location.reload();
}

// Chromium ships no Uzbek month names (prints "M11"), so Uzbek dates are built by hand.
const UZ_MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const UZ_MONTHS_SHORT = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek'];

export function formatTime(d: Date): string {
  return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

/** "29 нояб." / "29-noy", optionally with year and time. */
export function formatDate(
  d: Date,
  { month = 'short', year = false, time = false }: { month?: 'short' | 'long'; year?: boolean; time?: boolean } = {},
): string {
  if (lang !== 'uz') {
    return d.toLocaleString('ru-RU', {
      day: 'numeric',
      month,
      ...(year ? { year: 'numeric' } : {}),
      ...(time ? { hour: '2-digit', minute: '2-digit' } : {}),
    });
  }
  const names = month === 'long' ? UZ_MONTHS : UZ_MONTHS_SHORT;
  let out = `${d.getDate()}-${names[d.getMonth()]}`;
  if (year) out += `, ${d.getFullYear()}`;
  if (time) out += `, ${formatTime(d)}`;
  return out;
}
