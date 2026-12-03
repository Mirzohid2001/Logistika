import { Vibration } from 'react-native';
import { toastService } from '../services/toastService';

export interface StopAlertPayload {
  type?: string;
  order_id?: number | string;
  level?: string;
  message?: string;
}

export interface TrackingAlertPayload extends StopAlertPayload {
  distance_meters?: number | null;
  threshold_meters?: number | null;
  event?: string;
  zone?: string;
}

export type TrackingAlertOptions = {
  /** When set, ignore events for other orders. */
  orderId?: number;
  fallbackMessage?: string;
  stopFallback?: string;
  deviationFallback?: string;
  geofenceFallback?: string;
  vibrate?: boolean;
};

export function handleStopAlertEvent(
  payload: StopAlertPayload,
  options?: { fallbackMessage?: string; vibrate?: boolean },
): void {
  if (payload.type && payload.type !== 'stop_alert') {
    return;
  }

  const orderId = payload.order_id != null ? Number(payload.order_id) : null;
  const level = payload.level === 'critical' ? 'critical' : 'warning';
  const message =
    payload.message ||
    options?.fallbackMessage ||
    (orderId ? `Buyurtma #${orderId}: uzoq to'xtash` : "Uzoq to'xtash aniqlandi");

  if (options?.vibrate !== false) {
    Vibration.vibrate(level === 'critical' ? [0, 350, 150, 350] : 250);
  }

  if (level === 'critical') {
    toastService.error(message);
  } else {
    toastService.info(message);
  }
}

/**
 * Handle stop / route deviation / geofence WS (or push) events.
 * Returns true when the payload was a tracking alert for this order.
 */
export function handleTrackingAlertEvent(
  payload: TrackingAlertPayload,
  options?: TrackingAlertOptions,
): boolean {
  const type = payload?.type;
  if (type !== 'stop_alert' && type !== 'route_deviation' && type !== 'geofence_event') {
    return false;
  }

  const eventOrderId = payload.order_id != null ? Number(payload.order_id) : null;
  if (
    options?.orderId != null &&
    eventOrderId != null &&
    Number.isFinite(eventOrderId) &&
    eventOrderId !== options.orderId
  ) {
    return false;
  }

  if (type === 'stop_alert') {
    handleStopAlertEvent(payload, {
      fallbackMessage: options?.stopFallback || options?.fallbackMessage,
      vibrate: options?.vibrate,
    });
    return true;
  }

  if (type === 'route_deviation') {
    const meters = payload.distance_meters;
    const message =
      payload.message ||
      options?.deviationFallback ||
      (meters != null && Number.isFinite(Number(meters))
        ? `Marshrutdan og'ish: ${Math.round(Number(meters))} m`
        : "Marshrutdan og'ish");
    if (options?.vibrate !== false) {
      Vibration.vibrate(250);
    }
    toastService.info(message);
    return true;
  }

  // geofence_event
  const message =
    payload.message ||
    options?.geofenceFallback ||
    (payload.event ? String(payload.event) : 'Geofence hodisasi');
  if (options?.vibrate !== false) {
    Vibration.vibrate(120);
  }
  toastService.info(message);
  return true;
}

export function isHighPriorityNotificationType(type?: string): boolean {
  return type === 'stop_alert' || type === 'route_deviation' || type === 'geofence_event';
}
