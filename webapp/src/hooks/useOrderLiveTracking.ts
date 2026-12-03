/**
 * Shared live order-tracking channel for marketplace + staff screens.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LiveFix, Order } from '../api/types';
import { openOrderTrackingChannel, type OrderTrackingEvent } from '../realtime/orderTracking';
import { notifyTrackingAlert } from '../realtime/trackingAlerts';
import {
  ORDER_REFRESH_EVENTS,
  isNewerLiveFix,
  liveFixFromOrder,
  mergeLiveFix,
} from '../realtime/trackingUpdates';

export interface UseOrderLiveTrackingOptions {
  orderId: number | string | undefined;
  enabled: boolean;
  pollIntervalMs?: number;
  onPoll?: () => void | Promise<void>;
  /** Apply a fresher location into screen order state. */
  onLocation?: (fix: LiveFix, ev: Extract<OrderTrackingEvent, { type: 'location_update' }>) => void;
}

export function useOrderLiveTracking({
  orderId,
  enabled,
  pollIntervalMs = 5_000,
  onPoll,
  onLocation,
}: UseOrderLiveTrackingOptions) {
  const [liveFix, setLiveFix] = useState<LiveFix | null>(null);
  const [connected, setConnected] = useState(false);
  const onPollRef = useRef(onPoll);
  const onLocationRef = useRef(onLocation);
  onPollRef.current = onPoll;
  onLocationRef.current = onLocation;

  const absorbOrder = useCallback(
    (
      order: Pick<Order, 'current_location_lat' | 'current_location_lng' | 'driver_last_seen_at'> | null,
    ) => {
      if (!order) return;
      setLiveFix((prev) => mergeLiveFix(prev, liveFixFromOrder(order as Order)));
    },
    [],
  );

  useEffect(() => {
    if (!enabled) {
      setConnected(false);
      return;
    }
    const id = Number(orderId);
    if (!Number.isFinite(id) || id <= 0) return;

    const channel = openOrderTrackingChannel({
      orderId: id,
      pollIntervalMs,
      onConnectionChange: setConnected,
      onPoll: () => onPollRef.current?.(),
      onEvent: (ev) => {
        if (notifyTrackingAlert(ev)) {
          if (ev.type === 'stop_alert') void onPollRef.current?.();
          return;
        }
        if (ev.type === 'location_update' && typeof ev.lat === 'number' && typeof ev.lng === 'number') {
          const fix: LiveFix = {
            lat: ev.lat,
            lng: ev.lng,
            at: ev.driver_last_seen_at || ev.updated_at,
            speed_mps: ev.speed_mps,
            heading: ev.heading,
          };
          setLiveFix((prev) => {
            if (!isNewerLiveFix(prev, fix)) return prev;
            queueMicrotask(() => onLocationRef.current?.(fix, ev));
            return fix;
          });
          return;
        }
        if (ORDER_REFRESH_EVENTS.has(ev.type)) void onPollRef.current?.();
      },
    });
    return () => channel.stop();
  }, [enabled, orderId, pollIntervalMs]);

  return { liveFix, connected, absorbOrder, setLiveFix };
}

export { isNewerLiveFix, liveFixFromOrder };
