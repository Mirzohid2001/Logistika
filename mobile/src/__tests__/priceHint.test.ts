import {
  buildPriceHintParams,
  formatHintAmount,
  formatPriceHint,
  isPriceHintUsable,
  normalizePriceHint,
  suggestedPriceFromHint,
} from '../utils/priceHint';

const NBSP = '\u00A0';

describe('priceHint', () => {
  it('builds params only when both cities and a positive weight are set', () => {
    expect(buildPriceHintParams({ departureCity: 1, destinationCity: 2, weight: '1500', currency: 'UZS' })).toEqual({
      departure_city: 1,
      destination_city: 2,
      weight: 1500,
      currency: 'UZS',
    });
    expect(buildPriceHintParams({ departureCity: 1, destinationCity: 2, weight: '2,5', currency: 'USD' })?.weight).toBe(2.5);
    expect(buildPriceHintParams({ departureCity: null, destinationCity: 2, weight: '10', currency: 'UZS' })).toBeNull();
    expect(buildPriceHintParams({ departureCity: 1, destinationCity: undefined, weight: '10', currency: 'UZS' })).toBeNull();
    expect(buildPriceHintParams({ departureCity: 1, destinationCity: 2, weight: '', currency: 'UZS' })).toBeNull();
    expect(buildPriceHintParams({ departureCity: 1, destinationCity: 2, weight: '0', currency: 'UZS' })).toBeNull();
    expect(buildPriceHintParams({ departureCity: 1, destinationCity: 2, weight: 'abc', currency: 'UZS' })).toBeNull();
  });

  it('normalises numeric strings (DRF decimals) and unknown basis', () => {
    const hint = normalizePriceHint(
      { count: '7', currency: 'UZS', median: '1500000.00', p25: '1200000', p75: 1800000, basis: 'orders', weight_from: 1000, weight_to: '2000' },
      'USD',
    );
    expect(hint).toEqual({
      count: 7,
      currency: 'UZS',
      median: 1500000,
      p25: 1200000,
      p75: 1800000,
      basis: 'orders',
      weight_from: 1000,
      weight_to: 2000,
    });
    const odd = normalizePriceHint({ count: 3, median: 10, basis: 'magic' }, 'USD');
    expect(odd?.basis).toBe('none');
    expect(odd?.currency).toBe('USD');
    expect(normalizePriceHint(null, 'UZS')).toBeNull();
    expect(normalizePriceHint('nope', 'UZS')).toBeNull();
  });

  it('treats basis "none", zero count or missing median as no hint', () => {
    const base = { count: 5, currency: 'UZS', median: 100000, p25: null, p75: null, basis: 'ads', weight_from: null, weight_to: null } as const;
    expect(isPriceHintUsable(normalizePriceHint(base, 'UZS'))).toBe(true);
    expect(isPriceHintUsable(normalizePriceHint({ ...base, basis: 'none' }, 'UZS'))).toBe(false);
    expect(isPriceHintUsable(normalizePriceHint({ ...base, count: 0 }, 'UZS'))).toBe(false);
    expect(isPriceHintUsable(normalizePriceHint({ ...base, median: null }, 'UZS'))).toBe(false);
    expect(formatPriceHint(normalizePriceHint({ ...base, basis: 'none' }, 'UZS'))).toBeNull();
  });

  it('rounds the suggested price to 1 000 UZS or a whole dollar', () => {
    const uzs = normalizePriceHint({ count: 2, currency: 'UZS', median: 1234567, basis: 'orders' }, 'UZS');
    expect(suggestedPriceFromHint(uzs)).toBe(1235000);
    const usd = normalizePriceHint({ count: 2, currency: 'USD', median: 349.6, basis: 'ads' }, 'USD');
    expect(suggestedPriceFromHint(usd)).toBe(350);
    const tiny = normalizePriceHint({ count: 1, currency: 'UZS', median: 300, basis: 'ads' }, 'UZS');
    expect(suggestedPriceFromHint(tiny)).toBe(1000);
  });

  it('formats amounts with stable grouping', () => {
    expect(formatHintAmount(1500000, 'UZS')).toBe(`1${NBSP}500${NBSP}000 UZS`);
    expect(formatHintAmount(950, 'USD')).toBe('950 USD');
    expect(formatHintAmount(1250.5, 'USD')).toBe(`1${NBSP}250.50 USD`);
  });

  it('formats range, median and weight band for display', () => {
    const display = formatPriceHint(
      normalizePriceHint(
        { count: 12, currency: 'UZS', median: 1500000, p25: 1200000, p75: 1800000, basis: 'orders', weight_from: 1000, weight_to: 2000 },
        'UZS',
      ),
    );
    expect(display).toEqual({
      median: `1${NBSP}500${NBSP}000 UZS`,
      range: `1${NBSP}200${NBSP}000 – 1${NBSP}800${NBSP}000 UZS`,
      weightRange: '1000–2000',
      suggested: 1500000,
    });

    const single = formatPriceHint(
      normalizePriceHint({ count: 1, currency: 'USD', median: 400, p25: 400, p75: 400, basis: 'ads' }, 'USD'),
    );
    expect(single?.range).toBe('400 USD');
    expect(single?.weightRange).toBeNull();

    const noSpread = formatPriceHint(normalizePriceHint({ count: 3, currency: 'USD', median: 400, basis: 'ads' }, 'USD'));
    expect(noSpread?.range).toBeNull();
  });
});
