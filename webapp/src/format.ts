import type { Advertisement, Bid, Num, OrderStatus } from './api/types';

export function money(value: Num | null | undefined, currency = 'UZS'): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return String(value);
  const digits = currency === 'USD' ? 2 : 0;
  const text = n.toLocaleString('ru-RU', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
  return currency === 'USD' ? `$${text}` : `${text} сум`;
}

export function weight(value: Num | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const kg = Number(value);
  if (!Number.isFinite(kg)) return String(value);
  return kg >= 1000 ? `${(kg / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 2 })} т` : `${kg} кг`;
}

export function date(value?: string | null, withTime = false): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'short',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

export const route = (ad: Pick<Advertisement, 'departure_city' | 'destination_city'>) => ({
  from: ad.departure_city?.name ?? '—',
  to: ad.destination_city?.name ?? '—',
});

export const CARGO_CATEGORIES: Record<string, string> = {
  general: 'Генеральный',
  furniture: 'Мебель',
  food: 'Продукты',
  electronics: 'Электроника',
  construction: 'Стройматериалы',
  documents: 'Документы',
  fragile: 'Хрупкий',
  other: 'Другое',
};

export const BODY_TYPES: Record<string, string> = {
  tent: 'Тент',
  reefer: 'Рефрижератор',
  tanker: 'Цистерна',
  open: 'Открытый',
  van: 'Фургон',
  other: 'Другой',
};

export const ORDER_STATUS: Record<OrderStatus, { label: string; tone: string }> = {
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

export function bidState(bid: Bid): { label: string; tone: string; active: boolean } {
  if (bid.is_accepted_by_client) return { label: 'Принята', tone: 'success', active: false };
  if (bid.is_rejected_by_client) return { label: 'Отклонена клиентом', tone: 'danger', active: false };
  if (bid.is_rejected_by_driver) return { label: 'Отозвана', tone: 'muted', active: false };
  if (bid.last_counter_by === 'client' && !bid.is_driver_agreed_to_amount)
    return { label: 'Встречная цена клиента', tone: 'warning', active: true };
  return { label: 'Ожидает ответа', tone: '', active: true };
}

export const fullName = (u?: { first_name?: string; last_name?: string } | null) =>
  [u?.first_name, u?.last_name].filter(Boolean).join(' ') || 'Без имени';
