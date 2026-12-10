/**
 * Tiny i18n: Russian source strings are the keys, Uzbek (Latin) lives in uz/*.ts.
 * The language is fixed for a page load; switching saves it and reloads.
 *
 *   t('Заказы')                      → 'Buyurtmalar'
 *   t('Заказ №{id}', { id: 5 })      → 'Buyurtma №5'
 *
 * A string missing from the dictionary falls back to Russian (and warns in dev).
 *
 * Uzbek Cyrillic ("uz-Cyrl") has no dictionaries of its own: it is transliterated
 * from the Latin ones at runtime (see translit.ts), and talks to the API as "uz".
 */
import uzCommon from './uz/common';
import uzScreens from './uz/screens';
import uzMore from './uz/more';
import uzDriverExtras from './uz/driverExtras';
import uzCommonExtras from './uz/commonExtras';
import uzDispatcher from './uz/dispatcher';
import uzOperator from './uz/operator';
import uzParity from './uz/parity';
import uzGrowth from './uz/growth';
import enCommon from './en/common';
import enScreens from './en/screens';
import enMore from './en/more';
import enStaff from './en/staff';
import enRemaining from './en/remaining';
import enGrowth from './en/growth';
import { latinToCyrillic } from './translit';

export type Lang = 'ru' | 'uz' | 'uz-Cyrl' | 'en';
export const LANGS: { id: Lang; label: string }[] = [
  { id: 'uz', label: "O'zbekcha" },
  { id: 'uz-Cyrl', label: 'Ўзбекча' },
  { id: 'ru', label: 'Русский' },
  { id: 'en', label: 'English' },
];

const STORAGE_KEY = 'lg.lang';

function detect(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'ru' || saved === 'uz' || saved === 'uz-Cyrl' || saved === 'en') return saved;
  } catch {
    /* storage unavailable */
  }
  const tgLang = window.Telegram?.WebApp?.initDataUnsafe?.user?.language_code;
  if (tgLang) {
    const code = tgLang.toLowerCase();
    if (code.startsWith('uz')) return 'uz';
    if (code.startsWith('en')) return 'en';
    return 'ru';
  }
  // Browser language: only auto-detect Uzbek; Russian is the default for
  // the Uzbekistan market. English requires explicit selection.
  const browser = (navigator.language || '').toLowerCase();
  return browser.startsWith('uz') ? 'uz' : 'ru';
}

export const lang: Lang = detect();
document.documentElement.lang = lang;

/** Uzbek in either script. */
export const isUzbek = lang === 'uz' || lang === 'uz-Cyrl';
/** Language sent to the backend (Accept-Language): it only knows ru / uz / en. */
export const apiLang: 'ru' | 'uz' | 'en' = isUzbek ? 'uz' : (lang as 'ru' | 'en');

const cyrCache = new Map<string, string>();
/** Latin Uzbek → the script of the current UI (identity unless uz-Cyrl). */
export function uzScript(latin: string): string {
  if (lang !== 'uz-Cyrl') return latin;
  let hit = cyrCache.get(latin);
  if (hit === undefined) {
    hit = latinToCyrillic(latin);
    cyrCache.set(latin, hit);
  }
  return hit;
}


const UZ: Record<string, string> = {
  ...uzCommon,
  ...uzScreens,
  ...uzMore,
  ...uzDriverExtras,
  ...uzCommonExtras,
  ...uzDispatcher,
  ...uzOperator,
  ...uzParity,
  ...uzGrowth,
};

const EN: Record<string, string> = {
  ...enCommon,
  ...enScreens,
  ...enMore,
  ...enStaff,
  ...enRemaining,
  ...enGrowth,
};

const missing = new Set<string>();

export function t(text: string, vars?: Record<string, string | number>): string {
  let out = text;
  if (isUzbek) {
    const hit = UZ[text];
    if (hit) out = uzScript(hit);
    else if (import.meta.env.DEV && !missing.has(text)) {
      missing.add(text);
      console.warn('[i18n] missing uz:', text);
    }
  } else if (lang === 'en') {
    const hit = EN[text];
    if (hit) out = hit;
    else if (import.meta.env.DEV && !missing.has(text)) {
      missing.add(text);
      console.warn('[i18n] missing en:', text);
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
  if (isUzbek) {
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }
  const locale = lang === 'en' ? 'en-US' : 'ru-RU';
  return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
}

/** "29 нояб." / "29-noy" / "Nov 29", optionally with year and time. */
export function formatDate(
  d: Date,
  { month = 'short', year = false, time = false }: { month?: 'short' | 'long'; year?: boolean; time?: boolean } = {},
): string {
  if (lang === 'en') {
    return d.toLocaleString('en-US', {
      day: 'numeric',
      month,
      ...(year ? { year: 'numeric' } : {}),
      ...(time ? { hour: '2-digit', minute: '2-digit' } : {}),
    });
  }
  if (!isUzbek) {
    return d.toLocaleString('ru-RU', {
      day: 'numeric',
      month,
      ...(year ? { year: 'numeric' } : {}),
      ...(time ? { hour: '2-digit', minute: '2-digit' } : {}),
    });
  }
  const names = month === 'long' ? UZ_MONTHS : UZ_MONTHS_SHORT;
  let out = `${d.getDate()}-${uzScript(names[d.getMonth()])}`;
  if (year) out += `, ${d.getFullYear()}`;
  if (time) out += `, ${formatTime(d)}`;
  return out;
}
