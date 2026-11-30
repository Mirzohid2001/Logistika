/** Presentational panels for the monitoring screen (exceptions, recommendations, playbook, drivers). */
import { Link } from 'react-router-dom';
import { ORDER_STATUS, date } from '../../format';
import { t, tMap } from '../../i18n';
import type {
  DriverLocation,
  ExceptionType,
  MonitoringException,
  PlaybookItem,
  PriorityRecommendation,
  Severity,
  SuggestedDriver,
} from './api';
import { StatusBadge } from './common';
import { PRESENCE_TONE, ageShort, presenceLabel, presenceLevel } from './live';

export const EXCEPTION_LABEL = tMap<ExceptionType>({
  stale_location: 'Нет геолокации',
  delayed_pending: 'Долго ждёт водителя',
  problematic_status: 'Проблемный статус',
  route_deviation: 'Отклонение от маршрута',
});

export const SEVERITY_LABEL = tMap<Severity>({ high: 'Высокий', medium: 'Средний', low: 'Низкий' });
export const SEVERITY_TONE: Record<string, string> = { high: 'danger', medium: 'warning', low: 'muted' };

/** Backend playbook hints are fixed English strings; show them translated. */
const PLAYBOOK_ACTIONS: Record<string, string> = tMap({
  'Call assigned driver / carrier': 'Позвонить водителю / перевозчику',
  'Trigger manual override if no response': 'Если нет ответа — вмешаться вручную',
  'Apply fallback driver suggestion': 'Назначить резервного водителя',
});

export interface Actions {
  busy: string | null;
  done: Set<string>;
  ack: (orderId: number, type: ExceptionType) => void;
  snooze: (orderId: number, type: ExceptionType) => void;
  assignSuggested: (orderId: number, driver: SuggestedDriver) => void;
}

function statusName(code: string, fallback: string) {
  return ORDER_STATUS[code as keyof typeof ORDER_STATUS]?.label ?? fallback;
}

function exceptionText(x: MonitoringException) {
  switch (x.type) {
    case 'stale_location':
      return x.last_track_at
        ? t('Последняя точка: {time}', { time: date(x.last_track_at, true) })
        : t('Водитель ещё не передавал геолокацию');
    case 'delayed_pending':
      return t('Без водителя {n} мин', { n: x.delay_minutes ?? 0 });
    case 'problematic_status':
      return t('Статус: {status}', { status: statusName(x.status_code, x.status_name) });
    default:
      return x.message;
  }
}

function ActionButton({ id, actions, label, doneLabel, onClick, disabled, tone = 'secondary' }: {
  id: string;
  actions: Actions;
  label: string;
  doneLabel?: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: string;
}) {
  const busy = actions.busy === id;
  const done = actions.done.has(id);
  return (
    <button className={`btn ${tone} dsp-sm`} disabled={disabled || busy || done || actions.busy !== null} onClick={onClick}>
      {busy ? '…' : done ? `✓ ${doneLabel ?? label}` : label}
    </button>
  );
}

function Suggested({ driver }: { driver: SuggestedDriver | null | undefined }) {
  if (!driver) return <div className="muted small">{t('Подходящий водитель не найден')}</div>;
  return (
    <div className="small">
      {t('Предлагается')}: <b>{driver.driver_name}</b> · {driver.vehicle_number}
      <span className="muted"> · {t('загрузка {n}', { n: driver.current_load })}</span>
    </div>
  );
}

export function ExceptionsList({ items, actions }: { items: MonitoringException[]; actions: Actions }) {
  if (!items.length) return <div className="card muted small">{t('Нет активных исключений')}</div>;
  return (
    <>
      {items.slice(0, 30).map((x) => {
        const key = `${x.type}-${x.order_id}`;
        return (
          <div key={key} className={`card dsp-exc ${SEVERITY_TONE[x.severity] ?? ''}`}>
            <div className="row between">
              <b>{EXCEPTION_LABEL[x.type] ?? x.type}</b>
              <span className={`badge ${SEVERITY_TONE[x.severity] ?? ''}`}>{SEVERITY_LABEL[x.severity] ?? x.severity}</span>
            </div>
            <div className="small" style={{ marginTop: 4 }}>
              <Link to={`/orders/${x.order_id}`}>{t('Заказ №{id}', { id: x.order_id })}</Link>
              <span className="muted"> · {statusName(x.status_code, x.status_name)}</span>
            </div>
            <div className="muted small" style={{ marginTop: 2 }}>
              {exceptionText(x)}
            </div>
            {x.type === 'delayed_pending' && x.fallback_driver !== undefined && <Suggested driver={x.fallback_driver} />}
            <div className="btn-row">
              <ActionButton
                id={`ack-${key}`}
                actions={actions}
                label={t('Принято')}
                onClick={() => actions.ack(x.order_id, x.type)}
              />
              <ActionButton
                id={`snooze-${key}`}
                actions={actions}
                label={t('Отложить 30 мин')}
                doneLabel={t('Отложено')}
                onClick={() => actions.snooze(x.order_id, x.type)}
              />
            </div>
          </div>
        );
      })}
      {items.length > 30 && <div className="muted small" style={{ textAlign: 'center' }}>{t('Показаны первые {n}', { n: 30 })}</div>}
    </>
  );
}

export function Recommendations({ items, actions }: { items: PriorityRecommendation[]; actions: Actions }) {
  if (!items.length) return null;
  return (
    <>
      <div className="section-title">{t('Приоритетные заказы')}</div>
      {items.slice(0, 8).map((r) => (
        <div key={r.order_id} className="card">
          <div className="row between">
            <Link to={`/orders/${r.order_id}`}>
              <b>{t('Заказ №{id}', { id: r.order_id })}</b>
            </Link>
            <span className={`badge ${SEVERITY_TONE[r.eta_risk] ?? ''}`}>
              {t('Риск: {level}', { level: SEVERITY_LABEL[r.eta_risk] ?? r.eta_risk })}
            </span>
          </div>
          <div className="muted small" style={{ marginTop: 2 }}>
            {statusName(r.status_code, r.status_name)} · {t('Балл {n}', { n: r.priority_score })}
            {r.stale_minutes != null && r.stale_minutes > 0 && ` · ${t('без геолокации {n} мин', { n: r.stale_minutes })}`}
          </div>
          <div style={{ marginTop: 4 }}>
            <Suggested driver={r.suggested_driver} />
          </div>
          {r.suggested_driver && (
            <div className="btn-row">
              <ActionButton
                id={`suggested-${r.order_id}`}
                actions={actions}
                label={t('Назначить предложенного')}
                doneLabel={t('Назначен')}
                onClick={() => actions.assignSuggested(r.order_id, r.suggested_driver!)}
              />
            </div>
          )}
        </div>
      ))}
    </>
  );
}

export function Playbook({ items, actions }: { items: PlaybookItem[]; actions: Actions }) {
  if (!items.length) return null;
  return (
    <>
      <div className="section-title">{t('Эскалации')}</div>
      {items.slice(0, 8).map((p) => (
        <div key={p.order_id} className={`card dsp-exc ${p.escalation_level === 'critical' ? 'danger' : 'warning'}`}>
          <div className="row between">
            <Link to={`/orders/${p.order_id}`}>
              <b>{t('Заказ №{id}', { id: p.order_id })}</b>
            </Link>
            <span className={`badge ${p.escalation_level === 'critical' ? 'danger' : 'warning'}`}>
              {p.escalation_level === 'critical' ? t('Критично') : t('Внимание')}
            </span>
          </div>
          <div className="muted small" style={{ marginTop: 2 }}>
            {t('Задержка {n} мин (порог {m} мин)', { n: p.delay_minutes, m: p.threshold_minutes })}
          </div>
          <div style={{ marginTop: 4 }}>
            <Suggested driver={p.fallback_driver} />
          </div>
          {p.recommended_actions?.length > 0 && (
            <ul className="dsp-steps">
              {p.recommended_actions.map((a) => (
                <li key={a}>{PLAYBOOK_ACTIONS[a] ?? a}</li>
              ))}
            </ul>
          )}
          <div className="btn-row wrap">
            {p.fallback_driver?.driver_phone && (
              <a className="btn secondary dsp-sm" href={`tel:${p.fallback_driver.driver_phone}`}>
                {t('Позвонить')}
              </a>
            )}
            <ActionButton
              id={`snooze-delayed_pending-${p.order_id}`}
              actions={actions}
              label={t('Отложить 30 мин')}
              doneLabel={t('Отложено')}
              onClick={() => actions.snooze(p.order_id, 'delayed_pending')}
            />
            {p.fallback_driver && (
              <ActionButton
                id={`suggested-${p.order_id}`}
                actions={actions}
                label={t('Назначить резервного')}
                doneLabel={t('Назначен')}
                tone=""
                onClick={() => actions.assignSuggested(p.order_id, p.fallback_driver!)}
              />
            )}
          </div>
        </div>
      ))}
    </>
  );
}

export function DriverRow({ d, now }: { d: DriverLocation; now: number }) {
  const level = presenceLevel(d, now);
  const seen = d.driver_last_seen_at || d.location_updated_at;
  const age = d.driver_presence?.age_seconds ?? (seen ? (now - Date.parse(seen)) / 1000 : null);
  const ts = d.tracking_summary;
  return (
    <Link to={`/drivers/${d.driver.id}`} className="card link">
      <div className="row between">
        <b className="ellipsis">{[d.driver.first_name, d.driver.last_name].filter(Boolean).join(' ') || d.driver.phone}</b>
        <span className={`badge ${PRESENCE_TONE[level]}`}>
          {presenceLabel(level)}
          {age != null && ` · ${ageShort(age)}`}
        </span>
      </div>
      <div className="meta">
        {d.order ? (
          <>
            <span>{t('Заказ №{id}', { id: d.order.id })}</span>
            <StatusBadge code={d.order.status.code} name={d.order.status.name} />
          </>
        ) : (
          <span>{t('Без активного заказа')}</span>
        )}
        {ts?.speed_kmh != null && <span>{t('{n} км/ч', { n: Math.round(ts.speed_kmh) })}</span>}
        {ts?.remaining_distance_km != null && <span>{t('осталось {n} км', { n: Math.round(ts.remaining_distance_km) })}</span>}
        {d.estimated_eta_minutes != null && <span>{t('ETA ~{n} мин', { n: d.estimated_eta_minutes })}</span>}
      </div>
    </Link>
  );
}
