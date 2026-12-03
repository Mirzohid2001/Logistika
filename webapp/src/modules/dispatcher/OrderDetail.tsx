import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BackHeader, ErrorBox, Spinner, toast, useAsync } from '../../components/ui';
import SOSAlertPanel from '../../components/SOSAlertPanel';
import TrackMap from '../../components/TrackMap';
import { BODY_TYPES, CARGO_CATEGORIES, date, fullName, money, route, weight } from '../../format';
import { confirmDialog, haptic } from '../../telegram';
import { t, tMap } from '../../i18n';
import type { OrderSOSAlert } from '../../api/types';
import { useOrderLiveTracking } from '../../hooks/useOrderLiveTracking';
import { mergeOrderTrackingSnapshot } from '../../realtime/trackingUpdates';
import { CLOSED, DRIVER_LOCKED, Dispatcher, type DOrder, type StaffUser } from './api';
import { StatusBadge, rating } from './common';

const ASSIGNMENT_STATUS = tMap({
  assigned: 'Назначен',
  reassigned: 'Переназначен',
  cancelled: 'Отменено',
  completed: 'Выполнено',
});
const STOP_STATUS = tMap({ pending: 'Ожидает', arrived: 'На месте', completed: 'Пройдена', skipped: 'Пропущена' });
const MAP_STATUSES = new Set(['approved_by_client', 'in_progress', 'in_transit', 'completed']);
const LIVE_STATUSES = new Set(['approved_by_client', 'in_progress', 'in_transit']);

function Party({ title, user, to }: { title: string; user: StaffUser | null; to: string }) {
  if (!user) {
    return (
      <div className="card">
        <div className="muted small">{title}</div>
        <b className="warn-text">{t('не назначен')}</b>
      </div>
    );
  }
  return (
    <div className="card">
      <div className="muted small">{title}</div>
      <div className="row between" style={{ marginTop: 2 }}>
        <Link to={to} className="grow" style={{ color: 'inherit' }}>
          <b>{fullName(user)}</b>
          <div className="muted small">
            {rating(user)}
            {user.is_verified ? ` · ${t('проверен')}` : ''}
          </div>
        </Link>
        {user.phone && (
          <a className="btn secondary" href={`tel:${user.phone}`} style={{ minHeight: 38, padding: '8px 12px' }}>
            {t('Позвонить')}
          </a>
        )}
      </div>
    </div>
  );
}

export default function OrderDetail() {
  const { id = '' } = useParams();
  const { data: order, error, loading, reload, setData } = useAsync(() => Dispatcher.order(id), [id]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);

  const refresh = useCallback(async () => {
    const next = await Dispatcher.order(id);
    setData((prev) => {
      if (!prev) return next;
      const merged = mergeOrderTrackingSnapshot(prev, next);
      return {
        ...next,
        current_location_lat: merged.current_location_lat,
        current_location_lng: merged.current_location_lng,
        driver_last_seen_at: merged.driver_last_seen_at,
        driver_app_state: merged.driver_app_state,
        driver_presence: merged.driver_presence,
        estimated_eta_minutes: merged.estimated_eta_minutes,
      };
    });
  }, [id, setData]);

  const liveEnabled = Boolean(order && LIVE_STATUSES.has(order.status.code));
  const { liveFix, absorbOrder } = useOrderLiveTracking({
    orderId: id,
    enabled: liveEnabled,
    pollIntervalMs: 5_000,
    onPoll: () => refresh().catch(() => undefined),
    onLocation: (fix, ev) => {
      setData((prev) =>
        prev
          ? {
              ...prev,
              current_location_lat: fix.lat,
              current_location_lng: fix.lng,
              driver_last_seen_at: fix.at || prev.driver_last_seen_at,
              estimated_eta_minutes:
                ev.estimated_eta_minutes != null ? ev.estimated_eta_minutes : prev.estimated_eta_minutes,
            }
          : prev,
      );
    },
  });

  useEffect(() => {
    if (order) absorbOrder(order);
  }, [order, absorbOrder]);

  if (loading && !order) return <Spinner />;
  if (!order)
    return (
      <div className="page">
        <BackHeader title={t('Заказ')} />
        <ErrorBox error={error} />
      </div>
    );

  const code = order.status.code;
  const ad = order.advertisement;
  const r = route(ad);
  const locked = DRIVER_LOCKED.has(code);
  const closed = CLOSED.has(code);

  const addNote = async () => {
    if (!note.trim()) return;
    setBusy(true);
    setActionError(null);
    try {
      await Dispatcher.addNote(order.id, note.trim());
      setNote('');
      haptic('success');
      toast(t('Заметка добавлена'));
      await reload();
    } catch (e) {
      haptic('error');
      setActionError(e);
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!(await confirmDialog(t('Отменить заказ №{id}? Это действие нельзя отменить.', { id: order.id })))) return;
    setBusy(true);
    setActionError(null);
    try {
      await Dispatcher.cancel(order.id);
      haptic('success');
      toast(t('Заказ отменён'));
      await reload();
    } catch (e) {
      haptic('error');
      setActionError(e);
    } finally {
      setBusy(false);
    }
  };

  const stops = [...(order.route_stops ?? [])].sort((a, b) => a.sequence - b.sequence);

  return (
    <div className="page">
      <BackHeader title={t('Заказ №{id}', { id: order.id })} />

      {order.active_sos && (order.active_sos as OrderSOSAlert).status !== 'resolved' && (
        <SOSAlertPanel
          alert={order.active_sos as OrderSOSAlert}
          driverPhone={order.driver?.phone}
          readOnly={false}
          onUpdated={() => void reload()}
        />
      )}

      <div className="card">
        <div className="row between">
          <StatusBadge code={code} name={order.status.name} />
          <span className="muted small">{date(order.created_at, true)}</span>
        </div>
        <div className="route" style={{ marginTop: 10 }}>
          {r.from}
          <span className="arrow">→</span>
          {r.to}
        </div>
        <div style={{ marginTop: 4 }}>{ad.title}</div>
        <div className="meta">
          <span>{weight(ad.weight)}</span>
          {ad.volume_m3 && <span>{t('{v} м³', { v: Number(ad.volume_m3) })}</span>}
          <span>{CARGO_CATEGORIES[ad.cargo_category] ?? ad.cargo_category}</span>
          {ad.required_body_type && <span>{BODY_TYPES[ad.required_body_type] ?? ad.required_body_type}</span>}
        </div>
        <div className="row between" style={{ marginTop: 10 }}>
          <span className="muted small">{t('Сумма')}</span>
          <span className="price">{money(order.total_amount ?? ad.proposed_cost, ad.currency)}</span>
        </div>
      </div>

      <div className="section-title">{t('Действия диспетчера')}</div>
      <ErrorBox error={actionError} />
      <div className="card">
        {locked ? (
          <div className="muted small">
            {closed || code === 'rejected' || code === 'stopped'
              ? t('Заказ закрыт — смена водителя недоступна.')
              : t('Рейс уже начался — сменить водителя нельзя.')}
          </div>
        ) : (
          <Link to={`/orders/${order.id}/assign`} className="btn block">
            {order.driver ? t('Сменить водителя') : t('Назначить водителя')}
          </Link>
        )}
        {!closed && (
          <button className="btn danger block" style={{ marginTop: 8 }} disabled={busy} onClick={cancel}>
            {t('Отменить заказ')}
          </button>
        )}
      </div>

      <div className="section-title">{t('Участники')}</div>
      <Party title={t('Клиент')} user={order.client} to={`/clients/${order.client?.id}`} />
      <Party title={t('Водитель')} user={order.driver} to={`/drivers/${order.driver?.id}`} />

      {MAP_STATUSES.has(code) && order.driver && (
        <>
          <div className="section-title">{t('Трек')}</div>
          <TrackMap order={order as never} live={LIVE_STATUSES.has(code)} liveFix={liveFix} />
        </>
      )}

      <div className="section-title">{t('Маршрут')}</div>
      <div className="card">
        {stops.length ? (
          <ul className="timeline">
            {stops.map((s) => (
              <li key={s.id ?? s.sequence}>
                <b>{s.stop_type === 'pickup' ? t('Погрузка') : t('Выгрузка')}</b>
                {s.status && <span className="muted small"> · {STOP_STATUS[s.status] ?? s.status}</span>}
                <div className="muted small">{s.address}</div>
              </li>
            ))}
          </ul>
        ) : (
          <dl className="kv">
            <dt>{t('Откуда')}</dt>
            <dd>{[r.from, ad.departure_address].filter(Boolean).join(', ')}</dd>
            <dt>{t('Куда')}</dt>
            <dd>{[r.to, ad.destination_address].filter(Boolean).join(', ')}</dd>
          </dl>
        )}
        <dl className="kv" style={{ marginTop: stops.length ? 4 : 10 }}>
          {ad.pickup_window_start && (
            <>
              <dt>{t('Погрузка')}</dt>
              <dd>{date(ad.pickup_window_start, true)}</dd>
            </>
          )}
          {ad.delivery_deadline && (
            <>
              <dt>{t('Доставить до')}</dt>
              <dd>{date(ad.delivery_deadline, true)}</dd>
            </>
          )}
          {order.estimated_eta_minutes != null && LIVE_STATUSES.has(code) && (
            <>
              <dt>{t('ETA')}</dt>
              <dd>{t('{n} мин', { n: order.estimated_eta_minutes })}</dd>
            </>
          )}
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
        </dl>
      </div>

      {(ad.contact_phone || ad.receiver_phone) && (
        <>
          <div className="section-title">{t('Контакты')}</div>
          <div className="card">
            <dl className="kv">
              {ad.contact_phone && (
                <>
                  <dt>{t('Отправитель')}</dt>
                  <dd>
                    {ad.contact_name} <a href={`tel:${ad.contact_phone}`}>{ad.contact_phone}</a>
                  </dd>
                </>
              )}
              {ad.receiver_phone && (
                <>
                  <dt>{t('Получатель')}</dt>
                  <dd>
                    {ad.receiver_name} <a href={`tel:${ad.receiver_phone}`}>{ad.receiver_phone}</a>
                  </dd>
                </>
              )}
            </dl>
          </div>
        </>
      )}

      <div className="section-title">{t('История назначений')}</div>
      <div className="card">
        {order.assignments.length ? (
          <ul className="timeline">
            {order.assignments.map((a) => (
              <li key={a.id}>
                <b>{a.assigned_driver ? fullName(a.assigned_driver) : '—'}</b>{' '}
                <span className="badge muted">{ASSIGNMENT_STATUS[a.status] ?? a.status}</span>
                <div className="muted small">
                  {t('Диспетчер')}: {fullName(a.dispatcher)} · {date(a.reassigned_at || a.assigned_at, true)}
                </div>
                {a.notes && <div className="small">{a.notes}</div>}
              </li>
            ))}
          </ul>
        ) : (
          <div className="muted small">{t('Диспетчеры ещё не назначали водителя')}</div>
        )}
      </div>

      <div className="section-title">{t('Заметки')}</div>
      <div className="card">
        {order.notes.length > 0 && (
          <ul className="timeline">
            {order.notes.map((n) => (
              <li key={n.id}>
                <div>{n.note}</div>
                <div className="muted small">
                  {fullName(n.dispatcher)} · {date(n.created_at, true)}
                </div>
              </li>
            ))}
          </ul>
        )}
        <textarea
          className="input"
          placeholder={t('Заметка для диспетчеров')}
          value={note}
          maxLength={2000}
          onChange={(e) => setNote(e.target.value)}
        />
        <button className="btn secondary block" style={{ marginTop: 8 }} disabled={busy || !note.trim()} onClick={addNote}>
          {t('Добавить заметку')}
        </button>
      </div>

      {(code === 'completed' || code === 'cancelled' || code === 'stopped') && (
        <ReturnQuality orderId={order.id} existing={order.return_quality} onSaved={reload} />
      )}
    </div>
  );
}

function ReturnQuality({
  orderId,
  existing,
  onSaved,
}: {
  orderId: number;
  existing?: DOrder['return_quality'];
  onSaved: () => Promise<void> | void;
}) {
  const [status, setStatus] = useState<'ok' | 'opened' | 'damaged'>(
    (existing?.quality_status as 'ok' | 'opened' | 'damaged') || 'ok',
  );
  const [note, setNote] = useState(existing?.note || '');
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const form = new FormData();
      form.append('quality_status', status);
      if (note.trim()) form.append('note', note.trim());
      if (photo) form.append('photo', photo);
      await Dispatcher.returnQuality(orderId, form);
      haptic('success');
      toast(t('Качество возврата сохранено'));
      await onSaved();
    } catch (e) {
      haptic('error');
      toast(e instanceof Error ? e.message : t('Не удалось сохранить'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="section-title">{t('Качество возврата')}</div>
      <div className="card">
        {existing && (
          <p className="muted small" style={{ marginTop: 0 }}>
            {t('Сейчас')}: {existing.quality_status.toUpperCase()}
            {existing.note ? ` · ${existing.note}` : ''}
          </p>
        )}
        <div className="chips segmented">
          {(
            [
              ['ok', t('Норма')],
              ['opened', t('Вскрыт')],
              ['damaged', t('Повреждён')],
            ] as const
          ).map(([k, label]) => (
            <button key={k} className={`chip ${status === k ? 'active' : ''}`} onClick={() => setStatus(k)}>
              {label}
            </button>
          ))}
        </div>
        <label className="field">
          <span>{t('Комментарий')}</span>
          <textarea className="input" value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <label className="field">
          <span>{t('Фото')}</span>
          <input className="input" type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
        </label>
        <button className="btn block" disabled={busy} onClick={save}>
          {busy ? t('Сохранение…') : existing ? t('Обновить') : t('Сохранить')}
        </button>
      </div>
    </>
  );
}
