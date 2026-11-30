import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { extractMessage } from '../../api/client';
import type { OrderStatus } from '../../api/types';
import { BackHeader, Empty, ErrorBox, Spinner, toast, useAsync } from '../../components/ui';
import { ORDER_STATUS } from '../../format';
import { t } from '../../i18n';
import { confirmDialog, haptic } from '../../telegram';
import { Updater, type BulkAction, type BulkResult, type OpOrder } from './api';
import { SETTABLE_STATUS, StatusBadge, TERMINAL_STATUS, TRACKING_STATUS, orderRoute } from './shared';

/** Why the backend would refuse this order for the chosen action (null = eligible). */
function refusal(order: OpOrder, action: BulkAction): string | null {
  const code = order.status?.code;
  if (action === 'update_status') {
    return code && TERMINAL_STATUS.has(code) ? t('Конечный статус — менять нельзя') : null;
  }
  return code && TRACKING_STATUS.has(code) ? null : t('Не в пути — местоположение не обновить');
}

function parseCoord(value: string, limit: number): number | null {
  const n = Number(value.replace(',', '.').trim());
  return value.trim() && Number.isFinite(n) && Math.abs(n) <= limit ? n : null;
}

function matches(order: OpOrder, q: string) {
  if (!q) return true;
  const r = orderRoute(order);
  return [String(order.id), r.from, r.to, order.driver?.first_name, order.driver?.last_name]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .includes(q.toLowerCase());
}

interface Outcome extends BulkResult {
  /** Requested ids the backend skipped (not found). */
  skipped: number[];
  action: BulkAction;
}

/** Bulk status / location update for open orders (mobile UpdaterBulkOperationsScreen). */
export default function Bulk() {
  const { data, error, loading, reload } = useAsync(() => Updater.pendingUpdates(), []);
  const [action, setAction] = useState<BulkAction>('update_status');
  const [code, setCode] = useState<OrderStatus | ''>('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [description, setDescription] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<unknown>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const orders = data ?? [];
  const list = useMemo(() => orders.filter((o) => matches(o, q.trim())), [orders, q]);
  const eligible = useMemo(() => list.filter((o) => !refusal(o, action)), [list, action]);

  const switchAction = (next: BulkAction) => {
    setAction(next);
    setFormError(null);
    // Drop orders the new action cannot apply to.
    setSelected((prev) => new Set(orders.filter((o) => prev.has(o.id) && !refusal(o, next)).map((o) => o.id)));
  };

  const toggle = (id: number) => {
    haptic('light');
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const submit = async () => {
    const ids = [...selected];
    if (!ids.length) {
      setFormError(new Error(t('Выберите хотя бы один заказ')));
      return;
    }
    let body: Parameters<typeof Updater.bulkOperations>[0];
    let question: string;
    if (action === 'update_status') {
      if (!code) {
        setFormError(new Error(t('Выберите новый статус')));
        return;
      }
      body = { order_ids: ids, action, status_code: code, description: description.trim() };
      question = t('Перевести {n} заказ(ов) в статус «{status}»?', {
        n: ids.length,
        status: ORDER_STATUS[code]?.label ?? code,
      });
    } else {
      const la = parseCoord(lat, 90);
      const ln = parseCoord(lng, 180);
      // The backend treats 0 as "missing", so a zero coordinate is rejected here too.
      if (la === null || ln === null || la === 0 || ln === 0) {
        setFormError(new Error(t('Введите корректные координаты: широта от -90 до 90, долгота от -180 до 180.')));
        return;
      }
      // The serializer/model keep at most 6 decimal places.
      body = {
        order_ids: ids,
        action,
        lat: Number(la.toFixed(6)),
        lng: Number(ln.toFixed(6)),
        description: description.trim(),
      };
      question = t('Установить местоположение {lat}, {lng} для {n} заказ(ов)?', {
        n: ids.length,
        lat: body.lat!,
        lng: body.lng!,
      });
    }
    if (!(await confirmDialog(question))) return;

    setBusy(true);
    setFormError(null);
    try {
      const res = await Updater.bulkOperations(body);
      const success = res.success ?? [];
      const failed = res.failed ?? [];
      const done = new Set<number>([...success, ...failed.map((f) => f.order_id)]);
      const skipped = ids.filter((id) => !done.has(id));
      setOutcome({ success, failed, skipped, action });
      haptic(failed.length || skipped.length ? 'error' : 'success');
      toast(t('Готово: успешно {ok}, с ошибкой {bad}', { ok: success.length, bad: failed.length + skipped.length }));
      // Keep only the orders that did not go through, so they can be retried.
      setSelected(new Set(ids.filter((id) => !success.includes(id))));
      if (success.length) {
        setCode('');
        reload();
      }
    } catch (e) {
      haptic('error');
      setFormError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <BackHeader title={t('Массовые операции')} />

      <div className="card">
        <div className="chips">
          <button className={`chip ${action === 'update_status' ? 'active' : ''}`} onClick={() => switchAction('update_status')}>
            {t('Статус')}
          </button>
          <button
            className={`chip ${action === 'update_location' ? 'active' : ''}`}
            onClick={() => switchAction('update_location')}
          >
            {t('Местоположение')}
          </button>
        </div>

        {action === 'update_status' ? (
          <>
            <div className="chips op-chips-wrap">
              {SETTABLE_STATUS.map((s) => (
                <button key={s} className={`chip op-chip ${code === s ? 'active' : ''}`} onClick={() => setCode(s)}>
                  {ORDER_STATUS[s]?.label ?? s}
                </button>
              ))}
            </div>
            <p className="muted small" style={{ margin: '0 4px 12px' }}>
              {t('Статусы «Подтверждён», «В пути», «Выполнен» меняет только водитель (POD, оплата, маршрут).')}
            </p>
          </>
        ) : (
          <>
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
            <p className="muted small" style={{ margin: '0 4px 12px' }}>
              {t('Одни и те же координаты будут записаны всем выбранным заказам в пути.')}
            </p>
          </>
        )}

        <label className="field">
          <span>{t('Комментарий (необязательно)')}</span>
          <input
            className="input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('Причина изменения')}
          />
        </label>
        <p className="muted small" style={{ margin: '0 4px 12px' }}>
          {t('Оплату массово изменить нельзя: оплата заказа проходит вне платформы, между водителем и клиентом.')}
        </p>
        <ErrorBox error={formError} />
        <button className="btn block" disabled={busy || !selected.size} onClick={submit}>
          {busy ? t('Выполняем…') : t('Применить к выбранным ({n})', { n: selected.size })}
        </button>
      </div>

      {outcome && <OutcomeCard outcome={outcome} onClose={() => setOutcome(null)} />}

      <div className="section-title row between">
        <span>{t('Выбрано: {n}', { n: selected.size })}</span>
        <span className="row" style={{ gap: 0 }}>
          <button
            className="btn ghost"
            disabled={!eligible.length}
            onClick={() => setSelected(new Set([...selected, ...eligible.map((o) => o.id)]))}
          >
            {t('Выбрать подходящие')}
          </button>
          {selected.size > 0 && (
            <button className="btn ghost" onClick={() => setSelected(new Set())}>
              {t('Сбросить')}
            </button>
          )}
        </span>
      </div>
      <input
        className="input"
        style={{ marginBottom: 12 }}
        type="search"
        placeholder={t('Поиск: номер, город, водитель')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <ErrorBox error={error} />
      {loading && !data ? (
        <Spinner />
      ) : list.length ? (
        list.map((o) => {
          const why = refusal(o, action);
          const r = orderRoute(o);
          const on = selected.has(o.id);
          return (
            <label key={o.id} className={`card op-pick ${on ? 'selected' : ''} ${why ? 'disabled' : ''}`}>
              <input type="checkbox" checked={on} disabled={Boolean(why)} onChange={() => toggle(o.id)} />
              <span className="grow">
                <span className="row between">
                  <b>{t('Заказ №{id}', { id: o.id })}</b>
                  <StatusBadge order={o} />
                </span>
                <span className="route" style={{ display: 'block', marginTop: 4 }}>
                  {r.from}
                  <span className="arrow">→</span>
                  {r.to}
                </span>
                {why && <span className="muted small" style={{ display: 'block', marginTop: 4 }}>{why}</span>}
              </span>
            </label>
          );
        })
      ) : (
        <Empty>{q ? t('Ничего не найдено') : t('Нет незавершённых заказов')}</Empty>
      )}
    </div>
  );
}

function OutcomeCard({ outcome, onClose }: { outcome: Outcome; onClose: () => void }) {
  const { success, failed, skipped } = outcome;
  return (
    <div className="card">
      <div className="row between">
        <b>{t('Результат')}</b>
        <button className="btn ghost" onClick={onClose}>
          {t('Скрыть')}
        </button>
      </div>
      <div className="op-grid" style={{ marginTop: 8 }}>
        <div className="op-tile">
          <div className="op-tile-value success">{success.length}</div>
          <div className="op-tile-label">{t('Успешно')}</div>
        </div>
        <div className="op-tile">
          <div className={`op-tile-value ${failed.length + skipped.length ? 'danger' : ''}`}>{failed.length + skipped.length}</div>
          <div className="op-tile-label">{t('С ошибкой')}</div>
        </div>
      </div>
      {success.length > 0 && (
        <div className="op-result-row">
          <span className="badge success">{t('Обновлены')}</span>
          <span className="op-result-ids">
            {success.map((id) => (
              <Link key={id} to={`/orders/${id}`}>
                №{id}
              </Link>
            ))}
          </span>
        </div>
      )}
      {failed.map((f) => (
        <div key={f.order_id} className="op-result-row">
          <Link to={`/orders/${f.order_id}`}>
            <b>{t('Заказ №{id}', { id: f.order_id })}</b>
          </Link>
          <span className="op-danger small">{extractMessage(f.error) || t('Что-то пошло не так')}</span>
        </div>
      ))}
      {skipped.length > 0 && (
        <div className="op-result-row">
          <span className="badge muted">{t('Не найдены')}</span>
          <span className="muted small">{skipped.map((id) => `№${id}`).join(', ')}</span>
        </div>
      )}
    </div>
  );
}
