import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BackHeader, Empty, ErrorBox, Spinner, toast, useAsync } from '../../components/ui';
import Icon from '../../components/Icon';
import { date, money } from '../../format';
import { haptic } from '../../telegram';
import { t } from '../../i18n';
import { EarningsApi } from './api';
import { BarChart, Stat, compact, monthShort, parseAmount, weekdayShort } from './shared';

const PAYOUT_STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: t('На рассмотрении'), tone: 'warning' },
  paid: { label: t('Выплачено'), tone: 'success' },
  rejected: { label: t('Отклонено'), tone: 'danger' },
};

export default function Earnings() {
  const summary = useAsync(() => EarningsApi.summary());
  const stats = useAsync(() => EarningsApi.statistics());
  const payouts = useAsync(() => EarningsApi.payouts());

  const [amount, setAmount] = useState('');
  const [bank, setBank] = useState('');
  const [busy, setBusy] = useState(false);
  const [payoutError, setPayoutError] = useState<unknown>(null);

  const e = summary.data;
  const s = stats.data;
  const settled = e ? e.settled_orders ?? e.completed_orders : 0;
  const avg = e && settled > 0 ? e.total_earnings / settled : 0;
  const available = payouts.data?.available_balance ?? e?.available_balance ?? 0;
  const parsedAmount = parseAmount(amount);

  const requestPayout = async () => {
    if (!parsedAmount || parsedAmount <= 0) {
      setPayoutError(t('Введите сумму больше нуля'));
      return;
    }
    if (parsedAmount > available) {
      setPayoutError(t('Сумма больше доступного остатка'));
      return;
    }
    setBusy(true);
    setPayoutError(null);
    try {
      await EarningsApi.requestPayout(parsedAmount, bank.trim());
      haptic('success');
      toast(t('Заявка на вывод отправлена'));
      setAmount('');
      setBank('');
      summary.reload();
      payouts.reload();
    } catch (err) {
      haptic('error');
      setPayoutError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <BackHeader title={t('Заработок')} />

      {summary.loading && !e ? (
        <Spinner />
      ) : summary.error ? (
        <>
          <ErrorBox error={summary.error} />
          <button className="btn secondary block" onClick={summary.reload}>
            {t('Повторить')}
          </button>
        </>
      ) : (
        e && (
          <>
            <div className="card dx-hero">
              <div className="muted small">{t('Общий заработок')}</div>
              <div className="dx-amount">{money(e.total_earnings)}</div>
              <div className="muted small">
                {t('Суммы по согласованным и подтверждённым расчётам. Платформа не принимает оплату за перевозку.')}
              </div>
            </div>
            <div className="card">
              <div className="dx-stats two-col">
                <Stat label={t('Доступно к выводу')} value={money(available)} tone="success" />
                <Stat label={t('Зарезервировано')} value={money(e.reserved_payouts ?? 0)} />
                <Stat label={t('Выполнено заказов')} value={settled} />
                <Stat label={t('Средний заказ')} value={money(avg)} />
              </div>
              {(e.disputed_orders ?? 0) > 0 && (
                <div className="notice" style={{ margin: '12px 0 0' }}>
                  {t('Заказов в споре: {count}', { count: e.disputed_orders ?? 0 })}
                </div>
              )}
            </div>
          </>
        )
      )}

      <div className="section-title">{t('Статистика')}</div>
      {stats.loading && !s ? (
        <Spinner />
      ) : stats.error ? (
        <ErrorBox error={stats.error} />
      ) : (
        s && (
          <>
            <div className="card">
              <div className="dx-stats">
                <Stat label={t('Сегодня')} value={money(s.earnings_today)} />
                <Stat label={t('Неделя')} value={money(s.earnings_week)} />
                <Stat label={t('Этот месяц')} value={money(s.earnings_month)} />
              </div>
            </div>
            <div className="card">
              <div className="dx-stats">
                <Stat label={t('Выполнено')} value={s.completed_orders} tone="success" />
                <Stat label={t('Ожидают')} value={s.pending_orders} tone="warning" />
                <Stat label={t('В работе')} value={s.in_progress_orders} tone="accent" />
              </div>
            </div>
            {s.daily_earnings.length > 0 && (
              <div className="card">
                <b>{t('Заработок по дням (7 дней)')}</b>
                <BarChart
                  title={t('Заработок по дням (7 дней)')}
                  bars={s.daily_earnings.map((d) => ({
                    key: d.date,
                    label: weekdayShort(d.date),
                    value: d.earnings,
                    caption: compact(d.earnings),
                  }))}
                />
              </div>
            )}
            {s.monthly_earnings.length > 0 && (
              <div className="card">
                <b>{t('Заработок по месяцам (6 мес.)')}</b>
                <BarChart
                  title={t('Заработок по месяцам (6 мес.)')}
                  bars={s.monthly_earnings.map((m) => ({
                    key: m.month,
                    label: monthShort(m.month),
                    value: m.earnings,
                    caption: compact(m.earnings),
                  }))}
                />
              </div>
            )}
          </>
        )
      )}

      <Link to="/analytics" className="card link row" style={{ marginTop: 10 }}>
        <span className="menu-icon">
          <Icon name="chart" size={18} />
        </span>
        <span className="grow">
          <b>{t('Подробная аналитика')}</b>
          <div className="muted small">{t('Лучшие маршруты и часы, заработок за период')}</div>
        </span>
        <Icon name="chevronRight" size={18} className="chev" />
      </Link>

      <div className="section-title">{t('Вывод средств')}</div>
      <div className="card">
        <label className="field">
          <span>{t('Сумма, сум')}</span>
          <input
            className="input"
            inputMode="numeric"
            placeholder="1 000 000"
            value={amount}
            onChange={(ev) => setAmount(ev.target.value)}
          />
        </label>
        {available > 0 && (
          <div className="chips">
            <button className="chip dx-chip-plain" onClick={() => setAmount(String(Math.floor(available)))}>
              {t('Всё: {amount}', { amount: money(available) })}
            </button>
          </div>
        )}
        <label className="field">
          <span>{t('Банковские реквизиты')}</span>
          <input
            className="input"
            placeholder={t('Номер карты или счёта')}
            value={bank}
            onChange={(ev) => setBank(ev.target.value)}
          />
        </label>
        <ErrorBox error={payoutError} />
        <button className="btn block" disabled={busy || !parsedAmount} onClick={requestPayout}>
          {busy ? t('Отправка…') : t('Отправить заявку')}
        </button>
      </div>

      <div className="section-title">{t('История заявок')}</div>
      {payouts.loading && !payouts.data ? (
        <Spinner />
      ) : payouts.error ? (
        <ErrorBox error={payouts.error} />
      ) : !payouts.data?.results.length ? (
        <Empty>{t('Заявок на вывод пока нет')}</Empty>
      ) : (
        payouts.data.results.map((p) => {
          const st = PAYOUT_STATUS[p.status] ?? { label: p.status, tone: 'muted' };
          return (
            <div key={p.id} className="card">
              <div className="row between">
                <b>{money(p.amount)}</b>
                <span className={`badge ${st.tone}`}>{st.label}</span>
              </div>
              <div className="muted small" style={{ marginTop: 4 }}>
                {date(p.created_at, true)}
                {p.bank_details ? ` · ${p.bank_details}` : ''}
              </div>
              {p.admin_note?.trim() && (
                <div className="small" style={{ marginTop: 6 }}>
                  {t('Комментарий администратора: {note}', { note: p.admin_note.trim() })}
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
