import { detectPeriodPreset, formatYmd, rangeForPreset } from '../utils/orderPeriod';

describe('orderPeriod', () => {
  it('formats local YYYY-MM-DD', () => {
    expect(formatYmd(new Date(2026, 0, 5))).toBe('2026-01-05');
  });

  it('builds a 30-day range ending today', () => {
    const range = rangeForPreset('30');
    expect(range.dateFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(range.dateTo).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(detectPeriodPreset(range.dateFrom, range.dateTo)).toBe('30');
  });

  it('treats empty dates as all', () => {
    expect(detectPeriodPreset(undefined, undefined)).toBe('all');
  });
});
