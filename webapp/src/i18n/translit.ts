/**
 * Uzbek Latin → Uzbek Cyrillic transliteration.
 *
 * The Cyrillic UI ("uz-Cyrl") is generated at runtime from the Latin dictionaries,
 * so there is one source of truth for Uzbek wording.
 *
 * Rules (official 1995 alphabet, with the usual orthographic conventions):
 *   o' → ў, g' → ғ, sh → ш, ch → ч, ng → нг, h → ҳ, q → қ, x → х, j → ж
 *   yo/yu/ya → ё/ю/я; ye → е (ъе after a consonant: obyekt → объект)
 *   e → э at the start of a word or after a vowel, otherwise е
 *   ts → ц at the start of a word and in "-tsiya"/"-tsiyent" loans
 *   a tutuq belgisi (ma'lumot) → ъ
 * Left untouched: {placeholders}, URLs, e-mails, @mentions, digits, Latin brand names
 * and acronyms (Telegram, Click, ADR, CSV, GPS…). Capitalisation is preserved.
 */

const APOSTROPHES = "'’‘ʻʼ`";
const isApostrophe = (c: string | undefined) => c !== undefined && APOSTROPHES.includes(c);
const isLatin = (c: string | undefined) => c !== undefined && /[A-Za-z]/.test(c);
const isVowel = (c: string | undefined) => c !== undefined && 'aeiouAEIOU'.includes(c);

/** Kept in Latin, also as the stem of a suffixed word ("Telegramda" → "Telegramда"). */
const BRANDS = [
  'Telegram',
  'Click',
  'Payme',
  'Uzum',
  'Logivo',
  'WhatsApp',
  'Excel',
  'Google',
  'Apple',
  'Android',
  'iOS',
  'iPhone',
  'Yandex',
  'Mini',
  'App',
  'app',
  'Stars',
  'Visa',
  'Mastercard',
  'Humo',
  'Uzcard',
];

/** Uzbek acronyms that are written in Cyrillic too (СТИР, МФО…); other all-caps words stay Latin. */
const UZBEK_ACRONYMS = new Set(['STIR', 'MFO', 'IFUT', 'TTN', 'JSHSHIR', 'YHXBB', 'DYHXX']);

const SINGLE: Record<string, string> = {
  a: 'а',
  b: 'б',
  c: 'с',
  d: 'д',
  e: 'е',
  f: 'ф',
  g: 'г',
  h: 'ҳ',
  i: 'и',
  j: 'ж',
  k: 'к',
  l: 'л',
  m: 'м',
  n: 'н',
  o: 'о',
  p: 'п',
  q: 'қ',
  r: 'р',
  s: 'с',
  t: 'т',
  u: 'у',
  v: 'в',
  w: 'в',
  x: 'х',
  y: 'й',
  z: 'з',
};

const cap = (cyr: string, upper: boolean) => (upper ? cyr.charAt(0).toUpperCase() + cyr.slice(1) : cyr);

/** Transliterate one run of Latin letters and in-word apostrophes. */
function letters(word: string, atWordStart: boolean): string {
  let out = '';
  const n = word.length;
  for (let i = 0; i < n; i++) {
    const c = word[i];
    const lc = c.toLowerCase();
    const upper = c !== lc;
    const next = word[i + 1]?.toLowerCase();
    const start = atWordStart && i === 0;
    const prev = i > 0 ? word[i - 1] : undefined;

    if ((lc === 'o' || lc === 'g') && isApostrophe(word[i + 1])) {
      out += cap(lc === 'o' ? 'ў' : 'ғ', upper);
      i += 1;
      continue;
    }
    if (lc === 's' && isApostrophe(word[i + 1]) && word[i + 2]?.toLowerCase() === 'h') {
      // is'hoq → исҳоқ: the apostrophe only separates s and h.
      out += cap('с', upper) + (word[i + 2] === 'H' ? 'Ҳ' : 'ҳ');
      i += 2;
      continue;
    }
    if (lc === 's' && next === 'h') {
      out += cap('ш', upper);
      i += 1;
      continue;
    }
    if (lc === 'c' && next === 'h') {
      out += cap('ч', upper);
      i += 1;
      continue;
    }
    if (lc === 'y') {
      // yo' is й + ў (Yo'nalish → Йўналиш), not ё.
      if (next === 'o' && !isApostrophe(word[i + 2])) {
        out += cap('ё', upper);
        i += 1;
        continue;
      }
      if (next === 'u') {
        out += cap('ю', upper);
        i += 1;
        continue;
      }
      if (next === 'a') {
        out += cap('я', upper);
        i += 1;
        continue;
      }
      if (next === 'e') {
        const afterConsonant = !start && prev !== undefined && isLatin(prev) && !isVowel(prev);
        out += afterConsonant ? 'ъе' : cap('е', upper);
        i += 1;
        continue;
      }
    }
    if (lc === 't' && next === 's') {
      const rest = word.slice(i + 2, i + 5).toLowerCase();
      if ((start && isVowel(word[i + 2])) || rest === 'iya' || rest === 'iye') {
        out += cap('ц', upper);
        i += 1;
        continue;
      }
    }
    if (lc === 'e') {
      out += cap(start || isVowel(prev) ? 'э' : 'е', upper);
      continue;
    }
    if (isApostrophe(c)) {
      // Tutuq belgisi between letters (ma'lumot, e'lon) → ъ; a quote mark stays as is.
      out += isLatin(prev) && isLatin(word[i + 1]) ? 'ъ' : c;
      continue;
    }
    const mapped = SINGLE[lc];
    out += mapped ? cap(mapped, upper) : c;
  }
  return out;
}

/** Transliterate one Latin word token (letters plus in-word apostrophes). */
function word(token: string): string {
  // Brand names, optionally with an Uzbek suffix: "Telegram", "Telegramda", "Logivo'ga".
  for (const brand of BRANDS) {
    if (token === brand) return token;
    if (brand.length >= 4 && brand !== 'Mini' && token.startsWith(brand) && token.length > brand.length) {
      const rest = token.slice(brand.length);
      if (/^[a-z]/.test(rest)) return brand + letters(rest, false);
      if (isApostrophe(rest[0])) return brand + rest[0] + letters(rest.slice(1), false);
    }
  }
  // Acronyms: "CSV", "ADR", "CSV'ni" keep the Latin stem; Uzbek ones (STIR) are converted.
  const acronym = token.match(/^([A-Z]{2,})(?=$|['’‘ʻʼ`]|[a-z])/);
  if (acronym) {
    const raw = acronym[1];
    const stem = UZBEK_ACRONYMS.has(raw) ? letters(raw, true) : raw;
    const rest = token.slice(raw.length);
    if (!rest) return stem;
    if (isApostrophe(rest[0])) return stem + rest[0] + letters(rest.slice(1), false);
    return stem + letters(rest, false);
  }
  return letters(token, true);
}

// Protected spans first, then Latin words (apostrophes allowed inside, not at the start).
const TOKEN =
  /(\{\w+\})|((?:https?:\/\/|www\.)[^\s]+|\bt\.me\/[^\s]+|[\w.+-]+@[\w-]+\.[\w.]+|@\w+)|([A-Za-z](?:[A-Za-z]|['’‘ʻʼ`](?=[A-Za-z]))*['’‘ʻʼ`]?)/g;

export function latinToCyrillic(text: string): string {
  return text.replace(TOKEN, (match, placeholder: string, protectedSpan: string, latin: string) => {
    if (placeholder || protectedSpan) return match;
    if (!latin) return match;
    // A trailing apostrophe belongs to the word only after o/g (bog' → боғ); otherwise it is a quote.
    const last = latin[latin.length - 1];
    if (isApostrophe(last) && !/[oOgG]/.test(latin[latin.length - 2] ?? '')) {
      return word(latin.slice(0, -1)) + last;
    }
    return word(latin);
  });
}
