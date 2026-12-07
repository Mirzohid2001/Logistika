import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Chats, Orders } from '../api/endpoints';
import type { LiveFix, Order, RouteStop } from '../api/types';
import AdInfo from '../components/AdInfo';
import { RouteLine } from '../components/AdCard';
import OrderQr from '../components/OrderQr';
import RateOrder from '../components/RateOrder';
import SOSAlertPanel from '../components/SOSAlertPanel';
import SOSButton from '../components/SOSButton';
import TrackingSharePanel from '../components/TrackingSharePanel';
import TrackMap from '../components/TrackMap';
import RouteNav from '../components/RouteNav';
import TelegramLiveShare from '../components/TelegramLiveShare';
import TrustBadges from '../components/TrustBadges';
import { reorderFromOrder } from '../api/growth';
import { BackHeader, ErrorBox, Spinner, toast, useAsync } from '../components/ui';
import Icon from '../components/Icon';
import { ORDER_STATUS, date, fullName, money } from '../format';
import { confirmDialog, haptic } from '../telegram';
import { nativeHandoffAvailable, openNativeDriverOrder } from '../nativeApp';
import { useAuth } from '../auth';
import { formatTime, t, tMap } from '../i18n';
import { openOrderTrackingChannel } from '../realtime/orderTracking';
import { activeRouteStop } from '../realtime/routeGeometry';
import {
  LOCATION_UPLOAD_MS,
  getDriverLocationSnapshot,
  startDriverLocationSession,
  stopDriverLocationSession,
  subscribeDriverLocationSession,
} from '../realtime/driverLocationSession';
import { notifyTrackingAlert } from '../realtime/trackingAlerts';
import {
  ORDER_REFRESH_EVENTS,
  isNewerLiveFix,
  liveFixFromOrder,
  mergeLiveFix,
  mergeOrderTrackingSnapshot,
} from '../realtime/trackingUpdates';

const STOP_STATUS: Record<string, string> = tMap({
  pending: 'ожидает',
  arrived: 'на месте',
  completed: 'выполнено',
  skipped: 'пропущено',
});

/** 2115 → "~35 ч 15 мин" instead of minutes only. */
function formatEta(minutes: number): string {
  if (minutes < 60) return t('~{n} мин', { n: minutes });
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? t('~{h} ч {m} мин', { h, m }) : t('~{h} ч', { h });
}

function getPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error(t('Геолокация недоступна на этом устройстве')));
    navigator.geolocation.getCurrentPosition(resolve, () => reject(new Error(t('Нет доступа к геолокации'))), {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 10000,
    });
  });
}

export default function OrderDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [openingChat, setOpeningChat] = useState(false);
  const { data: order, error: loadError, loading, setData } = useAsync(() => Orders.get(id!), [id]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const refresh = useCallback(async () => {
    const next = await Orders.get(id!);
    setData((prev) => mergeOrderTrackingSnapshot(prev, next));
  }, [id, setData]);
  const [liveFix, setLiveFix] = useState<LiveFix | null>(null);

  // Live WS while the order is active (same channel as mobile OrderDetail / tracking screens).
  useEffect(() => {
    if (!order || !id) return;
    const orderId = Number(id);
    if (!Number.isFinite(orderId) || orderId <= 0) return;
    const code = order.status.code;
    const isActive =
      code === 'pending' || code === 'approved_by_client' || code === 'in_progress' || code === 'in_transit';
    if (!isActive) return;
    const channel = openOrderTrackingChannel({
      orderId,
      pollIntervalMs: LOCATION_UPLOAD_MS,
      onPoll: () => refresh().catch(() => undefined),
      onEvent: (ev) => {
        if (notifyTrackingAlert(ev)) {
          if (ev.type === 'stop_alert') void refresh().catch(() => undefined);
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
          setData((prev) => {
            if (!prev || !isNewerLiveFix(liveFixFromOrder(prev), fix)) return prev;
            return {
              ...prev,
              current_location_lat: fix.lat,
              current_location_lng: fix.lng,
              driver_last_seen_at: fix.at || prev.driver_last_seen_at,
              estimated_eta_minutes:
                ev.estimated_eta_minutes != null ? ev.estimated_eta_minutes : prev.estimated_eta_minutes,
            };
          });
          return;
        }
        if (ORDER_REFRESH_EVENTS.has(ev.type)) void refresh().catch(() => undefined);
      },
    });
    return () => channel.stop();
  }, [id, order?.status.code, refresh, setData]);

  useEffect(() => {
    if (!order) return;
    setLiveFix((prev) => mergeLiveFix(prev, liveFixFromOrder(order)));
  }, [order?.id, order?.current_location_lat, order?.current_location_lng, order?.driver_last_seen_at]);

  const run = async (fn: () => Promise<unknown>, message?: string, confirmText?: string) => {
    if (confirmText && !(await confirmDialog(confirmText))) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
      haptic('success');
      if (message) toast(message);
      await refresh();
    } catch (e) {
      haptic('error');
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Spinner />;
  if (!order)
    return (
      <div className="page">
        <BackHeader title={t('Заказ')} />
        <ErrorBox error={loadError} />
      </div>
    );

  // Capabilities follow order membership, not the active marketplace shell tab.
  const isDriver = Boolean(user?.is_driver && order.driver?.id === user.id);
  const code = order.status.code;
  const st = ORDER_STATUS[code] ?? { label: order.status.name, tone: '' };
  const other = isDriver ? order.client : order.driver;
  const act = (action: string, message: string, confirmText?: string, body: unknown = {}) =>
    run(() => Orders.action(order.id, action, body), message, confirmText);
  const moving = code === 'in_progress' || code === 'in_transit';
  // The driver needs A→B on the map as soon as the order is theirs, not only once moving.
  const showMap = moving || code === 'completed' || code === 'approved_by_client';

  const openChat = async () => {
    setOpeningChat(true);
    try {
      const chat = await Chats.forOrder(order.id);
      navigate(`/chats/${chat.id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : t('Чат недоступен'));
    } finally {
      setOpeningChat(false);
    }
  };

  const contactButtons = other && (
    <div className="btn-row">
      <button className="btn secondary" disabled={openingChat} onClick={openChat}>
        <Icon name="chat" size={18} />
        {t('Написать')}
      </button>
      {other.phone && (
        <a className="btn secondary" href={`tel:${other.phone}`}>
          <Icon name="phone" size={18} />
          {t('Позвонить')}
        </a>
      )}
    </div>
  );

  if (isDriver) {
    // Driver: what to do now first (stage action, navigation, being visible),
    // then the map and the route; paperwork and cancelling at the bottom.
    const stop = activeRouteStop(order.route_stops);
    const eta = order.estimated_eta_minutes;
    return (
      <div className="page">
        <BackHeader title={t('Заказ №{id}', { id: order.id })} />

        {order.active_sos && order.active_sos.status !== 'resolved' && (
          <SOSAlertPanel
            alert={order.active_sos}
            driverPhone={order.driver?.phone}
            readOnly
            onUpdated={(a) => setData({ ...order, active_sos: a })}
          />
        )}

        <div className="card trip-card">
          <div className="row between">
            <span className={`badge ${st.tone}`}>{st.label}</span>
            <span className="price">{money(order.total_amount, order.advertisement.currency)}</span>
          </div>
          <div className="mt-2">
            <RouteLine ad={order.advertisement} />
          </div>
          {stop && code !== 'completed' && (
            <div className="trip-next">
              <span className={`trip-dot ${stop.stop_type === 'pickup' ? 'pickup' : 'dropoff'}`} />
              <div className="grow">
                <div className="muted small">
                  {stop.stop_type === 'pickup' ? t('Погрузка') : t('Выгрузка')}
                  {eta != null && moving ? ` · ${formatEta(eta)}` : ''}
                </div>
                <b>{stop.address || '—'}</b>
              </div>
            </div>
          )}
          <ErrorBox error={error} />
          <DriverActions order={order} busy={busy} act={act} run={run} part="main" />
          {code !== 'completed' && <RouteNav order={order} />}
        </div>

        <TelegramLiveShare order={order} />

        {showMap && (
          <div className="section-block">
            <TrackMap order={order} live={moving} liveFix={liveFix} />
            {moving && (
              <Link to={`/orders/${order.id}/tracking`} className="btn secondary block mt-2">
                <Icon name="pin" size={16} /> {t('Полная карта')}
              </Link>
            )}
          </div>
        )}

        <DriverActions order={order} busy={busy} act={act} run={run} part="gps" />

        {other && (
          <div className="section-block">
            <div className="section-title">{t('Клиент')}</div>
            <div className="card">
              <div className="row between">
                <b>{fullName(other)}</b>
                <TrustBadges user={other} />
              </div>
              {other.phone && <div className="muted small mt-1">{other.phone}</div>}
              {contactButtons}
            </div>
          </div>
        )}

        {code === 'completed' && user && other && (
          <>
            <div className="section-title">{t('Отзыв')}</div>
            <RateOrder orderId={order.id} me={user.id} other={other} />
          </>
        )}

        {order.route_stops?.length > 0 && (
          <div className="section-block">
            <div className="section-title">{t('Маршрут')}</div>
            <div className="card">
              <ul className="timeline">
                {order.route_stops.map((s) => (
                  <li key={s.id ?? s.sequence}>
                    <b>{s.stop_type === 'pickup' ? t('Погрузка') : t('Выгрузка')}</b>{' '}
                    <span className="muted small">· {STOP_STATUS[s.status ?? 'pending']}</span>
                    <div className="small">{s.address}</div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        <div className="section-title">{t('Груз')}</div>
        <AdInfo ad={order.advertisement} />

        <div className="section-block stack">
          {(code === 'pending' || code === 'approved_by_client' || moving) && (
            <OrderQr orderId={order.id} mode="verify" />
          )}
          {moving && <TrackingSharePanel orderId={order.id} existingToken={order.tracking_share?.token} />}
          {moving && !order.active_sos && <SOSButton orderId={order.id} onSent={refresh} />}
          <dl className="kv card">
            <dt>{t('Создан')}</dt>
            <dd>{date(order.created_at, true)}</dd>
            {order.started_at && (
              <>
                <dt>{t('Начат')}</dt>
                <dd>{date(order.started_at, true)}</dd>
              </>
            )}
          </dl>
          <DriverActions order={order} busy={busy} act={act} run={run} part="danger" />
        </div>

        {other && code !== 'new' && code !== 'pending' && (
          <Link to={`/orders/${order.id}/complaint`} className="btn ghost danger block mt-4">
            <Icon name="flag" size={18} />
            {t('Пожаловаться на клиента')}
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="page">
      <BackHeader title={t('Заказ №{id}', { id: order.id })} />

      {order.active_sos && order.active_sos.status !== 'resolved' && (
        <SOSAlertPanel
          alert={order.active_sos}
          driverPhone={order.driver?.phone}
          readOnly
          onUpdated={(a) => setData({ ...order, active_sos: a })}
        />
      )}

      <div className="card">
        <div className="row between">
          <span className={`badge ${st.tone}`}>{st.label}</span>
          <span className="price">{money(order.total_amount, order.advertisement.currency)}</span>
        </div>
        <dl className="kv card-divider">
          <dt>{isDriver ? t('Клиент') : t('Водитель')}</dt>
          <dd>
            {fullName(other)}
            {other && (
              <span style={{ marginLeft: 6 }}>
                <TrustBadges user={other} />
              </span>
            )}
          </dd>
          {other?.phone && (
            <>
              <dt>{t('Телефон')}</dt>
              <dd>
                <a href={`tel:${other.phone}`}>{other.phone}</a>
              </dd>
            </>
          )}
          <dt>{t('Создан')}</dt>
          <dd>{date(order.created_at, true)}</dd>
          {order.started_at && (
            <>
              <dt>{t('Начат')}</dt>
              <dd>{date(order.started_at, true)}</dd>
            </>
          )}
          {order.estimated_eta_minutes != null && (code === 'in_progress' || code === 'in_transit') && (
            <>
              <dt>{t('Прибытие через')}</dt>
              <dd>{formatEta(order.estimated_eta_minutes)}</dd>
            </>
          )}
        </dl>
        {other && (
          <div className="btn-row">
            <button className="btn secondary" disabled={openingChat} onClick={openChat}>
              <Icon name="chat" size={18} />
              {t('Написать')}
            </button>
            {other.phone && (
              <a className="btn secondary" href={`tel:${other.phone}`}>
                <Icon name="phone" size={18} />
                {t('Позвонить')}
              </a>
            )}
          </div>
        )}
      </div>

      <ErrorBox error={error} />

      <div className="section-block stack">
        <ClientActions order={order} busy={busy} act={act} />

        {!isDriver && code === 'completed' && user && order.client?.id === user.id && (
          <RepeatCargo orderId={order.id} />
        )}

        {moving && (
          <TrackingSharePanel orderId={order.id} existingToken={order.tracking_share?.token} />
        )}

        {(code === 'pending' || code === 'approved_by_client' || moving) && (
          <OrderQr orderId={order.id} mode={isDriver ? 'verify' : 'approve'} />
        )}

        {isDriver && moving && !order.active_sos && (
          <SOSButton orderId={order.id} onSent={refresh} />
        )}
      </div>

      {code === 'completed' && other && user && (
        <>
          <div className="section-title">{t('Отзыв')}</div>
          <RateOrder orderId={order.id} me={user.id} other={other} />
        </>
      )}

      {showMap && (
        <div className="section-block">
          <div className="section-title">
            {moving ? t('Где груз') : code === 'completed' ? t('Трек поездки') : t('Маршрут')}
          </div>
          <TrackMap order={order} live={moving} liveFix={liveFix} />
          {moving && (
            <Link to={`/orders/${order.id}/tracking`} className="btn secondary block mt-2">
              <Icon name="pin" size={16} /> {t('Полная карта')}
            </Link>
          )}
        </div>
      )}

      {order.return_quality ? (
        <div className="card block-gap">
          <b>{t('Качество возврата')}</b>
          <dl className="kv mt-2">
            <dt>{t('Статус')}</dt>
            <dd>
              <span className={`badge ${order.return_quality.quality_status === 'ok' ? 'success' : order.return_quality.quality_status === 'damaged' ? 'danger' : 'warning'}`}>
                {order.return_quality.quality_status === 'ok' ? t('Норма') : order.return_quality.quality_status === 'damaged' ? t('Повреждён') : t('Вскрыт')}
              </span>
            </dd>
            {order.return_quality.note && (
              <>
                <dt>{t('Комментарий')}</dt>
                <dd>{order.return_quality.note}</dd>
              </>
            )}
          </dl>
          {order.return_quality.photo && (
            <a href={order.return_quality.photo} target="_blank" rel="noreferrer">
              <img src={order.return_quality.photo} alt={t('Фото')} className="mt-2" style={{ maxWidth: '100%', borderRadius: 'var(--r-sm)' }} />
            </a>
          )}
        </div>
      ) : (
        code === 'completed' && <ReturnQualityForm orderId={order.id} onDone={refresh} />
      )}

      {order.route_stops?.length > 0 && (
        <div className="section-block">
          <div className="section-title">{t('Маршрут')}</div>
          <div className="card">
            <ul className="timeline">
              {order.route_stops.map((s) => (
                <li key={s.id ?? s.sequence}>
                  <b>{s.stop_type === 'pickup' ? t('Погрузка') : t('Выгрузка')}</b>{' '}
                  <span className="muted small">· {STOP_STATUS[s.status ?? 'pending']}</span>
                  <div className="small">{s.address}</div>
                  {isDriver && s.status === 'arrived' && s.id && (
                    <button
                      className="btn secondary sm mt-2"
                      disabled={busy}
                      onClick={() => run(() => Orders.completeStop(order.id, s.id!), t('Точка выполнена'))}
                    >
                      {s.stop_type === 'pickup' ? t('Груз погружен') : t('Точка выполнена')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className="section-title">{t('Груз')}</div>
      <AdInfo ad={order.advertisement} />

      {other && code !== 'new' && code !== 'pending' && (
        <Link to={`/orders/${order.id}/complaint`} className="btn ghost danger block mt-4">
          <Icon name="flag" size={18} />
          {isDriver ? t('Пожаловаться на клиента') : t('Пожаловаться на водителя')}
        </Link>
      )}
    </div>
  );
}

type Act = (action: string, message: string, confirmText?: string, body?: unknown) => Promise<void>;

/** Client: post the same cargo again (new open ad, dates cleared) and open it for editing. */
function RepeatCargo({ orderId }: { orderId: number }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const repeat = async () => {
    setBusy(true);
    setError(null);
    try {
      const ad = await reorderFromOrder(orderId);
      haptic('success');
      toast(t('Груз создан повторно. Укажите дату погрузки.'));
      navigate(`/ads/${ad.id}/edit`);
    } catch (e) {
      haptic('error');
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <ErrorBox error={error} />
      <button className="btn secondary block" disabled={busy} onClick={repeat}>
        <Icon name="refresh" size={18} />
        {busy ? t('Создаём…') : t('Повторить груз')}
      </button>
    </>
  );
}

function ClientActions({ order, busy, act }: { order: Order; busy: boolean; act: Act }) {
  const code = order.status.code;
  const podReady = Boolean(order.proof_of_delivery);
  return (
    <>
      {code === 'pending' && (
        <div className="btn-row">
          <button className="btn" disabled={busy} onClick={() => act('approve', t('Заказ подтверждён'))}>
            {t('Подтвердить')}
          </button>
          <button
            className="btn danger"
            disabled={busy}
            onClick={() => act('decline', t('Заказ отклонён'), t('Отклонить заказ? Груз снова станет доступен.'))}
          >
            {t('Отклонить')}
          </button>
        </div>
      )}
      {code === 'approved_by_client' && (
        <div className="btn-row">
          <button
            className="btn danger"
            disabled={busy}
            onClick={() => act('decline', t('Заказ отменён'), t('Отменить заказ до начала перевозки?'))}
          >
            {t('Отменить заказ')}
          </button>
        </div>
      )}
      {code === 'in_transit' && podReady && !order.client_delivery_confirmed && (
        <div className="card">
          <p className="mt-0">{t('Водитель отметил доставку. Груз получен?')}</p>
          <div className="btn-row">
            <button
              className="btn"
              disabled={busy}
              onClick={() => act('confirm-delivery', t('Доставка подтверждена'), undefined, { received: true })}
            >
              {t('Да, получен')}
            </button>
            <button
              className="btn danger"
              disabled={busy}
              onClick={() => act('confirm-delivery', t('Отмечено: не получен'), undefined, { received: false })}
            >
              {t('Нет')}
            </button>
          </div>
        </div>
      )}
      {(code === 'in_progress' || code === 'in_transit') && (
        <div className="btn-row">
          <button
            className="btn ghost"
            disabled={busy}
            onClick={() => act('cancel', t('Заказ отменён'), t('Отменить заказ в пути? Условия возврата — в правилах платформы.'))}
          >
            {t('Отменить заказ')}
          </button>
        </div>
      )}
    </>
  );
}

type DriverPart = 'main' | 'gps' | 'danger';

function DriverActions({
  order,
  busy,
  act,
  run,
  part,
}: {
  order: Order;
  busy: boolean;
  act: Act;
  run: (fn: () => Promise<unknown>, message?: string) => Promise<void>;
  part: DriverPart;
}) {
  if (part === 'gps') return <DriverGps order={order} />;
  if (part === 'danger') return <DriverDanger order={order} busy={busy} act={act} />;
  return <DriverStage order={order} busy={busy} act={act} run={run} />;
}

/** The one thing to do next in the trip, as a big button. */
function DriverStage({
  order,
  busy,
  act,
  run,
}: {
  order: Order;
  busy: boolean;
  act: Act;
  run: (fn: () => Promise<unknown>, message?: string) => Promise<void>;
}) {
  const code = order.status.code;
  const pickupArrived = (order.route_stops ?? []).find((s) => s.stop_type === 'pickup' && s.status === 'arrived');
  const deliveryStop = [...(order.route_stops ?? [])].reverse().find((s) => s.stop_type === 'delivery');
  const canSubmitPod = code === 'in_transit' && !order.proof_of_delivery;

  return (
    <div className="stack-sm mt-3">
      {code === 'pending' && <div className="notice">{t('Ждём подтверждения заказа клиентом.')}</div>}
      {code === 'approved_by_client' && (
        <button className="btn block" disabled={busy} onClick={() => run(() => Orders.action(order.id, 'start'), t('Поездка начата'))}>
          {t('Начать поездку')}
        </button>
      )}
      {code === 'in_progress' && pickupArrived?.id && (
        <button
          className="btn block"
          disabled={busy}
          onClick={() => run(() => Orders.completeStop(order.id, pickupArrived.id!), t('Точка выполнена'))}
        >
          {t('Груз погружен')}
        </button>
      )}
      {code === 'in_progress' && (
        <button
          className={`btn block ${pickupArrived ? 'secondary' : ''}`}
          disabled={busy}
          onClick={() => act('depart', t('Статус: в пути'))}
        >
          {t('Выехал с погрузки')}
        </button>
      )}
      {canSubmitPod && deliveryStop && (
        <ProofOfDelivery order={order} stop={deliveryStop} onDone={() => run(async () => undefined)} />
      )}
      {code === 'in_transit' && order.proof_of_delivery && (
        order.client_delivery_confirmed ? (
          <>
            <p className="mt-0 mb-0">{t('Клиент подтвердил получение.')}</p>
            <button
              className="btn block"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  // The API refuses to complete while a stop is still open; close the ones already reached.
                  for (const s of order.route_stops ?? []) {
                    if (s.id && s.status === 'arrived') await Orders.completeStop(order.id, s.id);
                  }
                  await Orders.action(order.id, 'complete');
                }, t('Заказ выполнен'))
              }
            >
              {t('Завершить заказ')}
            </button>
          </>
        ) : (
          <p className="muted mb-0 mt-0">{t('Акт доставки отправлен. Ждём подтверждения клиента.')}</p>
        )
      )}
    </div>
  );
}

/** In-app GPS (Mini App in front). Owns the global location session for this order. */
function DriverGps({ order }: { order: Order }) {
  const code = order.status.code;
  const moving = code === 'in_progress' || code === 'in_transit';
  const initial = getDriverLocationSnapshot();
  const [sharing, setSharing] = useState(() => {
    if (!moving) return false;
    // Resume existing global session for this order; otherwise default ON for a moving trip.
    if (initial.orderId === order.id) return initial.sharing;
    if (initial.orderId == null) return true;
    return false;
  });
  const [lastSent, setLastSent] = useState<Date | null>(
    initial.orderId === order.id && initial.lastSentAt ? new Date(initial.lastSentAt) : null,
  );
  const [atRisk, setAtRisk] = useState(initial.orderId === order.id && initial.atRisk);

  // Keep global GPS session in sync with this order (survives leaving the screen).
  useEffect(() => {
    if (!moving) {
      stopDriverLocationSession(order.id);
      setSharing(false);
      return;
    }
    if (sharing) startDriverLocationSession(order.id);
    else stopDriverLocationSession(order.id);
  }, [moving, sharing, order.id]);

  // When this order newly becomes moving (e.g. Start trip), turn sharing on once.
  useEffect(() => {
    if (!moving) return;
    const snap = getDriverLocationSnapshot();
    if (snap.orderId == null || snap.orderId === order.id) {
      setSharing(true);
    }
  }, [moving, order.id]);

  useEffect(() => {
    return subscribeDriverLocationSession((snap) => {
      if (snap.orderId != null && snap.orderId !== order.id) {
        // Another trip owns the global session — don't show this order as tracking.
        setSharing(false);
        setLastSent(null);
        setAtRisk(false);
        return;
      }
      if (snap.orderId == null) {
        setAtRisk(false);
        return;
      }
      if (snap.lastSentAt) setLastSent(new Date(snap.lastSentAt));
      else setLastSent(null);
      setAtRisk(snap.atRisk);
      setSharing(snap.sharing);
    });
  }, [order.id]);

  if (!moving) return null;
  // With Telegram live location on, the in-app GPS is only a bonus: keep it quiet.
  const liveOn = Boolean(order.telegram_live_location?.active);
  const native = nativeHandoffAvailable();

  return (
    <div className="card mt-2">
      <div className="row between gap-3">
        <div className="grow">
          <b>{t('GPS в приложении')}</b>
          <div className="muted small">
            {sharing
              ? lastSent
                ? t('Отправлено в {time}', { time: formatTime(lastSent) })
                : t('Определяем…')
              : t('Нужна, чтобы отмечать прибытие на точки')}
          </div>
        </div>
        <button className={`btn sm ${sharing ? 'secondary' : ''}`} onClick={() => setSharing((v) => !v)}>
          {sharing ? t('Выкл.') : t('Включить')}
        </button>
      </div>
      {sharing && !liveOn && (native || atRisk) && (
        <div className="stack-sm mt-3">
          <p className="notice mb-0">
            {atRisk
              ? t('Фон в Mini App недоступен. Откройте приложение Logivo — там GPS работает в фоне.')
              : t('Для фона нужен Logivo app. Mini App останавливает GPS, если система его закроет.')}
          </p>
          {native && (
            <button
              type="button"
              className="btn block"
              onClick={() => {
                haptic('light');
                openNativeDriverOrder(order.id);
              }}
            >
              {t('Открыть Logivo app (фон GPS)')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Refusing or cancelling: kept at the bottom, away from the trip buttons. */
function DriverDanger({ order, busy, act }: { order: Order; busy: boolean; act: Act }) {
  const code = order.status.code;
  if (code === 'approved_by_client') {
    return (
      <button
        className="btn ghost danger block"
        disabled={busy}
        onClick={() => act('reject', t('Вы отказались от заказа'), t('Отказаться от заказа?'))}
      >
        {t('Отказаться от заказа')}
      </button>
    );
  }
  if (code === 'in_progress' || code === 'in_transit') {
    return (
      <button
        className="btn ghost danger block"
        disabled={busy}
        onClick={() => act('cancel', t('Заказ отменён'), t('Отменить заказ в пути? Это повлияет на рейтинг.'))}
      >
        {t('Отменить заказ')}
      </button>
    );
  }
  return null;
}

function ReturnQualityForm({ orderId, onDone }: { orderId: number; onDone: () => Promise<unknown> }) {
  const [status, setStatus] = useState('ok');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [open, setOpen] = useState(false);

  if (!open)
    return (
      <button className="btn ghost block mt-3" onClick={() => setOpen(true)}>
        {t('Оценить качество возврата')}
      </button>
    );

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('quality_status', status);
      if (note.trim()) form.append('note', note.trim());
      if (photo) form.append('photo', photo);
      await Orders.returnQuality(orderId, form);
      haptic('success');
      toast(t('Качество возврата сохранено'));
      await onDone();
    } catch (e) {
      haptic('error');
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card block-gap">
      <b>{t('Качество возврата')}</b>
      <div className="chips mt-2">
        {(['ok', 'opened', 'damaged'] as const).map((v) => (
          <button key={v} type="button" className={`chip ${status === v ? 'active' : ''}`} onClick={() => setStatus(v)}>
            {v === 'ok' ? t('Норма') : v === 'damaged' ? t('Повреждён') : t('Вскрыт')}
          </button>
        ))}
      </div>
      <label className="field mt-2">
        <span>{t('Комментарий')}</span>
        <textarea className="input" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <label className="field">
        <span>{t('Фото')}</span>
        <input className="input" type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
      </label>
      <ErrorBox error={error} />
      <button className="btn block" disabled={busy} onClick={submit}>
        {busy ? t('Сохранение…') : t('Сохранить')}
      </button>
    </div>
  );
}

function ProofOfDelivery({ order, stop, onDone }: { order: Order; stop: RouteStop; onDone: () => void }) {
  const [name, setName] = useState(order.advertisement.receiver_name ?? '');
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = async () => {
    if (!photo || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const pos = await getPosition();
      const form = new FormData();
      form.append('receiver_name', name.trim());
      form.append('receiver_signature', name.trim());
      form.append('delivery_photo', photo);
      form.append('delivered_lat', pos.coords.latitude.toFixed(6));
      form.append('delivered_lng', pos.coords.longitude.toFixed(6));
      await Orders.proofOfDelivery(order.id, form);
      haptic('success');
      toast(t('Акт доставки отправлен'));
      onDone();
    } catch (e) {
      haptic('error');
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <b>{t('Сдать груз')}</b>
      <p className="muted small mt-1 mb-3">
        {t('Будьте на точке выгрузки ({address}). Сфотографируйте груз и укажите получателя.', { address: stop.address })}
      </p>
      <label className="field">
        <span>{t('Получатель')}</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        <span>{t('Фото груза')}</span>
        <input
          className="input"
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
        />
      </label>
      <ErrorBox error={error} />
      <button className="btn block" disabled={busy || !photo || !name.trim()} onClick={submit}>
        {busy ? t('Отправляем…') : t('Отправить акт доставки')}
      </button>
    </div>
  );
}
