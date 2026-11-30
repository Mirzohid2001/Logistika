import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import PeriodFilter, { daysAgo, nextDay, rangeForPreset, ymd } from './PeriodFilter';

describe('period helpers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 30, 15, 0));
  });
  afterEach(() => vi.useRealTimers());

  it('builds preset ranges ending today', () => {
    expect(rangeForPreset('all')).toEqual({});
    expect(rangeForPreset('7')).toEqual({ date_from: '2026-11-23', date_to: '2026-11-30' });
    expect(daysAgo(30)).toBe('2026-10-31');
  });

  it('computes the next calendar day across month and year ends', () => {
    expect(nextDay('2026-11-30')).toBe('2026-12-01');
    expect(nextDay('2026-12-31')).toBe('2027-01-01');
    expect(ymd(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});

describe('PeriodFilter', () => {
  it('emits the preset range and shows date inputs for a custom period', () => {
    const onChange = vi.fn();
    render(<PeriodFilter value={{}} onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: '30 дней' }));
    expect(onChange).toHaveBeenLastCalledWith({ date_from: daysAgo(30), date_to: ymd(new Date()) });

    expect(screen.queryByLabelText('С даты')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Свой период' }));
    fireEvent.change(screen.getByLabelText('С даты'), { target: { value: '2026-11-01' } });
    expect(onChange).toHaveBeenLastCalledWith({ date_from: '2026-11-01' });
  });
});
