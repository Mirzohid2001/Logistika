import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BackHeader, ErrorBox, Spinner, useAsync } from '../../components/ui';
import { ORDER_STATUS, date } from '../../format';
import { t, tMap } from '../../i18n';
import { Dispatcher, isoDaysAgo } from './api';
import { Bars, Columns, Stat } from './common';

const PERIODS = [7, 30, 90] as const;
const ASSIGNMENT_STATUS = tMap({
  assigned: 'Назначен',
  reassigned: 'Переназначен',
  cancelled: 'Отменено',
  completed: 'Выполнено',
});
const ASSIGNMENT_TONE: Record<string, string> = { completed: 'success', cancelled: 'danger', reassigned: 'warning' };

export default function Statistics() {
  const [scope, setScope] = useState<'my' | 'all'>('my');
  const [days, setDays] = useState<number>(30);
  const range = { date_from: isoDaysAgo(days - 1), date_to: isoDaysAgo(0) };
  const stats = useAsync(() => Dispatcher.statistics({ scope, ...range }), [scope, days]);
  const analytics = useAsync(() => Dispatcher.analytics(range), [days]);
  const s = stats.data;
  const a = analytics.data;

  return (
    <div className="page">
      <BackHeader title={t('Статистика')} />
      <div className="chips">
        <button className={`chip ${scope === 'my' ? 'active' : ''}`} onClick={() => setScope('my')}>
          {t('Мои назначения')}
        </button>
        <button className={`chip ${scope === 'all' ? 'active' : ''}`} onClick={() => setScope('all')}>
          {t('Все диспетчеры')}
        </button>
      </div>
      <div className="chips">
        {PERIODS.map((p) => (
          <button key={p} className={`chip ${days === p ? 'active' : ''}`} onClick={() => setDays(p)}>
            {t('{n} дней', { n: p })}
          </button>
        ))}
      </div>

      <ErrorBox error={stats.error} />
      {stats.loading && !s ? (
        <Spinner />
      ) : s ? (
        <>
          <div className="dsp-grid three">
            <Stat value={s.total_assignments} label={t('За период')} />
            <Stat value={s.active_assignments} label={t('Активные')} />
            <Stat value={s.completed_assignments} label={t('Выполнено')} tone="success" />
            <Stat value={s.today_assignments} label={t('Сегодня')} />
            <Stat value={s.week_assignments} label={t('За 7 дней')} />
            <Stat value={s.month_assignments} label={t('За 30 дней')} />
          </div>

          <div className="section-title">{t('Назначения по дням')}</div>
          <div className="card">
            <Columns
              items={s.daily_assignments.map((d) => ({ key: d.date, label: date(d.date), value: d.count }))}
            />
            <div className="row between muted small" style={{ marginTop: 6 }}>
              <span>{date(s.date_from)}</span>
              <span>{date(s.date_to)}</span>
            </div>
          </div>

          <div className="section-title">{t('Статусы назначений')}</div>
          <div className="card">
            <Bars
              items={Object.entries(s.status_distribution).map(([k, v]) => ({
                key: k,
                label: ASSIGNMENT_STATUS[k as keyof typeof ASSIGNMENT_STATUS] ?? k,
                value: v ?? 0,
                tone: ASSIGNMENT_TONE[k],
              }))}
            />
          </div>
        </>
      ) : null}

      <div className="section-title">{t('Аналитика моих заказов')}</div>
      <ErrorBox error={analytics.error} />
      {analytics.loading && !a ? (
        <Spinner />
      ) : a ? (
        <>
          <div className="card">
            <Bars
              items={Object.entries(a.orders_by_status)
                .filter(([, v]) => v.count > 0)
                .map(([k, v]) => ({
                  key: k,
                  label: ORDER_STATUS[k as keyof typeof ORDER_STATUS]?.label ?? v.name,
                  value: v.count,
                  tone: ORDER_STATUS[k as keyof typeof ORDER_STATUS]?.tone,
                }))}
            />
            {Object.values(a.orders_by_status).every((v) => !v.count) && (
              <div className="muted small">{t('За период заказов нет')}</div>
            )}
          </div>

          <div className="section-title">{t('Назначения по часам')}</div>
          <div className="card">
            <Columns items={a.hourly_distribution.map((h) => ({ key: String(h.hour), label: `${h.hour}:00`, value: h.count }))} />
            <div className="row between muted small" style={{ marginTop: 6 }}>
              <span>0:00</span>
              <span>12:00</span>
              <span>23:00</span>
            </div>
          </div>

          <div className="section-title">{t('Водители')}</div>
          <div className="card">
            {a.drivers_performance.length ? (
              <table className="dsp-table">
                <thead>
                  <tr>
                    <th>{t('Водитель')}</th>
                    <th>{t('Всего')}</th>
                    <th>{t('Выполн.')}</th>
                    <th>{t('Отмен.')}</th>
                  </tr>
                </thead>
                <tbody>
                  {a.drivers_performance.map((d) => (
                    <tr key={d.assigned_driver__id}>
                      <td>
                        <Link to={`/drivers/${d.assigned_driver__id}`}>
                          {[d.assigned_driver__first_name, d.assigned_driver__last_name].filter(Boolean).join(' ') ||
                            `#${d.assigned_driver__id}`}
                        </Link>
                      </td>
                      <td>{d.total_assignments}</td>
                      <td>{d.completed}</td>
                      <td>{d.cancelled}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="muted small">{t('Нет назначений за период')}</div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
