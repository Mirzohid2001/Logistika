import { useState } from 'react';
import { BackHeader, ErrorBox, Spinner, useAsync } from '../../components/ui';
import { formatDate, t } from '../../i18n';
import { Updater, type UpdateType } from './api';
import { Bars, Columns, Tile, UPDATE_TYPE } from './shared';

const PERIODS = [7, 30, 90] as const;
const TYPE_KEYS: UpdateType[] = ['status', 'location', 'payment', 'other'];

function isoDaysAgo(days: number) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

export default function Stats() {
  const stats = useAsync(() => Updater.statistics(), []);
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>(30);
  const analytics = useAsync(() => Updater.analytics({ date_from: isoDaysAgo(period) }), [period]);
  const s = stats.data;
  const a = analytics.data;

  return (
    <div className="page">
      <BackHeader title={t('Статистика')} />
      <ErrorBox error={stats.error} />
      {stats.loading && !s ? (
        <Spinner />
      ) : s ? (
        <>
          <div className="op-grid">
            <Tile value={s.today_updates} label={t('Сегодня')} tone="success" />
            <Tile value={s.week_updates} label={t('За 7 дней')} />
            <Tile value={s.month_updates} label={t('За 30 дней')} />
            <Tile value={s.total_updates} label={t('Всего')} />
          </div>

          <div className="section-title">{t('По типам')}</div>
          <div className="card">
            <Bars
              items={[
                { label: UPDATE_TYPE.status, value: s.status_updates },
                { label: UPDATE_TYPE.location, value: s.location_updates },
                { label: UPDATE_TYPE.payment, value: s.payment_updates },
              ]}
            />
          </div>

          <div className="section-title">{t('Последние 7 дней')}</div>
          <div className="card">
            <Columns
              items={s.daily_updates.map((d) => ({
                label: String(new Date(`${d.date}T00:00:00`).getDate()),
                title: formatDate(new Date(`${d.date}T00:00:00`)),
                value: d.count,
              }))}
            />
          </div>

          <div className="section-title">{t('По месяцам')}</div>
          <div className="card">
            <Bars
              items={s.monthly_updates.map((m) => ({
                label: m.month.split('-').reverse().join('.'),
                value: m.count,
              }))}
            />
          </div>
        </>
      ) : null}

      <div className="section-title">{t('Аналитика')}</div>
      <div className="chips">
        {PERIODS.map((p) => (
          <button key={p} className={`chip ${period === p ? 'active' : ''}`} onClick={() => setPeriod(p)}>
            {t('{n} дней', { n: p })}
          </button>
        ))}
      </div>
      <ErrorBox error={analytics.error} />
      {analytics.loading && !a ? (
        <Spinner />
      ) : a ? (
        <>
          <div className="card">
            <dl className="kv" style={{ margin: 0 }}>
              <dt>{t('Заказов обновлено')}</dt>
              <dd>
                <b>{a.orders_updated}</b>
              </dd>
              {TYPE_KEYS.map((k) => (
                <FragmentRow key={k} label={UPDATE_TYPE[k]} value={a.updates_by_type[k] ?? 0} />
              ))}
            </dl>
          </div>
          <div className="section-title">{t('Активность по часам')}</div>
          <div className="card">
            <Columns
              items={a.hourly_distribution.map((h) => ({
                label: h.hour % 3 === 0 ? String(h.hour) : '',
                title: `${String(h.hour).padStart(2, '0')}:00`,
                value: h.count,
              }))}
            />
          </div>
        </>
      ) : null}
    </div>
  );
}

function FragmentRow({ label, value }: { label: string; value: number }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </>
  );
}
