import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { User } from '../../api/types';
import { BackHeader, ErrorBox, Spinner, toast, useAsync } from '../../components/ui';
import { date, money } from '../../format';
import { useAuth } from '../../auth';
import { haptic, openExternal } from '../../telegram';
import { t, tMap } from '../../i18n';
import {
  checkoutUrl,
  Subscriptions,
  type PaymentMethodId,
  type SubscriptionPlan,
  type SubscriptionStatus,
  type TrialStatus,
} from './api';

const POLL_MS = 4000;

type Pending = { id: number; url: string | null };
type UserWithSub = User & { subscription?: Partial<SubscriptionStatus> | null; account?: User['account'] & { trial?: TrialStatus | null } };

/** Mirrors mobile utils/account.ts: backend `account` decides (it returns required=false when not enforced). */
export function needsPaywall(user: User | null): boolean {
  if (!user) return false;
  const u = user as UserWithSub;
  if (u.account) return Boolean(u.account.subscription_required && !u.account.can_access_platform);
  if (u.subscription) return Boolean(u.subscription.required && !u.subscription.has_access && !u.subscription.active);
  return false;
}

function trialOf(user: User | null): TrialStatus | null {
  const u = user as UserWithSub | null;
  return u?.subscription?.trial ?? u?.account?.trial ?? null;
}

const TRIAL_DISABLED: Record<string, string> = tMap({
  device_missing: 'Для пробного периода нужен идентификатор устройства. Войдите снова.',
  device_reuse: 'Пробный период на этом устройстве уже использован. Нужна подписка для продолжения.',
  not_initialized: 'Пробный период ещё не активирован. Войдите снова или оформите подписку.',
});

function trialMessage(trial: TrialStatus | null): { text: string; ok: boolean } {
  const remaining = trial?.remaining ?? 0;
  if (remaining > 0) return { text: t('Бесплатный период: осталось заказов — {n}', { n: remaining }), ok: true };
  const reason = trial?.disabled ? trial.disabled_reason : null;
  return {
    text: (reason && TRIAL_DISABLED[reason]) || t('Бесплатный лимит заказов исчерпан. Для продолжения нужна подписка.'),
    ok: false,
  };
}

const METHODS: { id: PaymentMethodId; label: string }[] = [
  { id: 'click', label: 'Click' },
  { id: 'payme', label: 'Payme' },
  { id: 'uzum', label: 'Uzum' },
  ...(import.meta.env.DEV ? [{ id: 'mock' as const, label: t('Тестовая оплата') }] : []),
];

function PlanCard({
  plan,
  busy,
  disabled,
  onBuy,
}: {
  plan: SubscriptionPlan;
  busy: boolean;
  disabled: boolean;
  onBuy: () => void;
}) {
  const intro = Boolean(plan.intro_eligible && (plan.discount_percent ?? 0) > 0);
  const regular = plan.regular_price ?? plan.price;
  const price = intro ? plan.your_price ?? regular : regular;
  return (
    <div className="card">
      <div className="row between">
        <b className="grow">{plan.name}</b>
        {intro && <span className="badge success">{t('Первый месяц −{p}%', { p: plan.discount_percent ?? 0 })}</span>}
      </div>
      {plan.description && <p className="muted small ce-hint">{plan.description}</p>}
      <div className="row ce-price">
        {intro && <s className="muted">{money(regular, plan.currency)}</s>}
        <span className="price">{money(price, plan.currency)}</span>
      </div>
      <div className="muted small">
        {t('{n} дней', { n: plan.duration_days })}
        {intro && ` · ${t('Со второго месяца — полная цена')}`}
      </div>
      <button className="btn block ce-buy" disabled={disabled} onClick={onBuy}>
        {busy ? t('Оформляем…') : t('Оформить подписку')}
      </button>
    </div>
  );
}

/**
 * Plans + purchase (mobile SubscriptionPaywallScreen + PaymentCheckoutScreen in one view).
 * `gated` = rendered by SubscriptionGate instead of the app (no back button, logout offered).
 */
export function Paywall({ gated, top }: { gated: boolean; top?: ReactNode }) {
  const { user, refreshUser, logout } = useAuth();
  const plans = useAsync(() => Subscriptions.plans());
  const [method, setMethod] = useState<PaymentMethodId>(import.meta.env.DEV ? 'mock' : 'click');
  const [buying, setBuying] = useState<number | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [checking, setChecking] = useState(false);
  const trial = trialMessage(trialOf(user));

  const done = useCallback(async () => {
    setPending(null);
    haptic('success');
    toast(t('Подписка активирована. Добро пожаловать!'));
    await refreshUser().catch(() => undefined);
  }, [refreshUser]);

  const check = useCallback(
    async (silent: boolean) => {
      if (!pending) return;
      if (!silent) setChecking(true);
      try {
        const p = await Subscriptions.paymentStatus(pending.id);
        if (p.payment_status === 'completed') await done();
        else if (p.payment_status === 'failed' || p.payment_status === 'cancelled') {
          setPending(null);
          haptic('error');
          setError(new Error(t('Оплата не прошла. Попробуйте ещё раз или выберите другой способ.')));
        } else {
          const url = checkoutUrl(p);
          if (url && url !== pending.url) setPending({ ...pending, url });
          if (!silent) toast(t('Оплата ещё не завершена'));
        }
      } catch (e) {
        if (!silent) setError(e);
      } finally {
        if (!silent) setChecking(false);
      }
    },
    [pending, done],
  );

  // Poll while a gateway payment is open, and re-check when the user returns to the Mini App.
  const checkRef = useRef(check);
  checkRef.current = check;
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') checkRef.current(true);
    }, POLL_MS);
    const onVisible = () => document.visibilityState === 'visible' && checkRef.current(true);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [pending]);

  const buy = async (plan: SubscriptionPlan) => {
    setBuying(plan.id);
    setError(null);
    try {
      const res = await Subscriptions.subscribe(plan.id, method);
      if (res.checkout_required && res.payment?.id) {
        const url = checkoutUrl(res.payment);
        setPending({ id: res.payment.id, url });
        if (url) openExternal(url);
        return;
      }
      await done();
    } catch (e) {
      haptic('error');
      setError(e);
    } finally {
      setBuying(null);
    }
  };

  const list = plans.data ?? [];

  return (
    <div className="page">
      {gated ? (
        <h1 className="page-title">{t('Подписка')}</h1>
      ) : (
        <BackHeader title={t('Подписка')} />
      )}
      {top}
      <p className="muted">{t('Чтобы пользоваться Logistika, оформите подписку для вашей роли.')}</p>
      <div className={`notice ${trial.ok ? 'ce-ok' : ''}`}>{trial.text}</div>
      <ErrorBox error={error} />

      {pending ? (
        <div className="card">
          <b>{t('Завершение оплаты')}</b>
          <p className="muted small ce-hint">
            {t('Откройте страницу оплаты, завершите платёж и вернитесь в приложение. Статус обновится автоматически.')}
          </p>
          <div className="btn-row">
            {pending.url ? (
              <button className="btn" onClick={() => openExternal(pending.url!)}>
                {t('Открыть страницу оплаты')}
              </button>
            ) : (
              <div className="muted small">{t('Ссылка на оплату пока недоступна. Проверьте статус чуть позже.')}</div>
            )}
            <button className="btn secondary" disabled={checking} onClick={() => check(false)}>
              {checking ? t('Проверяем…') : t('Проверить статус')}
            </button>
          </div>
          <button className="btn ghost block" onClick={() => setPending(null)}>
            {t('Выбрать другой тариф')}
          </button>
        </div>
      ) : (
        <>
          <div className="section-title">{t('Способ оплаты')}</div>
          <div className="chips">
            {METHODS.map((m) => (
              <button key={m.id} className={`chip ${method === m.id ? 'active' : ''}`} onClick={() => setMethod(m.id)}>
                {m.label}
              </button>
            ))}
          </div>

          <div className="section-title">{t('Тарифы')}</div>
          <ErrorBox error={plans.error} />
          {plans.loading ? (
            <Spinner />
          ) : list.length === 0 ? (
            plans.error ? (
              <button className="btn secondary block" onClick={plans.reload}>
                {t('Повторить')}
              </button>
            ) : (
              <div className="empty">{t('Тарифы временно недоступны')}</div>
            )
          ) : (
            list.map((plan) => (
              <PlanCard
                key={plan.id}
                plan={plan}
                busy={buying === plan.id}
                disabled={buying !== null}
                onBuy={() => buy(plan)}
              />
            ))
          )}
        </>
      )}

      {gated && (
        <>
          <button className="btn ghost block" onClick={() => refreshUser().catch(() => undefined)}>
            {t('Я уже оплатил — обновить')}
          </button>
          <button className="btn ghost block" onClick={logout}>
            {t('Выйти')}
          </button>
        </>
      )}
    </div>
  );
}

/** Profile → Подписка: current status; plans only when the backend requires a subscription. */
export default function SubscriptionPage() {
  const status = useAsync(() => Subscriptions.me());
  const s = status.data;

  if (status.loading && !s) {
    return (
      <div className="page">
        <BackHeader title={t('Подписка')} />
        <Spinner />
      </div>
    );
  }

  if (s?.required) {
    return <Paywall gated={false} top={<StatusCard s={s} />} />;
  }

  return (
    <div className="page">
      <BackHeader title={t('Подписка')} />
      <ErrorBox error={status.error} />
      {s && <StatusCard s={s} />}
      {s && <div className="notice ce-ok">{t('Сейчас подписка не требуется — все функции доступны.')}</div>}
    </div>
  );
}

function StatusCard({ s }: { s: SubscriptionStatus }) {
  const trial = s.trial && s.trial.enabled ? trialMessage(s.trial) : null;
  return (
    <div className="card">
      <div className="row between">
        <b>{t('Моя подписка')}</b>
        <span className={`badge ${s.active ? 'success' : 'warning'}`}>{s.active ? t('Активна') : t('Не активна')}</span>
      </div>
      <dl className="kv ce-kv">
        {s.plan_name && (
          <>
            <dt>{t('Тариф')}</dt>
            <dd>{s.plan_name}</dd>
          </>
        )}
        {s.expires_at && (
          <>
            <dt>{t('Действует до')}</dt>
            <dd>{date(s.expires_at)}</dd>
          </>
        )}
        {s.days_remaining != null && (
          <>
            <dt>{t('Осталось дней')}</dt>
            <dd>{s.days_remaining}</dd>
          </>
        )}
      </dl>
      {trial && !s.active && <div className="muted small ce-hint">{trial.text}</div>}
    </div>
  );
}
