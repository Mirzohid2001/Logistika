/**
 * Price hint for a new cargo ad (GET /api/advertisements/price-hint/).
 * Pure helpers: request params, response normalisation and display formatting.
 */
export type PriceHintCurrency = 'UZS' | 'USD';
export type PriceHintBasis = 'orders' | 'ads' | 'none';

export interface PriceHintParams {
  departure_city: number;
  destination_city: number;
  weight: number;
  currency: PriceHintCurrency;
}

export interface PriceHint {
  count: number;
  currency: PriceHintCurrency;
  median: number | null;
  p25: number | null;
  p75: number | null;
  basis: PriceHintBasis;
  weight_from: number | null;
  weight_to: number | null;
}

/** Wait this long after the last city/weight/currency change before asking the server. */
export const PRICE_HINT_DEBOUNCE_MS = 600;

const toPositiveNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const num = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
  return Number.isFinite(num) && num > 0 ? num : null;
};

export function buildPriceHintParams(input: {
  departureCity: number | null | undefined;
  destinationCity: number | null | undefined;
  weight: string | number | null | undefined;
  currency: PriceHintCurrency;
}): PriceHintParams | null {
  const { departureCity, destinationCity, currency } = input;
  if (!departureCity || !destinationCity) {
    return null;
  }
  const weight = toPositiveNumber(input.weight);
  if (weight === null) {
    return null;
  }
  return {
    departure_city: departureCity,
    destination_city: destinationCity,
    weight,
    currency,
  };
}

export function normalizePriceHint(raw: unknown, fallbackCurrency: PriceHintCurrency): PriceHint | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const data = raw as Record<string, unknown>;
  const basis: PriceHintBasis =
    data.basis === 'orders' || data.basis === 'ads' ? data.basis : 'none';
  const count = Number(data.count);
  return {
    count: Number.isFinite(count) && count > 0 ? Math.floor(count) : 0,
    currency: data.currency === 'USD' || data.currency === 'UZS' ? data.currency : fallbackCurrency,
    median: toPositiveNumber(data.median),
    p25: toPositiveNumber(data.p25),
    p75: toPositiveNumber(data.p75),
    basis,
    weight_from: toPositiveNumber(data.weight_from),
    weight_to: toPositiveNumber(data.weight_to),
  };
}

/** A hint is only worth showing when the server based it on real data. */
export function isPriceHintUsable(hint: PriceHint | null | undefined): hint is PriceHint & { median: number } {
  return Boolean(hint && hint.basis !== 'none' && hint.count > 0 && hint.median !== null);
}

/** Price to put into the form: the median, rounded to 1 000 so'm or to a whole dollar. */
export function suggestedPriceFromHint(hint: PriceHint | null | undefined): number | null {
  if (!isPriceHintUsable(hint)) {
    return null;
  }
  const step = hint.currency === 'UZS' ? 1000 : 1;
  const rounded = Math.round(hint.median / step) * step;
  return rounded > 0 ? rounded : step;
}

/** Locale-independent digit grouping ("1 250 000"), so output is stable on every device. */
export function formatHintAmount(amount: number, currency: PriceHintCurrency): string {
  const decimals = currency === 'USD' && !Number.isInteger(amount) ? 2 : 0;
  const fixed = Math.abs(amount).toFixed(decimals);
  const [intPart, fracPart] = fixed.split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const sign = amount < 0 ? '-' : '';
  return `${sign}${grouped}${fracPart ? `.${fracPart}` : ''} ${currency}`;
}

export interface PriceHintDisplay {
  median: string;
  /** "p25 – p75", or null when the server returned no spread. */
  range: string | null;
  /** "1–5" (kg) or null. */
  weightRange: string | null;
  suggested: number;
}

const formatWeight = (value: number): string =>
  Number.isInteger(value) ? String(value) : String(Math.round(value * 10) / 10);

export function formatPriceHint(hint: PriceHint | null | undefined): PriceHintDisplay | null {
  if (!isPriceHintUsable(hint)) {
    return null;
  }
  const suggested = suggestedPriceFromHint(hint) as number;
  const { p25, p75, currency } = hint;
  let range: string | null = null;
  if (p25 !== null && p75 !== null && p75 >= p25) {
    range =
      p25 === p75
        ? formatHintAmount(p25, currency)
        : `${formatHintAmount(p25, currency).replace(` ${currency}`, '')} – ${formatHintAmount(p75, currency)}`;
  }
  let weightRange: string | null = null;
  if (hint.weight_from !== null && hint.weight_to !== null) {
    weightRange =
      hint.weight_from === hint.weight_to
        ? formatWeight(hint.weight_from)
        : `${formatWeight(hint.weight_from)}–${formatWeight(hint.weight_to)}`;
  }
  return {
    median: formatHintAmount(hint.median, currency),
    range,
    weightRange,
    suggested,
  };
}
