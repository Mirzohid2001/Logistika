import { useState } from 'react';
import { BackHeader, Empty, ErrorBox, Spinner, useAsync } from '../../components/ui';
import { money } from '../../format';
import { t } from '../../i18n';
import { EarningsApi } from './api';
import { BarChart, Stat, dayOfMonth, hourLabel, isoDate } from './shared';

const PERIODS: { days: number; label: string }[] = [
  { days: 7, label: t('7 дней') },
  { days: 30, label: t('30 дней') },
  { days: 90, label: t('3 месяца') },
  { days: 365, label: t('Год') },
];

export default function Analytics() {
  const [days, setDays] = useState(30);
  const { data, error, loading, reload } = useAsync(
    () => EarningsApi.analytics(isoDate(days - 1), isoDate(0)),
    [days],
  );

  const earnings = data?.earnings_analysis;
  const times = data?.best_times;
  const routes = data?.best_routes ?? [];
  // Long periods: 1 bar per day gets too thin, so group into weeks.
  const daily = earnings?.daily_earnings ?? [];
  const grouped =
    daily.length > 45
      ? Array.from({ length: Math.ceil(daily.length / 7) }, (_, i) => {
          const chunk = daily.slice(i * 7, i * 7 + 7);
          return {
            key: chunk[0].date,
            label: dayOfMonth(chunk[0].date),
            value: chunk.reduce((sum, d) => sum + d.earnings, 0),
          };
        })
      : daily.map((d, i) => ({
          key: d.date,
          // Label every few bars so 30 day-numbers still fit on a phone.
          label: daily.length <= 10 || i % 5 === 0 ? dayOfMonth(d.date) : '',
          value: d.earnings,
        }));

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
          <div className="section-title">{t('Анализ заработка')}</div>
          {earnings ? (
            <div className="card">
              <div className="dx-stats">
                <Stat label={t('Заработано')} value={money(earnings.total_earnings)} tone="success" />
                <Stat label={t('Оплат')} value={earnings.total_payments} />
                <Stat label={t('Средний заказ')} value={money(earnings.average_per_order)} />
              </div>
              {grouped.length > 0 && (
                <>
                  <div className="muted small" style={{ marginTop: 14 }}>
                    {daily.length > 45 ? t('Заработок по неделям') : t('Заработок по дням')}
                  </div>
                  <BarChart dense={grouped.length > 14} title={t('Заработок по дням')} bars={grouped} />
                </>
              )}
            </div>
          ) : (
            <Empty>{t('Нет данных за период')}</Empty>
          )}

          <div className="section-title">{t('Лучшее время')}</div>
          {times && times.hourly_distribution.some((h) => h.count > 0) ? (
            <div className="card">
              {times.best_hour !== null && (
                <div className="row">
                  <span className="badge success">
                    {t('Лучший час: {hour}', { hour: hourLabel(times.best_hour) ?? '' })}
                  </span>
                </div>
              )}
              <div className="muted small" style={{ marginTop: 10 }}>
                {t('Заказы по часам')}
              </div>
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

          <div className="section-title">{t('Самые выгодные маршруты')}</div>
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
                  {(r.total_earnings ?? r.total_cost) ? (
                    <b className="small" style={{ whiteSpace: 'nowrap' }}>
                      {money(r.total_earnings ?? r.total_cost ?? 0)}
                    </b>
                  ) : null}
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
