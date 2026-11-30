import { useEffect, useRef, useState } from 'react';
import { Me, Payments } from '../api/endpoints';
import type { Payment, PaymentMethod } from '../api/types';
import { BackHeader, Empty, ErrorBox, SkeletonList, toast, useAsync } from '../components/ui';
import Icon from '../components/Icon';
import { date, money } from '../format';
import { useAuth } from '../auth';
import { haptic, openExternal } from '../telegram';
import { t, tMap } from '../i18n';

const METHODS: { id: PaymentMethod; label: string }[] = [
  { id: 'click', label: 'Click' },
  { id: 'payme', label: 'Payme' },
  { id: 'uzum', label: 'Uzum' },
  // Mock gateway exists only on dev backends (PAYMENTS_ALLOW_MOCK).
  ...(import.meta.env.DEV ? [{ id: 'mock' as PaymentMethod, label: t('Тест') }] : []),
];

const PURPOSE: Record<string, string> = tMap({
  balance_top_up: 'Пополнение баланса',
  order: 'Оплата заказа',
  completion_fee: 'Комиссия сервиса',
  order_completion_fee: 'Комиссия сервиса',
});

const STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: t('Ожидает оплаты'), tone: 'warning' },
  processing: { label: t('Обрабатывается'), tone: 'warning' },
  completed: { label: t('Оплачено'), tone: 'success' },
  failed: { label: t('Ошибка'), tone: 'danger' },
  cancelled: { label: t('Отменён'), tone: 'muted' },
  refunded: { label: t('Возврат'), tone: 'muted' },
};

const QUICK = { UZS: ['100000', '500000', '1000000'], USD: ['10', '50', '100'] };

/** After redirecting to a gateway, poll the payment until it settles. */
function usePendingPayment(onSettled: () => void) {
  const [pending, setPending] = useState<Payment | null>(null);
  const settled = useRef(onSettled);
  settled.current = onSettled;
  useEffect(() => {
    if (!pending) return;
    let tries = 0;
    const timer = setInterval(async () => {
      tries += 1;
      try {
        const p = await Payments.status(pending.id);
        if (p.payment_status !== 'pending' && p.payment_status !== 'processing') {
          setPending(null);
          toast(p.payment_status === 'completed' ? t('Оплата прошла') : t('Оплата не прошла'));
          settled.current();
        }
      } catch {
        /* keep polling */
      }
      if (tries > 60) setPending(null);
    }, 5000);
    return () => clearInterval(timer);
  }, [pending]);
  return setPending;
}

export default function Wallet() {
  const { user, marketplaceRole } = useAuth();
  const role = marketplaceRole === 'driver' || (!marketplaceRole && user?.is_driver) ? 'driver' : 'client';
  const balances = useAsync(() => Me.balances(role), [role]);
  const fees = useAsync(() => Payments.completionFees());
  const history = useAsync(() => Payments.mine());

  const [balanceType, setBalanceType] = useState<'order' | 'commission'>(role === 'driver' ? 'commission' : 'order');
  useEffect(() => {
    setBalanceType(role === 'driver' ? 'commission' : 'order');
  }, [role]);
  const [currency, setCurrency] = useState<'UZS' | 'USD'>('UZS');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('click');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const reloadAll = () => {
    balances.reload();
    fees.reload();
    history.reload();
  };
  const watch = usePendingPayment(reloadAll);

  const handlePayment = (p: Payment) => {
    if (p.payment_status === 'completed') {
      haptic('success');
      toast(t('Оплата прошла'));
      reloadAll();
    } else if (p.checkout_url) {
      openExternal(p.checkout_url);
      toast(t('Завершите оплату на странице платёжной системы'));
      watch(p);
      history.reload();
    } else {
      toast(t('Платёж создан, ожидаем подтверждения'));
      watch(p);
      history.reload();
    }
  };

  const topUp = async () => {
    setBusy(true);
    setError(null);
    try {
      handlePayment(await Payments.topUp({ balance_type: balanceType, amount, currency, payment_method: method }));
      setAmount('');
    } catch (e) {
      setError(e);
      haptic('error');
    } finally {
      setBusy(false);
    }
  };

  const payFee = async (id: number) => {
    setBusy(true);
    try {
      handlePayment(await Payments.payCompletionFee(id, method));
    } catch (e) {
      toast(e instanceof Error ? e.message : t('Не удалось оплатить'));
    } finally {
      setBusy(false);
    }
  };

  const list = balances.data?.balances ?? [];
  const pendingFees = fees.data?.results ?? [];
  const payments = history.data?.results ?? [];

  return (
    <div className="page">
      <BackHeader title={t('Баланс и платежи')} />
      <ErrorBox error={balances.error} />
      <div className="balance-grid">
        {list.map((b, i) => (
          <div key={b.id} className={`card stat${i === 0 ? ' primary' : ''}`}>
            <div className="stat-label">
              <Icon name={b.type === 'order' ? 'wallet' : 'tag'} size={16} />
              {b.type === 'order' ? t('На заказы') : t('На комиссию')}
            </div>
            <div className="stat-value">{money(b.available, b.base_currency)}</div>
            {b.reserved > 0 && <div className="stat-sub">{t('в резерве {amount}', { amount: money(b.reserved, b.base_currency) })}</div>}
          </div>
        ))}
      </div>
      {balances.data?.commission?.enabled && (
        <p className="muted small" style={{ margin: '8px 4px 0' }}>
          {t('Комиссия сервиса за заказ: {amount}', {
            amount: money(balances.data.commission.amount_per_order, balances.data.commission.currency),
          })}
        </p>
      )}

      {pendingFees.length > 0 && (
        <>
          <div className="section-title">{t('К оплате')}</div>
          {pendingFees.map((f) => (
            <div key={f.id} className="card row between">
              <div className="grow">
                <b>{t('Комиссия за заказ №{id}', { id: typeof f.order === 'number' ? f.order : f.order.id })}</b>
                <div className="muted small">{date(f.created_at)}</div>
              </div>
              <button className="btn" disabled={busy} onClick={() => payFee(f.id)}>
                {money(f.amount, f.currency)}
              </button>
            </div>
          ))}
        </>
      )}

      <div className="section-title">{t('Пополнить')}</div>
      <div className="card">
        <div className="chips segmented">
          <button className={`chip ${balanceType === 'order' ? 'active' : ''}`} onClick={() => setBalanceType('order')}>
            {t('На заказы')}
          </button>
          <button
            className={`chip ${balanceType === 'commission' ? 'active' : ''}`}
            onClick={() => setBalanceType('commission')}
          >
            {t('На комиссию')}
          </button>
        </div>
        <div className="row">
          <input
            className="input grow"
            inputMode="decimal"
            placeholder={t('Сумма')}
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(',', '.').replace(/[^\d.]/g, ''))}
          />
          <select
            className="input"
            style={{ width: 96, flex: 'none' }}
            value={currency}
            onChange={(e) => setCurrency(e.target.value as 'UZS' | 'USD')}
          >
            <option value="UZS">{t('сум')}</option>
            <option value="USD">USD</option>
          </select>
        </div>
        <div className="chips" style={{ marginTop: 10 }}>
          {QUICK[currency].map((q) => (
            <button key={q} className="chip" onClick={() => setAmount(q)}>
              {money(q, currency)}
            </button>
          ))}
        </div>
        <div className="section-title" style={{ margin: '8px 2px 8px' }}>
          {t('Способ оплаты')}
        </div>
        <div className="chips segmented">
          {METHODS.map((m) => (
            <button key={m.id} className={`chip ${method === m.id ? 'active' : ''}`} onClick={() => setMethod(m.id)}>
              {m.label}
            </button>
          ))}
        </div>
        <ErrorBox error={error} />
        <button className="btn block" disabled={busy || !(Number(amount) > 0)} onClick={topUp}>
          {busy
            ? t('Создаём платёж…')
            : amount
              ? t('Пополнить на {amount}', { amount: money(amount, currency) })
              : t('Пополнить')}
        </button>
      </div>

      <div className="section-title">{t('История')}</div>
      <ErrorBox error={history.error} />
      {history.loading ? (
        <SkeletonList count={2} />
      ) : payments.length === 0 ? (
        <Empty icon="wallet">{t('Платежей пока нет.')}</Empty>
      ) : (
        payments.map((p) => {
          const st = STATUS[p.payment_status] ?? { label: p.payment_status, tone: 'muted' };
          return (
            <div key={p.id} className="card">
              <div className="row between">
                <b className="grow ellipsis">{PURPOSE[p.purpose] ?? p.purpose}</b>
                <span className="price">{money(p.amount, p.currency)}</span>
              </div>
              <div className="row between" style={{ marginTop: 8 }}>
                <span className={`badge ${st.tone}`}>{st.label}</span>
                <span className="muted small">
                  {p.order ? `${t('заказ №{id}', { id: p.order })} · ` : ''}
                  {date(p.paid_at || p.created_at, true)}
                </span>
              </div>
              {p.payment_status === 'pending' && p.checkout_url && (
                <button className="btn secondary block" style={{ marginTop: 8 }} onClick={() => openExternal(p.checkout_url!)}>
                  {t('Продолжить оплату')}
                </button>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
