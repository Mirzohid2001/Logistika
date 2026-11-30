import { useState } from 'react';
import { BackHeader, Empty, ErrorBox, Spinner, useAsync } from '../../components/ui';
import { t } from '../../i18n';
import { Updater } from './api';
import { OrderCard } from './shared';

interface Filters {
  order_id: string;
  date_from: string;
  date_to: string;
}
const EMPTY: Filters = { order_id: '', date_from: '', date_to: '' };

/** Last 100 orders of the platform, filterable by number and creation date. */
export default function History() {
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const { data, error, loading } = useAsync(
    () =>
      Updater.orderHistory({
        order_id: applied.order_id.trim() || undefined,
        date_from: applied.date_from || undefined,
        date_to: applied.date_to || undefined,
      }),
    [applied],
  );
  const dirty = JSON.stringify(draft) !== JSON.stringify(applied);
  const any = Boolean(applied.order_id || applied.date_from || applied.date_to);

  return (
    <div className="page">
      <BackHeader title={t('История заказов')} />
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          setApplied(draft);
        }}
      >
        <label className="field">
          <span>{t('Номер заказа')}</span>
          <input
            className="input"
            inputMode="numeric"
            value={draft.order_id}
            onChange={(e) => setDraft({ ...draft, order_id: e.target.value.replace(/\D/g, '') })}
          />
        </label>
        <div className="two">
          <label className="field">
            <span>{t('С даты')}</span>
            <input className="input" type="date" value={draft.date_from} onChange={(e) => setDraft({ ...draft, date_from: e.target.value })} />
          </label>
          <label className="field">
            <span>{t('По дату')}</span>
            <input className="input" type="date" value={draft.date_to} onChange={(e) => setDraft({ ...draft, date_to: e.target.value })} />
          </label>
        </div>
        <div className="btn-row" style={{ marginTop: 0 }}>
          <button className="btn" type="submit" disabled={!dirty}>
            {t('Найти')}
          </button>
          {any && (
            <button
              className="btn secondary"
              type="button"
              onClick={() => {
                setDraft(EMPTY);
                setApplied(EMPTY);
              }}
            >
              {t('Сбросить')}
            </button>
          )}
        </div>
      </form>
      <div style={{ marginTop: 12 }}>
        <ErrorBox error={error} />
        {loading ? <Spinner /> : data?.length ? data.map((o) => <OrderCard key={o.id} order={o} />) : <Empty>{t('Ничего не найдено')}</Empty>}
      </div>
    </div>
  );
}
