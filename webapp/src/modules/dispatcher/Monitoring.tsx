import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BackHeader, ErrorBox, Spinner, toast } from '../../components/ui';
import { Orders } from '../../api/endpoints';
import { ORDER_STATUS } from '../../format';
import { confirmDialog, haptic } from '../../telegram';
import { t, tMap } from '../../i18n';
import {
  Dispatcher,
  type DriverLocation,
  type ExceptionType,
  type MapOrder,
  type Monitoring as MonitoringData,
  type Severity,
  type SuggestedDriver,
} from './api';
import { Bars, Stat, StatusBadge } from './common';
import FleetMap, { type FleetMarker } from './FleetMap';
import {
  PRESENCE_TONE,
  ageShort,
  applyPatches,
  presenceLabel,
  presenceLevel,
  toPoints,
  useDispatcherSocket,
  useNow,
  useVisibleInterval,
  type LiveMessage,
  type LocationPatch,
} from './live';
import { DriverRow, EXCEPTION_LABEL, ExceptionsList, Playbook, Recommendations, SEVERITY_LABEL, type Actions } from './MonitoringPanels';
import { plannedRoute, routeStops } from './OrdersMap';

const POLL_MS = 15_000;
const FLUSH_MS = 1_000;
const THRESHOLDS = [60, 120, 180] as const;
const VIEW = tMap({ map: 'Карта', list: 'Список' });
const GEOFENCE: Record<string, string> = tMap({
  pickup_enter: 'Прибыл на погрузку',
  pickup_exit: 'Водитель выехал с погрузки',
  destination_enter: 'Прибыл на выгрузку',
  destination_exit: 'Выехал с выгрузки',
});

interface Filters {
  type: ExceptionType | '';
  severity: Severity | '';
  sort: 'severity' | 'newest';
  threshold: number;
}
const DEFAULT_FILTERS: Filters = { type: '', severity: '', sort: 'severity', threshold: 120 };

type SelectedRoute = { orderId: number; order: MapOrder | null; track: [number, number][] };

/** Control tower: live driver positions, exceptions with ack/snooze, suggested drivers, escalations. */
export default function Monitoring() {
  const now = useNow(5000);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [data, setData] = useState<MonitoringData | null>(null);
  const [drivers, setDrivers] = useState<DriverLocation[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [refreshes, setRefreshes] = useState(0);
  const [view, setView] = useState<'map' | 'list'>('map');
  const [follow, setFollow] = useState(true);
  const [selectedDriver, setSelectedDriver] = useState<number | null>(null);
  const [selRoute, setSelRoute] = useState<SelectedRoute | null>(null);
  const [deviation, setDeviation] = useState<{ orderId: number; distance: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());

  // ---- loading ----
  const inFlight = useRef(false);
  const again = useRef(false);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const load = useCallback(async () => {
    if (inFlight.current) {
      again.current = true; // e.g. filters changed mid-request: reload once it finishes
      return;
    }
    inFlight.current = true;
    const f = filtersRef.current;
    try {
      const [mon, locs] = await Promise.all([
        Dispatcher.monitoring({
          exception_type: f.type || undefined,
          severity: f.severity || undefined,
          sort: f.sort,
          delay_threshold_minutes: f.threshold,
        }),
        Dispatcher.driverLocations(),
      ]);
      setData(mon);
      setDrivers((prev) => {
        // Keep a fresher WebSocket fix if the REST snapshot is older.
        const byId = new Map(prev.map((d) => [d.driver.id, d]));
        return locs.map((d) => {
          const old = byId.get(d.driver.id);
          const a = Date.parse(old?.driver_last_seen_at || old?.location_updated_at || '');
          const b = Date.parse(d.driver_last_seen_at || d.location_updated_at || '');
          return old && Number.isFinite(a) && Number.isFinite(b) && b < a
            ? { ...d, location: old.location, driver_last_seen_at: old.driver_last_seen_at, driver_presence: old.driver_presence }
            : d;
        });
      });
      setError(null);
      setUpdatedAt(Date.now());
      setRefreshes((n) => n + 1);
    } catch (e) {
      setError(e);
    } finally {
      inFlight.current = false;
      if (again.current) {
        again.current = false;
        void load();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => void load(), [load, filters]);
  useVisibleInterval(() => void load(), POLL_MS);

  const soon = useRef<ReturnType<typeof setTimeout>>();
  const refreshSoon = useCallback(() => {
    clearTimeout(soon.current);
    soon.current = setTimeout(() => void load(), 1500);
  }, [load]);
  useEffect(() => () => clearTimeout(soon.current), []);

  // ---- WebSocket (same channel as mobile) ----
  const patches = useRef(new Map<number, LocationPatch>());
  const onMessage = useCallback(
    (msg: LiveMessage) => {
      const orderId = Number(msg.order_id);
      switch (msg.type) {
        case 'location_update': {
          const id = Number(msg.driver_id);
          const lat = Number(msg.lat);
          const lng = Number(msg.lng);
          if (!Number.isFinite(id) || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
          patches.current.set(id, {
            lat,
            lng,
            status_code: msg.status_code,
            updated_at: msg.driver_last_seen_at || msg.updated_at,
            driver_presence: msg.driver_presence,
            tracking_summary: msg.tracking_summary,
            estimated_eta_minutes: msg.estimated_eta_minutes != null ? Number(msg.estimated_eta_minutes) : undefined,
          });
          setUpdatedAt(Date.now());
          return;
        }
        case 'driver_sos':
          haptic('error');
          toast(t('SOS от водителя! Заказ №{id}', { id: orderId }));
          refreshSoon();
          return;
        case 'stop_alert':
          haptic('error');
          toast(t('Долгая остановка: заказ №{id}', { id: orderId }));
          refreshSoon();
          return;
        case 'route_deviation':
          haptic('error');
          setDeviation({ orderId, distance: Math.round(Number(msg.distance_meters) || 0) });
          refreshSoon();
          return;
        case 'geofence_event': {
          const label = GEOFENCE[String(msg.event)];
          toast(t('{event}: заказ №{id}', { event: label ?? t('Геозона'), id: orderId }));
          return;
        }
        case 'ops_refresh':
        case 'order_status_changed':
          refreshSoon();
          return;
      }
    },
    [refreshSoon],
  );
  const socket = useDispatcherSocket(onMessage);

  useEffect(() => {
    const id = setInterval(() => {
      if (!patches.current.size) return;
      const batch = new Map(patches.current);
      patches.current.clear();
      setDrivers((prev) => applyPatches(prev, batch));
    }, FLUSH_MS);
    return () => clearInterval(id);
  }, []);

  // ---- selection: planned route + driven track for the chosen driver's order ----
  const located = useMemo(() => drivers.filter((d) => d.location), [drivers]);
  const sel = located.find((d) => d.driver.id === selectedDriver) ?? null;
  const selOrderId = sel?.order?.id ?? null;
  useEffect(() => {
    if (!selOrderId) {
      setSelRoute(null);
      return;
    }
    let alive = true;
    setSelRoute({ orderId: selOrderId, order: null, track: [] });
    Promise.all([
      Dispatcher.order(selOrderId).catch(() => null),
      Orders.track(selOrderId).catch(() => []),
    ]).then(([order, track]) => {
      if (!alive) return;
      // API returns newest first.
      setSelRoute({ orderId: selOrderId, order: order as unknown as MapOrder | null, track: toPoints([...track].reverse()) });
    });
    return () => {
      alive = false;
    };
  }, [selOrderId]);

  const markers: FleetMarker[] = useMemo(
    () =>
      located.map((d) => {
        const level = presenceLevel(d, now);
        const code = d.order?.status.code;
        const tone =
          level !== 'online'
            ? PRESENCE_TONE[level]
            : code === 'stopped' || code === 'rejected'
              ? 'danger'
              : 'accent';
        const name = [d.driver.first_name, d.driver.last_name].filter(Boolean).join(' ') || d.driver.phone;
        return {
          id: String(d.driver.id),
          lat: d.location!.lat,
          lng: d.location!.lng,
          tone,
          label: d.order ? `${name} · ${t('Заказ №{id}', { id: d.order.id })}` : name,
          selected: d.driver.id === selectedDriver,
        };
      }),
    [located, now, selectedDriver],
  );
  const planned = useMemo(() => (selRoute?.order ? plannedRoute(selRoute.order) : []), [selRoute]);
  const stops = useMemo(() => (selRoute?.order ? routeStops(selRoute.order) : []), [selRoute]);
  const focus = sel
    ? [[sel.location!.lat, sel.location!.lng] as [number, number], ...planned, ...(selRoute?.track ?? [])]
    : undefined;
  const fitKey = !data
    ? undefined
    : sel
      ? `sel-${sel.driver.id}-${selRoute?.order ? 1 : 0}`
      : follow
        ? `all-${refreshes}`
        : 'all';

  // ---- actions (mirror mobile, including the "[Control Tower]" audit notes) ----
  const run = async (key: string, fn: () => Promise<unknown>, ok: string, note?: [number, string]) => {
    setBusy(key);
    try {
      await fn();
      if (note) await Dispatcher.addNote(note[0], `[Control Tower] ${note[1]}`).catch(() => undefined);
      haptic('success');
      toast(ok);
      setDone((s) => new Set(s).add(key));
      setTimeout(() => setDone((s) => {
        const n = new Set(s);
        n.delete(key);
        return n;
      }), 4000);
      await load();
    } catch (e) {
      haptic('error');
      toast(e instanceof Error && e.message ? e.message : t('Не удалось выполнить действие'));
    } finally {
      setBusy(null);
    }
  };
  const actions: Actions = {
    busy,
    done,
    ack: (orderId, type) =>
      run(`ack-${type}-${orderId}`, () => Dispatcher.ackException(orderId, type), t('Принято: заказ №{id}', { id: orderId })),
    snooze: (orderId, type) =>
      run(
        `snooze-${type}-${orderId}`,
        () => Dispatcher.snoozeException(orderId, type, 30),
        t('Отложено на 30 мин: заказ №{id}', { id: orderId }),
        [orderId, `${type} 30 daqiqaga kechiktirildi`],
      ),
    assignSuggested: async (orderId: number, driver: SuggestedDriver) => {
      if (!(await confirmDialog(t('Назначить {name} на заказ №{id}?', { name: driver.driver_name, id: orderId })))) return;
      await run(
        `suggested-${orderId}`,
        () => Dispatcher.assignSuggested(orderId),
        t('Водитель назначен на заказ №{id}', { id: orderId }),
        [orderId, 'zaxira tavsiya qilingan haydovchi tayinlandi'],
      );
    },
  };

  const setF = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  const filtered =
    filters.type !== DEFAULT_FILTERS.type ||
    filters.severity !== DEFAULT_FILTERS.severity ||
    filters.sort !== DEFAULT_FILTERS.sort ||
    filters.threshold !== DEFAULT_FILTERS.threshold;

  if (!data) {
    return (
      <div className="page">
        <BackHeader title={t('Мониторинг')} />
        {error ? (
          <>
            <ErrorBox error={error} />
            <button className="btn block" onClick={() => void load()}>
              {t('Повторить')}
            </button>
          </>
        ) : (
          <Spinner />
        )}
      </div>
    );
  }

  const ago = updatedAt ? Math.max(0, (now - updatedAt) / 1000) : null;
  const statusBars = Object.entries(data.orders_by_status ?? {})
    .filter(([, v]) => v.count > 0)
    .map(([code, v]) => ({
      key: code,
      label: ORDER_STATUS[code as keyof typeof ORDER_STATUS]?.label ?? v.name,
      value: v.count,
      tone: code === 'stopped' || code === 'rejected' ? 'danger' : code === 'pending' ? 'warning' : '',
    }));
  const docs = data.document_expiry_alerts;
  const sla = data.sla_breach_risk_panel;

  return (
    <div className="page">
      <BackHeader title={t('Мониторинг')} />

      <div className="row wrap dsp-live">
        <span className={`badge ${socket === 'live' ? 'success' : 'muted'}`}>
          <span className={`dsp-dot ${socket === 'live' ? 'on' : ''}`} />
          {socket === 'live' ? t('Онлайн') : socket === 'connecting' ? t('Подключаемся…') : t('Автообновление')}
        </span>
        <span className="muted small grow">
          {ago != null ? t('Обновлено {age} назад', { age: ageShort(ago) }) : ''}
        </span>
        <button className="btn ghost" onClick={() => void load()}>
          {t('Обновить')}
        </button>
      </div>
      <ErrorBox error={error} />

      {deviation && (
        <div className="notice row between">
          <Link to={`/orders/${deviation.orderId}`} className="grow">
            {t('Заказ №{id}: отклонение от маршрута на {n} м', { id: deviation.orderId, n: deviation.distance })}
          </Link>
          <button className="btn ghost" onClick={() => setDeviation(null)} aria-label={t('Скрыть')}>
            ✕
          </button>
        </div>
      )}

      <div className="dsp-grid">
        <Stat value={data.total_active_drivers} label={t('Водителей в рейсе')} />
        <Stat value={data.total_orders} label={t('Активных заказов')} to="/orders?status=active" />
        <Stat value={data.exceptions_count} label={t('Исключений')} tone={data.exceptions_count ? 'danger' : ''} />
        <Stat
          value={sla?.count ?? 0}
          label={t('Риск SLA: {h} выс. · {m} ср.', { h: sla?.summary.high ?? 0, m: sla?.summary.medium ?? 0 })}
          tone={sla?.summary.high ? 'danger' : sla?.summary.medium ? 'warning' : ''}
        />
      </div>
      {docs && docs.count > 0 && (
        <Link to="/drivers/documents" className="card link row" style={{ marginTop: 10 }}>
          <span className="grow">
            <b>{t('Документы водителей')}</b>
            <div className="muted small">
              {t('Просрочено: {a} · скоро истекают: {b}', { a: docs.expired_count, b: docs.expiring_soon_count })}
            </div>
          </span>
          <span className="counter">{docs.count}</span>
        </Link>
      )}

      <div className="chips" style={{ marginTop: 12 }}>
        {(['map', 'list'] as const).map((v) => (
          <button key={v} className={`chip ${view === v ? 'active' : ''}`} onClick={() => setView(v)}>
            {VIEW[v]}
          </button>
        ))}
        {view === 'map' && (
          <button
            className={`chip ${follow ? 'active' : ''}`}
            onClick={() => {
              setFollow((f) => !f);
              setSelectedDriver(null);
            }}
          >
            {t('Следить за всеми')}
          </button>
        )}
      </div>

      {view === 'map' ? (
        <>
          <div className="card map-card">
            {located.length ? (
              <FleetMap
                markers={markers}
                onSelect={(id) => {
                  setSelectedDriver(Number(id));
                  setFollow(false);
                }}
                route={planned}
                track={selRoute?.track}
                stops={stops}
                focus={focus}
                fitKey={fitKey}
                onUserMove={() => setFollow(false)}
                tall
              />
            ) : (
              <div className="muted small" style={{ padding: 12 }}>
                {t('Нет водителей с геолокацией')}
              </div>
            )}
            <div className="row wrap small dsp-legend">
              {(['online', 'warning', 'stale', 'offline'] as const).map((l) => (
                <span key={l} className="row">
                  <span className={`dsp-swatch ${PRESENCE_TONE[l]}`} />
                  {presenceLabel(l)}
                </span>
              ))}
            </div>
          </div>
          {sel && (
            <div className="card">
              <div className="row between">
                <b className="ellipsis">{[sel.driver.first_name, sel.driver.last_name].filter(Boolean).join(' ')}</b>
                <span className={`badge ${PRESENCE_TONE[presenceLevel(sel, now)]}`}>{presenceLabel(presenceLevel(sel, now))}</span>
              </div>
              <div className="muted small">{sel.driver.phone}{sel.vehicle?.number ? ` · ${sel.vehicle.number}` : ''}</div>
              {sel.order && (
                <div className="meta">
                  <span>{t('Заказ №{id}', { id: sel.order.id })}</span>
                  <StatusBadge code={sel.order.status.code} name={sel.order.status.name} />
                  {sel.tracking_summary?.progress_percent != null && (
                    <span>{t('Пройдено {n}%', { n: Math.round(sel.tracking_summary.progress_percent) })}</span>
                  )}
                  {sel.estimated_eta_minutes != null && <span>{t('ETA ~{n} мин', { n: sel.estimated_eta_minutes })}</span>}
                </div>
              )}
              {sel.tracking_summary?.alert_message && <div className="small warn-text">{sel.tracking_summary.alert_message}</div>}
              {selRoute && !selRoute.order && <div className="muted small">{t('Загружаем трек…')}</div>}
              <div className="btn-row">
                {sel.order && (
                  <Link to={`/orders/${sel.order.id}`} className="btn secondary">
                    {t('Открыть заказ')}
                  </Link>
                )}
                <a className="btn secondary" href={`tel:${sel.driver.phone}`}>
                  {t('Позвонить')}
                </a>
                <button className="btn ghost" onClick={() => setSelectedDriver(null)}>
                  ✕
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          {located.length ? (
            located.map((d) => <DriverRow key={d.driver.id} d={d} now={now} />)
          ) : (
            <div className="card muted small">{t('Нет водителей с геолокацией')}</div>
          )}
          {drivers.length > located.length && (
            <div className="muted small" style={{ margin: '4px 4px 0' }}>
              {t('Без геолокации: {n}', { n: drivers.length - located.length })}
            </div>
          )}
        </>
      )}

      <div className="section-title row between">
        <span>{t('Исключения')}</span>
        {filtered && (
          <button className="btn ghost" onClick={() => setFilters(DEFAULT_FILTERS)}>
            {t('Сбросить')}
          </button>
        )}
      </div>
      <div className="dsp-counts small muted">
        {(Object.keys(EXCEPTION_LABEL) as ExceptionType[]).map((k) => (
          <span key={k}>
            {EXCEPTION_LABEL[k]}: <b>{data.exceptions_by_type?.[k] ?? 0}</b>
          </span>
        ))}
      </div>
      <div className="chips">
        <button className={`chip ${!filters.type ? 'active' : ''}`} onClick={() => setF({ type: '' })}>
          {t('Все')}
        </button>
        {(Object.keys(EXCEPTION_LABEL) as ExceptionType[]).map((k) => (
          <button key={k} className={`chip ${filters.type === k ? 'active' : ''}`} onClick={() => setF({ type: k })}>
            {EXCEPTION_LABEL[k]}
          </button>
        ))}
      </div>
      <div className="chips">
        <button className={`chip ${!filters.severity ? 'active' : ''}`} onClick={() => setF({ severity: '' })}>
          {t('Любой риск')}
        </button>
        {(['high', 'medium', 'low'] as const).map((s) => (
          <button key={s} className={`chip ${filters.severity === s ? 'active' : ''}`} onClick={() => setF({ severity: s })}>
            {SEVERITY_LABEL[s]}
          </button>
        ))}
        <button
          className="chip"
          onClick={() => setF({ sort: filters.sort === 'severity' ? 'newest' : 'severity' })}
        >
          {filters.sort === 'severity' ? t('↓ по важности') : t('↓ новые')}
        </button>
      </div>
      <div className="chips">
        <span className="muted small dsp-chip-label">{t('Порог задержки')}</span>
        {THRESHOLDS.map((m) => (
          <button key={m} className={`chip ${filters.threshold === m ? 'active' : ''}`} onClick={() => setF({ threshold: m })}>
            {t('{n} мин', { n: m })}
          </button>
        ))}
      </div>
      <ExceptionsList items={data.exceptions ?? []} actions={actions} />

      <Playbook items={data.incident_playbook?.items ?? []} actions={actions} />
      <Recommendations items={data.priority_recommendations ?? []} actions={actions} />

      {statusBars.length > 0 && (
        <>
          <div className="section-title">{t('Заказы по статусам')}</div>
          <div className="card">
            <Bars items={statusBars} />
          </div>
        </>
      )}
    </div>
  );
}
