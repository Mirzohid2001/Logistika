import type { Advertisement, Bid, Num, OrderStatus } from './api/types';
import { formatDate, t, tMap } from './i18n';

// Uzbekistan groups digits like Russian ("450 000", "1,2"); the uz-Latn locale would print "450,000".
const NUMBER_LOCALE = 'ru-RU';

export function money(value: Num | null | undefined, currency = 'UZS'): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return String(value);
  const digits = currency === 'USD' ? 2 : 0;
  const text = n.toLocaleString(NUMBER_LOCALE, { maximumFractionDigits: digits, minimumFractionDigits: 0 });
  return currency === 'USD' ? `$${text}` : t('{amount} сум', { amount: text });
}

export function weight(value: Num | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const kg = Number(value);
  if (!Number.isFinite(kg)) return String(value);
  if (kg === 0) return '—'; // imported Telegram loads often have no weight
  return kg >= 1000
    ? t('{value} т', { value: (kg / 1000).toLocaleString(NUMBER_LOCALE, { maximumFractionDigits: 2 }) })
    : t('{value} кг', { value: kg.toLocaleString(NUMBER_LOCALE) });
}

export function date(value?: string | null, withTime = false): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return formatDate(d, { time: withTime });
}

export const route = (ad: Pick<Advertisement, 'departure_city' | 'destination_city'>) => ({
  from: ad.departure_city?.name ?? '—',
  to: ad.destination_city?.name ?? '—',
});

export const CARGO_CATEGORIES: Record<string, string> = tMap({
  general: 'Генеральный',
  furniture: 'Мебель',
  food: 'Продукты',
  electronics: 'Электроника',
  construction: 'Стройматериалы',
  documents: 'Документы',
  fragile: 'Хрупкий',
  other: 'Другое',
});

export const BODY_TYPES: Record<string, string> = tMap({
  tent: 'Тент',
  reefer: 'Рефрижератор',
  tanker: 'Цистерна',
  open: 'Открытый',
  van: 'Фургон',
  other: 'Другой',
});

const ORDER_STATUS_RU: Record<OrderStatus, { label: string; tone: string }> = {
  new: { label: 'Новый', tone: '' },
  pending: { label: 'Ждёт подтверждения', tone: 'warning' },
  approved_by_client: { label: 'Подтверждён', tone: '' },
  in_progress: { label: 'Едет на погрузку', tone: '' },
  in_transit: { label: 'В пути', tone: '' },
  completed: { label: 'Выполнен', tone: 'success' },
  rejected: { label: 'Отклонён', tone: 'danger' },
  stopped: { label: 'Остановлен', tone: 'danger' },
  cancelled: { label: 'Отменён', tone: 'muted' },
};

export const ORDER_STATUS = Object.fromEntries(
  Object.entries(ORDER_STATUS_RU).map(([k, v]) => [k, { ...v, label: t(v.label) }]),
) as Record<OrderStatus, { label: string; tone: string }>;

export function bidState(bid: Bid): { label: string; tone: string; active: boolean } {
  if (bid.is_accepted_by_client) return { label: t('Принята'), tone: 'success', active: false };
  if (bid.is_rejected_by_client) return { label: t('Отклонена клиентом'), tone: 'danger', active: false };
  if (bid.is_rejected_by_driver) return { label: t('Отозвана'), tone: 'muted', active: false };
  if (bid.last_counter_by === 'client' && !bid.is_driver_agreed_to_amount)
    return { label: t('Встречная цена клиента'), tone: 'warning', active: true };
  return { label: t('Ожидает ответа'), tone: '', active: true };
}

export const fullName = (u?: { first_name?: string; last_name?: string } | null) =>
  [u?.first_name, u?.last_name].filter(Boolean).join(' ') || t('Без имени');

/** Payment method label; the mock gateway is named only in dev builds, as in the mobile app. */
export function paymentMethodLabel(method: string | null | undefined): string {
  switch (method) {
    case 'click':
      return 'Click';
    case 'payme':
      return 'Payme';
    case 'uzum':
      return 'Uzum';
    case 'mock':
      return import.meta.env.DEV ? t('Тестовая оплата') : t('Другой способ');
    default:
      return method || '—';
  }
}
