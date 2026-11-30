import { useState } from 'react';
import { api } from '../../api/client';
import { BackHeader, Empty, ErrorBox, Spinner, useAsync } from '../../components/ui';
import { money } from '../../format';
import { t } from '../../i18n';
import { BarChart, Stat, dayOfMonth, hourLabel, isoDate } from '../driverExtras/shared';

interface ClientAnalytics {
  expenses_analysis?: {
    total_expenses: number;
    total_payments: number;
    average_per_order: number;
    daily_expenses: { date: string; spending?: number; amount?: number }[];
  };
  best_times?: {
    hourly_distribution: { hour: number; count: number }[];
    best_hour: number | null;
  };
  best_routes?: { from: string; to: string; count: number; total_earnings?: number; total_cost?: number }[];
}

const PERIODS: { days: number; label: string }[] = [
  { days: 7, label: t('7 дней') },
  { days: 30, label: t('30 дней') },
  { days: 90, label: t('3 месяца') },
  { days: 365, label: t('Год') },
];

export default function Analytics() {
  const [days, setDays] = useState(30);
  const { data, error, loading, reload } = useAsync(
    () =>
      api<ClientAnalytics>('/users/analytics/', {
        query: { type: 'client', date_from: isoDate(days - 1), date_to: isoDate(0) },
      }),
    [days],
  );

  const expenses = data?.expenses_analysis;
  const times = data?.best_times;
  const routes = data?.best_routes ?? [];
  const daily = expenses?.daily_expenses ?? [];

  return (
    <div className="page">
      <BackHeader title={t('Аналитика')} />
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
      ) : (
        <>
          <div className="section-title">{t('Расходы')}</div>
          {expenses ? (
            <div className="card">
              <div className="dx-stats">
                <Stat label={t('Потрачено')} value={money(expenses.total_expenses)} tone="accent" />
                <Stat label={t('Оплат')} value={expenses.total_payments} />
                <Stat label={t('Средний заказ')} value={money(expenses.average_per_order)} />
              </div>
              {daily.length > 0 && (
                <BarChart
                  dense={daily.length > 14}
                  title={t('По дням')}
                  bars={daily.map((d, i) => ({
                    key: d.date,
                    label: daily.length <= 10 || i % 5 === 0 ? dayOfMonth(d.date) : '',
                    value: Number(d.spending ?? d.amount ?? 0),
                  }))}
                />
              )}
            </div>
          ) : (
            <Empty>{t('Нет данных за период')}</Empty>
          )}

          <div className="section-title">{t('Лучшее время')}</div>
          {times && times.hourly_distribution.some((h) => h.count > 0) ? (
            <div className="card">
              {times.best_hour !== null && (
                <span className="badge success">
                  {t('Лучший час: {hour}', { hour: hourLabel(times.best_hour) ?? '' })}
                </span>
              )}
              <BarChart
                dense
                title={t('Заказы по часам')}
                bars={times.hourly_distribution.map((h) => ({
                  key: String(h.hour),
                  label: h.hour % 6 === 0 ? String(h.hour) : '',
                  value: h.count,
                }))}
              />
            </div>
          ) : (
            <Empty>{t('Нет данных за период')}</Empty>
          )}

          <div className="section-title">{t('Частые маршруты')}</div>
          {routes.length ? (
            <div className="card">
              {routes.map((r, i) => (
                <div key={`${r.from}-${r.to}-${i}`} className="dx-route-row">
                  <span className="dx-rank">{i + 1}</span>
                  <div className="grow">
                    <div className="route ellipsis" style={{ fontSize: 15 }}>
                      {r.from || '—'}
                      <span className="arrow">→</span>
                      {r.to || '—'}
                    </div>
                    <div className="muted small">{t('Заказов: {count}', { count: r.count })}</div>
                  </div>
                  {(r.total_cost ?? r.total_earnings) != null && (
                    <b className="small">{money(r.total_cost ?? r.total_earnings ?? 0)}</b>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <Empty>{t('Нет данных за период')}</Empty>
          )}
        </>
      )}
    </div>
  );
}
