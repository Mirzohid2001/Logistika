import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BackHeader, Empty, ErrorBox, Spinner, toast, useAsync } from '../../components/ui';
import { useAuth } from '../../auth';
import { fullName, route } from '../../format';
import { haptic } from '../../telegram';
import { t } from '../../i18n';
import { DRIVER_LOCKED, Dispatcher } from './api';
import { Initial, matches, rating } from './common';

/**
 * Assign or change the driver of an order.
 * Change uses /reassign/ when this dispatcher owns an active assignment (the endpoint is keyed by the
 * assignment id); otherwise /assign/ sets the driver and records a new assignment.
 */
export default function AssignDriver() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const order = useAsync(() => Dispatcher.order(id), [id]);
  const drivers = useAsync(() => Dispatcher.drivers(), []);
  const [selected, setSelected] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const o = order.data;
  const own = o?.assignments.find(
    (a) => a.dispatcher?.id === user?.id && (a.status === 'assigned' || a.status === 'reassigned'),
  );
  const isChange = Boolean(o?.driver);
  const list = (drivers.data ?? []).filter((d) => matches(d, q));

  const submit = async () => {
    if (!o || !selected) return;
    setBusy(true);
    setError(null);
    try {
      if (own) await Dispatcher.reassign(own.id, selected, notes.trim());
      else await Dispatcher.assign(o.id, selected, notes.trim());
      haptic('success');
      toast(isChange ? t('Водитель переназначен') : t('Водитель назначен'));
      navigate(-1);
    } catch (e) {
      haptic('error');
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const title = isChange ? t('Сменить водителя') : t('Назначить водителя');
  if (order.loading && !o) return <Spinner />;
  if (!o)
    return (
      <div className="page">
        <BackHeader title={title} />
        <ErrorBox error={order.error} />
      </div>
    );

  const r = route(o.advertisement);
  return (
    <div className="page">
      <BackHeader title={title} />
      <div className="card">
        <div className="muted small">{t('Заказ №{id}', { id: o.id })}</div>
        <div className="route">
          {r.from}
          <span className="arrow">→</span>
          {r.to}
        </div>
        {o.driver && (
          <div className="small" style={{ marginTop: 6 }}>
            {t('Сейчас')}: <b>{fullName(o.driver)}</b>
          </div>
        )}
      </div>

      {DRIVER_LOCKED.has(o.status.code) && (
        <div className="notice" style={{ marginTop: 10 }}>
          {t('В этом статусе сервер не позволит сменить водителя.')}
        </div>
      )}

      <div className="section-title">{t('Проверенные водители')}</div>
      <input
        className="input"
        type="search"
        placeholder={t('Имя или телефон')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        style={{ marginBottom: 10 }}
      />
      <ErrorBox error={drivers.error} />
      {drivers.loading && !drivers.data ? (
        <Spinner />
      ) : list.length ? (
        list.map((d) => {
          const current = d.id === o.driver?.id;
          const expired = Boolean(d.has_expired_documents);
          return (
            <button
              key={d.id}
              type="button"
              className={`card link row dsp-pick ${selected === d.id ? 'selected' : ''}`}
              disabled={current}
              onClick={() => setSelected(d.id)}
            >
              <Initial user={d} />
              <div className="grow">
                <b className="ellipsis" style={{ display: 'block' }}>
                  {fullName(d)}
                </b>
                <div className="muted small">
                  {d.phone} · {rating(d)}
                </div>
                {expired && <div className="small warn-text">{t('Есть просроченные документы')}</div>}
              </div>
              {current ? (
                <span className="badge muted">{t('текущий')}</span>
              ) : (
                <span className="dsp-radio" aria-hidden />
              )}
            </button>
          );
        })
      ) : (
        <Empty>{t('Водители не найдены')}</Empty>
      )}

      <label className="field" style={{ marginTop: 14 }}>
        <span>{t('Комментарий (необязательно)')}</span>
        <textarea className="input" value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <ErrorBox error={error} />
      <button className="btn block" disabled={!selected || busy} onClick={submit}>
        {busy ? t('Сохраняем…') : title}
      </button>
    </div>
  );
}
