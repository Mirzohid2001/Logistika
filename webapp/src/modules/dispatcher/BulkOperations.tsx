import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BackHeader, Empty, ErrorBox, Spinner, toast, useAsync } from '../../components/ui';
import { fullName, route } from '../../format';
import { confirmDialog, haptic } from '../../telegram';
import { t, tMap } from '../../i18n';
import { CLOSED, DRIVER_LOCKED, Dispatcher, type BulkAction, type BulkResult } from './api';
import { StatusBadge } from './common';

const ACTIONS = tMap<BulkAction>({ assign: 'Назначить', reassign: 'Переназначить', cancel: 'Отменить' });
const SOURCES = tMap({ active: 'Активные', pending: 'Ждут водителя', problematic: 'Проблемные' });
type Source = keyof typeof SOURCES;

interface Outcome {
  orderId: number;
  ok: boolean;
  error?: string;
}

/** Apply one action (assign / reassign / cancel) to several orders via POST /dispatcher/bulk-operations/. */
export default function BulkOperations() {
  const [source, setSource] = useState<Source>('active');
  const orders = useAsync(() => Dispatcher.orders({ status: source }), [source]);
  const drivers = useAsync(() => Dispatcher.drivers(), []);
  const [action, setAction] = useState<BulkAction>('assign');
  const [driverId, setDriverId] = useState('');
  const [notes, setNotes] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [outcome, setOutcome] = useState<Outcome[] | null>(null);

  const list = orders.data ?? [];
  const needsDriver = action !== 'cancel';
  const driver = drivers.data?.find((d) => String(d.id) === driverId) ?? null;

  /** Orders the backend will refuse for this action anyway — flagged, still selectable. */
  const blocked = useMemo(() => {
    const set = new Set<number>();
    for (const o of list) {
      if (action === 'cancel' ? CLOSED.has(o.status.code) : DRIVER_LOCKED.has(o.status.code)) set.add(o.id);
    }
    return set;
  }, [list, action]);

  const toggle = (id: number) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const allSelected = list.length > 0 && list.every((o) => selected.has(o.id));

  const submit = async () => {
    const ids = [...selected];
    if (!ids.length) return;
    if (needsDriver && !driver) return;
    const question =
      action === 'cancel'
        ? t('Отменить заказы ({n})? Это действие нельзя отменить.', { n: ids.length })
        : t('{action} водителя {name} на заказы ({n})?', { action: ACTIONS[action], name: fullName(driver), n: ids.length });
    if (!(await confirmDialog(question))) return;

    setBusy(true);
    setError(null);
    try {
      const res: BulkResult = await Dispatcher.bulk({
        order_ids: ids,
        action,
        driver_id: needsDriver ? driver!.id : undefined,
        notes: notes.trim() || undefined,
      });
      const ok = new Set(res.success ?? []);
      const failed = new Map((res.failed ?? []).map((f) => [f.order_id, f.error]));
      // The backend silently skips ids it can't find: report those too.
      const result: Outcome[] = ids.map((id) =>
        ok.has(id)
          ? { orderId: id, ok: true }
          : { orderId: id, ok: false, error: failed.get(id) ?? t('Заказ не найден') },
      );
      setOutcome(result);
      const good = result.filter((r) => r.ok).length;
      haptic(good === ids.length ? 'success' : 'error');
      toast(t('Успешно: {ok}, ошибок: {bad}', { ok: good, bad: ids.length - good }));
      setSelected(new Set(result.filter((r) => !r.ok).map((r) => r.orderId)));
      void orders.reload();
    } catch (e) {
      haptic('error');
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <BackHeader title={t('Массовые операции')} />

      <div className="card">
        <div className="muted small" style={{ marginBottom: 8 }}>
          {t('Действие')}
        </div>
        <div className="chips" style={{ marginBottom: 4 }}>
          {(Object.keys(ACTIONS) as BulkAction[]).map((a) => (
            <button key={a} className={`chip ${action === a ? 'active' : ''}`} onClick={() => setAction(a)}>
              {ACTIONS[a]}
            </button>
          ))}
        </div>
        {action === 'reassign' && (
          <div className="muted small" style={{ marginBottom: 10 }}>
            {t('Переназначение работает только для заказов, которые назначали вы.')}
          </div>
        )}
        {needsDriver && (
          <label className="field">
            <span>{t('Водитель')}</span>
            <select className="input" value={driverId} onChange={(e) => setDriverId(e.target.value)}>
              <option value="">{drivers.loading ? t('Загрузка') : t('Выберите водителя')}</option>
              {(drivers.data ?? []).map((d) => (
                <option key={d.id} value={d.id}>
                  {fullName(d)} · {d.phone}
                  {d.has_expired_documents ? ` · ${t('документы просрочены')}` : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        <ErrorBox error={drivers.error} />
        <label className="field" style={{ marginBottom: 0 }}>
          <span>{t('Комментарий (необязательно)')}</span>
          <textarea className="input" value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
        </label>
      </div>

      {outcome && (
        <div className="card">
          <div className="row between">
            <b>{t('Результат')}</b>
            <button className="btn ghost" onClick={() => setOutcome(null)}>
              {t('Скрыть')}
            </button>
          </div>
          <ul className="dsp-results">
            {outcome.map((r) => (
              <li key={r.orderId} className={r.ok ? 'ok' : 'fail'}>
                <Link to={`/orders/${r.orderId}`}>{t('Заказ №{id}', { id: r.orderId })}</Link>
                <span className="small">{r.ok ? t('выполнено') : r.error}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="section-title">{t('Заказы')}</div>
      <div className="chips">
        {(Object.keys(SOURCES) as Source[]).map((s) => (
          <button
            key={s}
            className={`chip ${source === s ? 'active' : ''}`}
            onClick={() => {
              setSource(s);
              setSelected(new Set());
            }}
          >
            {SOURCES[s]}
          </button>
        ))}
      </div>
      <div className="row between" style={{ margin: '0 4px 8px' }}>
        <span className="muted small">{t('Выбрано: {n}', { n: selected.size })}</span>
        {list.length > 0 && (
          <button
            className="btn ghost"
            onClick={() => setSelected(allSelected ? new Set() : new Set(list.map((o) => o.id)))}
          >
            {allSelected ? t('Снять все') : t('Выбрать все')}
          </button>
        )}
      </div>

      <ErrorBox error={orders.error} />
      {orders.loading && !orders.data ? (
        <Spinner />
      ) : list.length ? (
        list.map((o) => {
          const on = selected.has(o.id);
          const r = route(o.advertisement);
          return (
            <button
              key={o.id}
              type="button"
              role="checkbox"
              aria-checked={on}
              className={`card link row dsp-pick ${on ? 'selected' : ''}`}
              onClick={() => toggle(o.id)}
            >
              <span className={`dsp-checkbox ${on ? 'on' : ''}`} aria-hidden />
              <div className="grow">
                <div className="row between">
                  <b>{t('Заказ №{id}', { id: o.id })}</b>
                  <StatusBadge code={o.status.code} name={o.status.name} />
                </div>
                <div className="small ellipsis">
                  {r.from} → {r.to}
                </div>
                <div className="muted small ellipsis">
                  {t('Водитель')}: {o.driver ? fullName(o.driver) : t('не назначен')}
                </div>
                {blocked.has(o.id) && (
                  <div className="small warn-text">{t('Сервер, скорее всего, откажет в этом статусе')}</div>
                )}
              </div>
            </button>
          );
        })
      ) : (
        <Empty>{t('Заказов не найдено')}</Empty>
      )}

      <div className="dsp-sticky">
        <ErrorBox error={error} />
        <button
          className={`btn block ${action === 'cancel' ? 'danger' : ''}`}
          disabled={busy || !selected.size || (needsDriver && !driver)}
          onClick={submit}
        >
          {busy
            ? t('Выполняем…')
            : needsDriver && !driver
              ? t('Выберите водителя')
              : t('{action}: {n} заказ(ов)', { action: ACTIONS[action], n: selected.size })}
        </button>
      </div>
    </div>
  );
}
