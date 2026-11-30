import { useState } from 'react';
import { Orders } from '../../api/endpoints';
import { BackHeader, Empty, ErrorBox, Spinner, useAsync } from '../../components/ui';
import { money } from '../../format';
import { t } from '../../i18n';
import { BarChart, Stat, dayOfMonth, isoDate } from '../driverExtras/shared';

const PERIODS: { days: number; label: string }[] = [
  { days: 7, label: t('7 дней') },
  { days: 30, label: t('30 дней') },
  { days: 90, label: t('3 месяца') },
  { days: 365, label: t('Год') },
];

export default function Statistics() {
  const [days, setDays] = useState(30);
  const { data, error, loading, reload } = useAsync(
    () => Orders.clientStatistics(isoDate(days - 1), isoDate(0)),
    [days],
  );

  const daily = (data?.daily_spending ?? []).map((d) => ({
    date: d.date,
    value: Number(d.spending ?? d.amount ?? 0),
  }));

  return (
    <div className="page">
      <BackHeader title={t('Статистика')} />
      <div className="chips">
        {PERIODS.map((p) => (
          <button key={p.days} className={`chip ${days === p.days ? 'active' : ''}`} onClick={() => setDays(p.days)}>
            {p.label}
          </button>
        ))}
      </div>
      {loading && !data ? (
        <Spinner />
      ) : error ? (
        <>
          <ErrorBox error={error} />
          <button className="btn secondary block" onClick={reload}>
            {t('Повторить')}
          </button>
        </>
      ) : data ? (
        <>
          <div className="card">
            <div className="dx-stats">
              <Stat label={t('Потрачено')} value={money(data.total_spent)} tone="accent" />
              <Stat label={t('Заказов')} value={data.total_orders} />
              <Stat label={t('Завершено')} value={data.completed_orders} tone="success" />
              <Stat label={t('В пути')} value={data.active_orders} />
              <Stat label={t('Средний заказ')} value={money(data.avg_order_cost)} />
              <Stat label={t('За месяц')} value={money(data.spent_month)} />
            </div>
          </div>
          <div className="section-title">{t('Расходы по дням')}</div>
          {daily.length ? (
            <div className="card">
              <BarChart
                dense={daily.length > 14}
                title={t('Расходы по дням')}
                bars={daily.map((d, i) => ({
                  key: d.date,
                  label: daily.length <= 10 || i % 5 === 0 ? dayOfMonth(d.date) : '',
                  value: d.value,
                }))}
              />
            </div>
          ) : (
            <Empty>{t('Нет данных за период')}</Empty>
          )}
        </>
      ) : (
        <Empty>{t('Нет данных за период')}</Empty>
      )}
    </div>
  );
}
