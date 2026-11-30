import { tMap } from './i18n';

/**
 * Notification type titles, shared by the notification list and settings.
 * Keys mirror the mobile app (config/notificationTypes.ts); the list shows these
 * instead of the server's single-language title, as mobile does.
 */
export const NOTIFICATION_TYPES: Record<string, string> = tMap({
  order_created: 'Новый заказ',
  order_accepted: 'Заказ принят',
  order_approved: 'Заказ подтверждён',
  order_started: 'Заказ начат',
  order_in_transit: 'Груз в пути',
  order_completed: 'Заказ завершён',
  stop_alert: 'Остановка',
  route_deviation: 'Отклонение маршрута',
  order_cancelled: 'Заказ отменён',
  payment_received: 'Платёж получен',
  driver_assigned: 'Назначен водитель',
  message_received: 'Сообщение в чате',
  rating_received: 'Новый отзыв',
  geofence_event: 'Событие геозоны',
  document_expiry: 'Истекает срок документа',
  bid_received: 'Новое предложение',
  route_stop_arrived: 'Точка маршрута',
  route_stop_completed: 'Точка маршрута пройдена',
  driver_verification_pending: 'Проверка водителя',
  vehicle_verification_pending: 'Проверка транспорта',
  driver_verification_approved: 'Водитель подтверждён',
  driver_verification_rejected: 'Документы отклонены',
  vehicle_verification_approved: 'Транспорт подтверждён',
  vehicle_verification_rejected: 'Транспорт отклонён',
  driver_sos: 'SOS водителя',
  driver_arriving: 'Водитель подъезжает',
  saved_search_match: 'Совпадение по сохранённому поиску',
  driver_load_offer: 'Подходящий груз',
  complaint_filed: 'Новая жалоба',
  proof_of_delivery: 'Акт доставки отправлен',
  system: 'Системные',
});

export const notificationTitle = (type: string, fallback: string) => NOTIFICATION_TYPES[type] ?? fallback;
