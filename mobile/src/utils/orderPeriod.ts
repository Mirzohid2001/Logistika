export const formatYmd = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const parseYmd = (value?: string | null): Date | null => {
  if (!value) {
    return null;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
};

export const todayYmd = (): string => formatYmd(new Date());

export const daysAgoYmd = (days: number): string => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - days);
  return formatYmd(date);
};

export type OrderPeriodPreset = 'all' | '7' | '30' | '90' | 'custom';

export const rangeForPreset = (
  preset: Exclude<OrderPeriodPreset, 'custom'>
): { dateFrom?: string; dateTo?: string } => {
  if (preset === 'all') {
    return {};
  }
  return { dateFrom: daysAgoYmd(Number(preset)), dateTo: todayYmd() };
};

export const detectPeriodPreset = (
  dateFrom?: string,
  dateTo?: string
): OrderPeriodPreset => {
  if (!dateFrom && !dateTo) {
    return 'all';
  }
  const to = dateTo || todayYmd();
  if (to !== todayYmd() || !dateFrom) {
    return 'custom';
  }
  if (dateFrom === daysAgoYmd(7)) {
    return '7';
  }
  if (dateFrom === daysAgoYmd(30)) {
    return '30';
  }
  if (dateFrom === daysAgoYmd(90)) {
    return '90';
  }
  return 'custom';
};
