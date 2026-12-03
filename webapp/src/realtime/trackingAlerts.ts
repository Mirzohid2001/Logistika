/**
 * User-facing alerts for order-tracking WebSocket events (mobile trackingAlerts parity).
 */
import { toast } from '../components/ui';
import { haptic } from '../telegram';
import { t } from '../i18n';
import type { OrderTrackingEvent } from './orderTracking';

function orderIdOf(ev: { order_id?: number }): number | string {
  return ev.order_id ?? '—';
}

/** Show a toast for stop / deviation / geofence events. Returns true if handled. */
export function notifyTrackingAlert(ev: OrderTrackingEvent): boolean {
  if (ev.type === 'stop_alert') {
    const msg = ev.message || t('Долгая остановка: заказ №{id}', { id: orderIdOf(ev) });
    toast(msg);
    haptic('error');
    return true;
  }

  if (ev.type === 'route_deviation') {
    const meters = ev.distance_meters;
    const msg =
      ev.message ||
      (meters != null
        ? t('Заказ №{id}: отклонение от маршрута на {n} м', { id: orderIdOf(ev), n: Math.round(meters) })
        : t('Заказ №{id}: отклонение от маршрута', { id: orderIdOf(ev) }));
    toast(msg);
    haptic('error');
    return true;
  }

  if (ev.type === 'geofence_event') {
    const msg = ev.message || `${t('Событие геозоны')} · №${orderIdOf(ev)}`;
    toast(msg);
    haptic('success');
    return true;
  }

  return false;
}
