import { useEffect, useState, type ReactNode } from 'react';
import { Payments } from '../../api/endpoints';
import type { Payment, PaymentMethod, User } from '../../api/types';
import { ErrorBox, Spinner, toast, useAsync } from '../../components/ui';
import { date, money } from '../../format';
import { useAuth } from '../../auth';
import { haptic, openExternal } from '../../telegram';
import { t } from '../../i18n';

const METHODS: { id: PaymentMethod; label: string }[] = [
  { id: 'click', label: 'Click' },
  { id: 'payme', label: 'Payme' },
  { id: 'uzum', label: 'Uzum' },
  ...(import.meta.env.DEV ? [{ id: 'mock' as PaymentMethod, label: t('Тест') }] : []),
];

export function needsServiceFee(user: User | null): boolean {
  if (!user?.account) return false;
  return Boolean(user.account.service_fee_required || user.account.service_fee?.required);
}

/** Blocks marketplace until pending completion fees are paid. */
export default function ServiceFeeGate({ children }: { children: ReactNode }) {
  const { user, refreshUser, logout } = useAuth();
  const [bypass, setBypass] = useState(false);
  if (!needsServiceFee(user) || bypass) return <>{children}</>;
  return (
    <ServiceFeePaywall
      onPaid={refreshUser}
      onLogout={logout}
      onBypass={() => setBypass(true)}
    />
  );
}

function ServiceFeePaywall({
  onPaid,
  onLogout,
  onBypass,
}: {
  onPaid: () => Promise<void>;
  onLogout: () => void;
  onBypass: () => void;
}) {
  const fees = useAsync(() => Payments.completionFees());
  const [method, setMethod] = useState<PaymentMethod>(import.meta.env.DEV ? 'mock' : 'click');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [unlockTries, setUnlockTries] = useState(0);
  const list = fees.data?.results ?? [];

  // Stale account flag + empty pending list: refresh, then bypass so we don't soft-lock forever.
  useEffect(() => {
    if (fees.loading || fees.error) return;
    if (!fees.data || list.length > 0) return;
    if (unlockTries >= 3) {
      onBypass();
      return;
    }
    const timer = window.setTimeout(() => {
      void onPaid().finally(() => setUnlockTries((n) => n + 1));
    }, unlockTries === 0 ? 0 : 1500);
    return () => window.clearTimeout(timer);
  }, [fees.loading, fees.error, fees.data, list.length, onPaid, onBypass, unlockTries]);

  const pay = async (id: number) => {
    setBusy(true);
    setError(null);
    try {
      const p: Payment = await Payments.payCompletionFee(id, method);
      if (p.checkout_url) {
        openExternal(p.checkout_url);
        toast(t('Завершите оплату на странице платёжной системы'));
      } else if (p.payment_status === 'completed') {
        haptic('success');
        toast(t('Оплата прошла'));
        await onPaid();
        fees.reload();
      } else {
        toast(t('Платёж создан, ожидаем подтверждения'));
      }
    } catch (e) {
      haptic('error');
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  if (fees.loading && !fees.data) return <Spinner />;
  if (!fees.error && list.length === 0) {
    return (
      <div className="page">
        <Spinner />
        <p className="muted" style={{ textAlign: 'center' }}>
          {t('Проверяем оплату…')}
        </p>
      </div>
    );
  }

  return (
    <div className="page">
      <h1 className="page-title">{t('Комиссия сервиса')}</h1>
      <p className="muted">{t('Чтобы продолжить работу, оплатите комиссию за завершённые заказы.')}</p>
      <ErrorBox error={error ?? fees.error} />
      <div className="chips segmented" style={{ marginBottom: 12 }}>
        {METHODS.map((m) => (
          <button key={m.id} className={`chip ${method === m.id ? 'active' : ''}`} onClick={() => setMethod(m.id)}>
            {m.label}
          </button>
        ))}
      </div>
      {list.map((f) => (
        <div key={f.id} className="card row between">
          <div className="grow">
            <b>{t('Комиссия за заказ №{id}', { id: typeof f.order === 'number' ? f.order : f.order.id })}</b>
            <div className="muted small">{date(f.created_at)}</div>
          </div>
          <button className="btn" disabled={busy} onClick={() => pay(f.id)}>
            {money(f.amount, f.currency)}
          </button>
        </div>
      ))}
      <button className="btn secondary block" style={{ marginTop: 12 }} onClick={() => onPaid().then(() => fees.reload())}>
        {t('Проверить снова')}
      </button>
      <button className="btn ghost danger block" style={{ marginTop: 12 }} onClick={onLogout}>
        {t('Выйти')}
      </button>
    </div>
  );
}
