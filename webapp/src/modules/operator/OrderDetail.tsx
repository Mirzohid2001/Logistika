import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { OrderStatus } from '../../api/types';
import { BackHeader, Empty, ErrorBox, Spinner, toast, useAsync } from '../../components/ui';
import TrackMap from '../../components/TrackMap';
import { ORDER_STATUS, date, fullName, money, weight } from '../../format';
import { confirmDialog, haptic } from '../../telegram';
import { t } from '../../i18n';
import { useOrderLiveTracking } from '../../hooks/useOrderLiveTracking';
import { mergeOrderTrackingSnapshot } from '../../realtime/trackingUpdates';
import { Updater, type OpOrder } from './api';
import { FORBIDDEN_STATUS, SETTABLE_STATUS, StatusBadge, TERMINAL_STATUS, TRACKING_STATUS, orderRoute, usePoll } from './shared';

function Person({ label, user }: { label: string; user: OpOrder['driver'] }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>
        {user ? (
          <>
            {fullName(user)}
            {user.phone && (
              <>
                <br />
                <a href={`tel:${user.phone}`}>{user.phone}</a>
              </>
            )}
          </>
        ) : (
          '—'
        )}
      </dd>
    </>
  );
}

function StatusForm({ order, onDone }: { order: OpOrder; onDone: (o: OpOrder) => void }) {
  const current = order.status?.code;
  const options = SETTABLE_STATUS.filter((s) => s !== current && !FORBIDDEN_STATUS.has(s));
  const [code, setCode] = useState<OrderStatus | ''>('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  if (current && TERMINAL_STATUS.has(current)) {
    return <div className="notice">{t('Заказ в конечном статусе — оператор не может его изменить.')}</div>;
  }

  const submit = async () => {
    if (!code) return;
    const label = ORDER_STATUS[code]?.label ?? code;
    if (!(await confirmDialog(t('Перевести заказ №{id} в статус «{status}»?', { id: order.id, status: label })))) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await Updater.updateStatus(order.id, code, description.trim());
      haptic('success');
      toast(t('Статус обновлён'));
      setCode('');
      setDescription('');
      onDone(updated);
    } catch (e) {
      haptic('error');
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <div className="chips op-chips-wrap">
        {options.map((s) => (
          <button key={s} className={`chip op-chip ${code === s ? 'active' : ''}`} onClick={() => setCode(s)}>
            {ORDER_STATUS[s]?.label ?? s}
          </button>
        ))}
      </div>
      <p className="muted small" style={{ margin: '0 4px 12px' }}>
        {t('Статусы «Подтверждён», «В пути», «Выполнен» меняет только водитель (POD, оплата, маршрут).')}
      </p>
      <label className="field">
        <span>{t('Комментарий (необязательно)')}</span>
        <textarea
          className="input"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t('Причина изменения')}
        />
      </label>
      <ErrorBox error={error} />
      <button className="btn block" disabled={!code || busy} onClick={submit}>
        {busy ? t('Сохраняем…') : t('Обновить статус')}
      </button>
    </div>
  );
}

function parseCoord(value: string, limit: number): number | null {
  const n = Number(value.replace(',', '.').trim());
  return value.trim() && Number.isFinite(n) && Math.abs(n) <= limit ? n : null;
}

function LocationForm({ order, onDone }: { order: OpOrder; onDone: (o: OpOrder) => void }) {
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  if (!order.status?.code || !TRACKING_STATUS.has(order.status.code)) {
    return <div className="notice">{t('Местоположение можно обновить только у заказа в пути.')}</div>;
  }

  const submit = async () => {
    const la = parseCoord(lat, 90);
    const ln = parseCoord(lng, 180);
    if (la === null || ln === null) {
      setError(new Error(t('Введите корректные координаты: широта от -90 до 90, долгота от -180 до 180.')));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await Updater.updateLocation(order.id, la, ln, description.trim());
      haptic('success');
      toast(t('Местоположение обновлено'));
      setLat('');
      setLng('');
      setDescription('');
      onDone(updated);
    } catch (e) {
      haptic('error');
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <div className="two">
        <label className="field">
          <span>{t('Широта')}</span>
          <input className="input" inputMode="decimal" placeholder="41.3111" value={lat} onChange={(e) => setLat(e.target.value)} />
        </label>
        <label className="field">
          <span>{t('Долгота')}</span>
          <input className="input" inputMode="decimal" placeholder="69.2797" value={lng} onChange={(e) => setLng(e.target.value)} />
        </label>
      </div>
      <label className="field">
        <span>{t('Комментарий (необязательно)')}</span>
        <input
          className="input"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t('Например: подтверждено звонком водителю')}
        />
      </label>
      <ErrorBox error={error} />
      <button className="btn block secondary" disabled={busy || !lat || !lng} onClick={submit}>
        {busy ? t('Сохраняем…') : t('Обновить местоположение')}
      </button>
    </div>
  );
}

export default function OrderDetail() {
  const { id = '' } = useParams();
  const { data, error, loading, setData } = useAsync(() => Updater.tracking(id), [id]);
  const order = data?.order;
  const live = Boolean(order?.status?.code && TRACKING_STATUS.has(order.status.code));

  const refreshTracking = useCallback(async () => {
    const next = await Updater.tracking(id);
    setData((prev) => {
      if (!prev) return next;
      return {
        ...next,
        order: mergeOrderTrackingSnapshot(prev.order, next.order) as OpOrder,
      };
    });
  }, [id, setData]);

  const { liveFix, absorbOrder } = useOrderLiveTracking({
    orderId: id,
    enabled: live,
    pollIntervalMs: 5_000,
    onPoll: () => refreshTracking().catch(() => undefined),
    onLocation: (fix, ev) => {
      setData((prev) =>
        prev
          ? {
              ...prev,
              order: {
                ...prev.order,
                current_location_lat: fix.lat,
                current_location_lng: fix.lng,
                driver_last_seen_at: fix.at || prev.order.driver_last_seen_at,
                estimated_eta_minutes:
                  ev.estimated_eta_minutes != null ? ev.estimated_eta_minutes : prev.order.estimated_eta_minutes,
              },
            }
          : prev,
      );
    },
  });

  useEffect(() => {
    if (order) absorbOrder(order);
  }, [order, absorbOrder]);

  // Slow REST fallback while WS is healthy; hook already polls when disconnected.
  usePoll(() => {
    refreshTracking().catch(() => undefined);
  }, 30_000, live);

  const applyUpdate = (updated: OpOrder) => {
    setData((prev) => (prev ? { ...prev, order: { ...prev.order, ...updated } } : prev));
    refreshTracking().catch(() => undefined);
  };

  if (loading && !data) return <Spinner />;
  if (!order) {
    return (
      <div className="page">
        <BackHeader title={t('Заказ №{id}', { id })} />
        <ErrorBox error={error} />
        {!error && <Empty>{t('Заказ не найден')}</Empty>}
      </div>
    );
  }

  const r = orderRoute(order);
  const ad = order.advertisement;
  const ts = order.tracking_summary;
  const tracks = data?.tracks ?? [];
  const hasPos = order.current_location_lat != null && order.current_location_lng != null;

  return (
    <div className="page">
      <BackHeader title={t('Заказ №{id}', { id: order.id })} />

      <div className="card">
        <div className="row between">
          <div className="route grow">
            {r.from}
            <span className="arrow">→</span>
            {r.to}
          </div>
          <StatusBadge order={order} />
        </div>
        {ad?.title && <div className="muted small" style={{ marginTop: 4 }}>{ad.title}</div>}
        {ts?.alert_level && ts.alert_message && (
          <div className={`op-alert ${ts.alert_level === 'critical' ? 'critical' : ''}`}>{ts.alert_message}</div>
        )}
        {Boolean(order.active_sos) && <div className="op-alert critical">{t('Водитель отправил SOS')}</div>}
      </div>

      {(live || tracks.length > 0) && <TrackMap order={order} live={live} liveFix={liveFix} />}

      {ts && live && (
        <div className="op-grid" style={{ marginTop: 10 }}>
          <div className="card op-tile">
            <div className="op-tile-value">{ts.speed_kmh != null ? Math.round(ts.speed_kmh) : '—'}</div>
            <div className="op-tile-label">{t('Скорость, км/ч')}</div>
          </div>
          <div className="card op-tile">
            <div className="op-tile-value">{order.estimated_eta_minutes != null ? etaText(order.estimated_eta_minutes) : '—'}</div>
            <div className="op-tile-label">{t('Прибытие через')}</div>
          </div>
          <div className="card op-tile">
            <div className="op-tile-value">{ts.remaining_distance_km != null ? Math.round(ts.remaining_distance_km) : '—'}</div>
            <div className="op-tile-label">{t('Осталось, км')}</div>
          </div>
          <div className="card op-tile">
            <div className="op-tile-value">{ts.total_stop_minutes ?? 0}</div>
            <div className="op-tile-label">{t('Стоянки, мин')}</div>
          </div>
        </div>
      )}

      <div className="section-title">{t('Детали')}</div>
      <div className="card">
        <dl className="kv" style={{ margin: 0 }}>
          <Person label={t('Клиент')} user={order.client} />
          <Person label={t('Водитель')} user={order.driver} />
          <dt>{t('Сумма')}</dt>
          <dd>{money(order.total_amount, ad?.currency)}</dd>
          {ad?.weight != null && (
            <>
              <dt>{t('Вес')}</dt>
              <dd>{weight(ad.weight)}</dd>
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
          {order.completed_at && (
            <>
              <dt>{t('Завершён')}</dt>
              <dd>{date(order.completed_at, true)}</dd>
            </>
          )}
          <dt>{t('Координаты')}</dt>
          <dd>
            {hasPos ? (
              <a
                href={`https://yandex.ru/maps/?pt=${order.current_location_lng},${order.current_location_lat}&z=14&l=map`}
                target="_blank"
                rel="noreferrer"
              >
                {Number(order.current_location_lat).toFixed(5)}, {Number(order.current_location_lng).toFixed(5)}
              </a>
            ) : (
              t('нет данных')
            )}
          </dd>
          {order.driver_last_seen_at && (
            <>
              <dt>{t('Водитель на связи')}</dt>
              <dd>{date(order.driver_last_seen_at, true)}</dd>
            </>
          )}
        </dl>
      </div>

      <div className="section-title">{t('Обновить статус')}</div>
      <StatusForm key={`s-${order.status?.code}`} order={order} onDone={applyUpdate} />

      <div className="section-title">{t('Обновить местоположение')}</div>
      <LocationForm order={order} onDone={applyUpdate} />

      <div className="section-title row between">
        <span>{t('Последние точки')}</span>
        <Link className="btn ghost" to={`/logs?order=${order.id}`}>
          {t('Журнал заказа')}
        </Link>
      </div>
      {tracks.length ? (
        <div className="card">
          <ul className="timeline">
            {tracks.slice(0, 10).map((p) => (
              <li key={p.id}>
                <div className="row between">
                  <span>
                    {Number(p.lat).toFixed(4)}, {Number(p.lng).toFixed(4)}
                  </span>
                  <span className="muted small">{date(p.timestamp, true)}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <Empty>{t('Точек трека пока нет')}</Empty>
      )}
    </div>
  );
}

function etaText(min: number) {
  if (min < 60) return t('{n} мин', { n: min });
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? t('{h} ч {m} мин', { h, m }) : t('{h} ч', { h });
}
