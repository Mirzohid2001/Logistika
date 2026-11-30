import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Chats, Orders } from '../api/endpoints';
import type { Order, RouteStop } from '../api/types';
import AdInfo from '../components/AdInfo';
import OrderQr from '../components/OrderQr';
import RateOrder from '../components/RateOrder';
import SOSAlertPanel from '../components/SOSAlertPanel';
import SOSButton from '../components/SOSButton';
import TrackingSharePanel from '../components/TrackingSharePanel';
import TrackMap from '../components/TrackMap';
import { BackHeader, ErrorBox, Spinner, toast, useAsync } from '../components/ui';
import Icon from '../components/Icon';
import { ORDER_STATUS, date, fullName, money } from '../format';
import { confirmDialog, haptic } from '../telegram';
import { useAuth } from '../auth';
import { formatTime, t, tMap } from '../i18n';

const STOP_STATUS: Record<string, string> = tMap({
  pending: 'ожидает',
  arrived: 'на месте',
  completed: 'выполнено',
  skipped: 'пропущено',
});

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

  const refresh = useCallback(async () => setData(await Orders.get(id!)), [id, setData]);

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
  const showMap = moving || code === 'completed';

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
          <span className="price" style={{ fontSize: 20 }}>{money(order.total_amount, order.advertisement.currency)}</span>
        </div>
        <dl className="kv" style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--hairline)' }}>
          <dt>{isDriver ? t('Клиент') : t('Водитель')}</dt>
          <dd>{fullName(other)}</dd>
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
              <dd>{t('~{n} мин', { n: order.estimated_eta_minutes })}</dd>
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
      {isDriver ? (
        <DriverActions order={order} busy={busy} act={act} run={run} />
      ) : (
        <ClientActions order={order} busy={busy} act={act} />
      )}

      {moving && (
        <TrackingSharePanel orderId={order.id} existingToken={order.tracking_share?.token} />
      )}

      {(code === 'pending' || code === 'approved_by_client' || moving) && (
        <OrderQr orderId={order.id} mode={isDriver ? 'verify' : 'approve'} />
      )}

      {isDriver && moving && !order.active_sos && (
        <div style={{ marginTop: 10 }}>
          <SOSButton orderId={order.id} onSent={refresh} />
        </div>
      )}

      {code === 'completed' && other && user && (
        <>
          <div className="section-title">{t('Отзыв')}</div>
          <RateOrder orderId={order.id} me={user.id} other={other} />
        </>
      )}

      {showMap && (
        <>
          <div className="section-title">{moving ? t('Где груз') : t('Трек поездки')}</div>
          <TrackMap order={order} live={moving} />
        </>
      )}

      {order.route_stops?.length > 0 && (
        <>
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
                      className="btn secondary sm"
                      style={{ marginTop: 8 }}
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
        </>
      )}

      <div className="section-title">{t('Груз')}</div>
      <AdInfo ad={order.advertisement} />

      {other && code !== 'new' && code !== 'pending' && (
        <Link to={`/orders/${order.id}/complaint`} className="btn ghost danger block" style={{ marginTop: 16 }}>
          <Icon name="flag" size={18} />
          {isDriver ? t('Пожаловаться на клиента') : t('Пожаловаться на водителя')}
        </Link>
      )}
    </div>
  );
}

type Act = (action: string, message: string, confirmText?: string, body?: unknown) => Promise<void>;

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
        <div className="card" style={{ marginTop: 10 }}>
          <p style={{ marginTop: 0 }}>{t('Водитель отметил доставку. Груз получен?')}</p>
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

function DriverActions({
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
  const moving = code === 'in_progress' || code === 'in_transit';
  const [sharing, setSharing] = useState(moving);
  const [lastSent, setLastSent] = useState<Date | null>(null);
  const watchId = useRef<number | null>(null);
  const timer = useRef<number | null>(null);

  const sendLocation = useCallback(
    async (coords?: GeolocationCoordinates, appState: 'foreground' | 'background' = 'foreground') => {
      const pos = coords
        ? { latitude: coords.latitude, longitude: coords.longitude, speed: coords.speed, heading: coords.heading }
        : await getPosition().then((p) => ({
            latitude: p.coords.latitude,
            longitude: p.coords.longitude,
            speed: p.coords.speed,
            heading: p.coords.heading,
          }));
      await Orders.updateLocation(order.id, pos.latitude, pos.longitude, {
        app_state: appState,
        ...(pos.speed != null && pos.speed >= 0 ? { speed_mps: pos.speed } : {}),
        ...(pos.heading != null && pos.heading >= 0 ? { heading: pos.heading } : {}),
      });
      setLastSent(new Date());
    },
    [order.id],
  );

  // Best-effort foreground tracking: watchPosition + 20s interval while Mini App is visible.
  useEffect(() => {
    if (!moving || !sharing) return;
    const tick = (state: 'foreground' | 'background' = 'foreground') =>
      sendLocation(undefined, state).catch(() => undefined);
    tick();
    timer.current = window.setInterval(() => tick(document.visibilityState === 'visible' ? 'foreground' : 'background'), 20000);
    if (navigator.geolocation) {
      watchId.current = navigator.geolocation.watchPosition(
        (pos) => {
          if (document.visibilityState !== 'visible') return;
          sendLocation(pos.coords, 'foreground').catch(() => undefined);
        },
        () => undefined,
        { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
      );
    }
    const onVis = () => {
      if (document.visibilityState === 'visible') tick('foreground');
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      if (timer.current) window.clearInterval(timer.current);
      if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [moving, sharing, sendLocation]);

  const deliveryStop = [...(order.route_stops ?? [])].reverse().find((s) => s.stop_type === 'delivery');
  const canSubmitPod = code === 'in_transit' && !order.proof_of_delivery;

  return (
    <>
      {code === 'approved_by_client' && (
        <div className="btn-row">
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await Orders.action(order.id, 'start');
                setSharing(true);
              }, t('Поездка начата'))
            }
          >
            {t('Начать поездку')}
          </button>
          <button
            className="btn danger"
            disabled={busy}
            onClick={() => act('reject', t('Вы отказались от заказа'), t('Отказаться от заказа?'))}
          >
            {t('Отказаться')}
          </button>
        </div>
      )}
      {code === 'pending' && <div className="notice">{t('Ждём подтверждения заказа клиентом.')}</div>}

      {moving && (
        <div className="card" style={{ marginTop: 10 }}>
          <div className="row between">
            <div>
              <b>{t('Геолокация')}</b>
              <div className="muted small">
                {sharing
                  ? lastSent
                    ? t('Отправлено в {time}', {
                        time: formatTime(lastSent),
                      })
                    : t('Определяем…')
                  : t('Нужна, чтобы отмечать прибытие на точки')}
              </div>
            </div>
            <button className={`btn ${sharing ? 'secondary' : ''}`} onClick={() => setSharing((v) => !v)}>
              {sharing ? t('Выкл.') : t('Включить')}
            </button>
          </div>
          {code === 'in_progress' && (
            <div className="btn-row">
              <button className="btn secondary" disabled={busy} onClick={() => act('depart', t('Статус: в пути'))}>
                {t('Выехал с погрузки')}
              </button>
            </div>
          )}
        </div>
      )}

      {canSubmitPod && deliveryStop && <ProofOfDelivery order={order} stop={deliveryStop} onDone={() => run(async () => undefined)} />}

      {code === 'in_transit' && order.proof_of_delivery && (
        <div className="card" style={{ marginTop: 10 }}>
          {order.client_delivery_confirmed ? (
            <>
              <p style={{ marginTop: 0 }}>{t('Клиент подтвердил получение.')}</p>
              <button className="btn block" disabled={busy} onClick={() =>
                  run(async () => {
                    // The API refuses to complete while a stop is still open; close the ones already reached.
                    for (const s of order.route_stops ?? []) {
                      if (s.id && s.status === 'arrived') await Orders.completeStop(order.id, s.id);
                    }
                    await Orders.action(order.id, 'complete');
                  }, t('Заказ выполнен'))
                }>
                {t('Завершить заказ')}
              </button>
            </>
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              {t('Акт доставки отправлен. Ждём подтверждения клиента.')}
            </p>
          )}
        </div>
      )}

      {moving && (
        <div className="btn-row">
          <button
            className="btn ghost"
            disabled={busy}
            onClick={() => act('cancel', t('Заказ отменён'), t('Отменить заказ в пути? Это повлияет на рейтинг.'))}
          >
            {t('Отменить заказ')}
          </button>
        </div>
      )}
    </>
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
    <div className="card" style={{ marginTop: 10 }}>
      <b>{t('Сдать груз')}</b>
      <p className="muted small" style={{ margin: '4px 0 10px' }}>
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
