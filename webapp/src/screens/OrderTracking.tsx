import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Orders } from '../api/endpoints';
import type { LiveFix, Order } from '../api/types';
import TrackMap from '../components/TrackMap';
import RouteNav from '../components/RouteNav';
import { useAuth } from '../auth';
import { BackHeader, ErrorBox, Spinner } from '../components/ui';
import { ORDER_STATUS, fullName, money } from '../format';
import { formatTime, t } from '../i18n';
import Icon from '../components/Icon';
import { openOrderTrackingChannel } from '../realtime/orderTracking';
import { notifyTrackingAlert } from '../realtime/trackingAlerts';
import {
  ORDER_REFRESH_EVENTS,
  isNewerLiveFix,
  liveFixFromOrder,
  mergeLiveFix,
  mergeOrderTrackingSnapshot,
} from '../realtime/trackingUpdates';

export default function OrderTracking() {
  const { user } = useAuth();
  const { id } = useParams();
  const [order, setOrder] = useState<Order | null>(null);
  const [liveFix, setLiveFix] = useState<LiveFix | null>(null);
  const [live, setLiveConnected] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const next = await Orders.get(id!);
      setOrder((prev) => mergeOrderTrackingSnapshot(prev, next));
      setLiveFix((prev) => mergeLiveFix(prev, liveFixFromOrder(next)));
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const orderId = Number(id);
    if (!Number.isFinite(orderId) || orderId <= 0) return;
    const channel = openOrderTrackingChannel({
      orderId,
      pollIntervalMs: 5_000,
      onConnectionChange: setLiveConnected,
      onPoll: load,
      onEvent: (ev) => {
        if (notifyTrackingAlert(ev)) {
          if (ev.type === 'stop_alert') void load();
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
          setLiveFix((prev) => mergeLiveFix(prev, fix));
          setOrder((prev) => {
            if (!prev || !isNewerLiveFix(liveFixFromOrder(prev), fix)) return prev;
            return {
              ...prev,
              current_location_lat: fix.lat,
              current_location_lng: fix.lng,
              driver_last_seen_at: fix.at || prev.driver_last_seen_at,
              estimated_eta_minutes:
                ev.estimated_eta_minutes != null ? ev.estimated_eta_minutes : prev.estimated_eta_minutes,
              driver_presence: ev.driver_presence !== undefined ? ev.driver_presence : prev.driver_presence,
            };
          });
          return;
        }
        if (ORDER_REFRESH_EVENTS.has(ev.type)) void load();
      },
    });
    return () => channel.stop();
  }, [id, load]);

  if (loading && !order) return <Spinner />;
  if (!order)
    return (
      <div className="page">
        <BackHeader title={t('Отслеживание')} />
        <ErrorBox error={error} />
      </div>
    );

  const code = order.status.code;
  const moving = code === 'in_progress' || code === 'in_transit';
  const isDriver = Boolean(user?.is_driver && order.driver?.id === user.id);
  const st = ORDER_STATUS[code] ?? { label: order.status.name, tone: '' };

  return (
    <div className="page" style={{ paddingBottom: 0 }}>
      <BackHeader title={t('Отслеживание заказа №{id}', { id: order.id })} />
      <div className="card" style={{ marginBottom: 8 }}>
        <div className="row between">
          <span className={`badge ${st.tone}`}>{st.label}</span>
          <span className="price">{money(order.total_amount, order.advertisement.currency)}</span>
        </div>
        {order.driver && (
          <div className="muted small" style={{ marginTop: 6 }}>
            <Icon name="truck" size={14} /> {fullName(order.driver)}
            {order.estimated_eta_minutes != null && moving && (
              <> · {t('~{n} мин', { n: order.estimated_eta_minutes })}</>
            )}
            {moving && (
              <>
                {' · '}
                <span className={live ? 'badge success' : 'badge muted'}>
                  {live ? t('онлайн') : t('обновление…')}
                </span>
              </>
            )}
          </div>
        )}
      </div>

      <div style={{ flex: 1, minHeight: 300 }}>
        <TrackMap order={order} live={moving} liveFix={liveFix} />
      </div>
      {isDriver && order.status.code !== 'completed' && <RouteNav order={order} />}

      {order.route_stops?.length > 0 && (
        <div className="card" style={{ marginTop: 8 }}>
          <ul className="timeline">
            {order.route_stops.map((s) => (
              <li key={s.id ?? s.sequence}>
                <b>{s.stop_type === 'pickup' ? t('Погрузка') : t('Выгрузка')}</b>
                <span className="muted small"> · {s.status ?? 'pending'}</span>
                <div className="small">{s.address}</div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {order.completed_at && (
        <div className="muted small" style={{ padding: '8px 4px', textAlign: 'center' }}>
          {t('Завершён')}: {formatTime(new Date(order.completed_at))}
        </div>
      )}
    </div>
  );
}
