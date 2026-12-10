import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Ads, Bids } from '../../api/endpoints';
import type { Bid } from '../../api/types';
import AdInfo, { AdHero } from '../../components/AdInfo';
import { ShareAdButton } from '../../components/ShareButton';
import TrustBadges from '../../components/TrustBadges';
import { findCompletedOrderForAd, reorderFromOrder } from '../../api/growth';
import { BackHeader, Empty, ErrorBox, SkeletonList, Spinner, toast, useAsync } from '../../components/ui';
import Icon from '../../components/Icon';
import { bidState, date, fullName, money } from '../../format';
import { confirmDialog, haptic } from '../../telegram';
import { useAuth } from '../../auth';
import { t } from '../../i18n';

export default function ClientAdDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const ad = useAsync(() => Ads.get(id!), [id]);
  const ownerId = ad.data?.client ?? ad.data?.client_user?.id;
  const isOwner = Boolean(user && ownerId != null && Number(ownerId) === user.id);

  // Bids are owner-only on the API — skip the call for marketplace browse.
  const bids = useAsync(() => (isOwner ? Bids.forAd(id!) : Promise.resolve([] as Bid[])), [id, isOwner]);
  const [error, setError] = useState<unknown>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [repeating, setRepeating] = useState(false);

  // A closed own ad can be posted again from the order that completed it.
  const closedOwn = isOwner && Boolean(ad.data?.is_closed);
  const sourceOrder = useAsync(
    () => (closedOwn ? findCompletedOrderForAd(Number(id)).catch(() => null) : Promise.resolve(null)),
    [id, closedOwn],
  );
  const repeat = async (orderId: number) => {
    setRepeating(true);
    setError(null);
    try {
      const next = await reorderFromOrder(orderId);
      haptic('success');
      toast(t('Груз создан повторно. Укажите дату погрузки.'));
      navigate(`/ads/${next.id}/edit`);
    } catch (e) {
      haptic('error');
      setError(e);
    } finally {
      setRepeating(false);
    }
  };

  const run = async (bidId: number, fn: () => Promise<unknown>, after?: (r: unknown) => void) => {
    setBusyId(bidId);
    setError(null);
    try {
      const result = await fn();
      haptic('success');
      after?.(result);
      await bids.reload();
    } catch (e) {
      haptic('error');
      setError(e);
    } finally {
      setBusyId(null);
    }
  };

  const accept = async (bid: Bid) => {
    if (!(await confirmDialog(t('Выбрать водителя за {amount}?', { amount: money(bid.current_amount, bid.currency) })))) return;
    run(bid.id, () => Bids.accept(bid.id), (r) => {
      toast(t('Заказ создан'));
      navigate(`/orders/${(r as { order_id: number }).order_id}`, { replace: true });
    });
  };

  const [counterFor, setCounterFor] = useState<number | null>(null);
  const [counterValue, setCounterValue] = useState('');
  const openCounter = (bid: Bid) => {
    setCounterFor(counterFor === bid.id ? null : bid.id);
    setCounterValue(String(Math.round(Number(bid.current_amount))));
  };
  const sendCounter = (bid: Bid) => {
    if (!(Number(counterValue) > 0)) return;
    run(bid.id, () => Bids.counter(bid.id, counterValue), () => {
      setCounterFor(null);
      toast(t('Встречная цена отправлена'));
    });
  };

  const remove = async () => {
    if (!(await confirmDialog(t('Удалить груз? Резерв на балансе будет снят.')))) return;
    try {
      await Ads.remove(Number(id));
      toast(t('Груз удалён'));
      navigate('/', { replace: true });
    } catch (e) {
      setError(e);
    }
  };

  if (ad.loading) return <Spinner />;
  if (!ad.data)
    return (
      <div className="page">
        <BackHeader title={t('Груз')} />
        <ErrorBox error={ad.error} />
      </div>
    );

  const shareRow = (
    <div className="row" style={{ justifyContent: 'flex-end', marginTop: -6, marginBottom: 6 }}>
      <ShareAdButton ad={ad.data} />
    </div>
  );

  if (!isOwner) {
    return (
      <div className="page">
        <BackHeader title={t('Груз №{id}', { id: ad.data.id })} />
        {shareRow}
        <AdHero ad={ad.data} badge={ad.data.is_closed ? <span className="badge">{t('Груз закрыт.')}</span> : null} />
        {ad.data.client_user && (
          <div className="card" style={{ marginTop: 10 }}>
            <div className="muted small">{t('Клиент')}</div>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <b>{fullName(ad.data.client_user)}</b>
              <TrustBadges user={ad.data.client_user} />
            </div>
            {ad.data.client_user.average_rating != null && (
              <div className="muted small">
                ★ {Number(ad.data.client_user.average_rating).toFixed(1)} · {ad.data.client_user.total_ratings}
              </div>
            )}
          </div>
        )}
        <div className="section-title">{t('Детали груза')}</div>
        <AdInfo ad={ad.data} withRoute={false} />
      </div>
    );
  }

  const list = bids.data ?? [];
  const active = list.filter((b) => bidState(b).active);
  const other = list.filter((b) => !bidState(b).active);

  return (
    <div className="page">
      <BackHeader title={t('Груз №{id}', { id: ad.data.id })} />
      {shareRow}
      <AdHero
        ad={ad.data}
        badge={
          ad.data.is_closed ? (
            <span className="badge">{t('Груз закрыт.')}</span>
          ) : active.length > 0 ? (
            <span className="badge success">{t('Предложений: {n}', { n: active.length })}</span>
          ) : null
        }
      >
        {ad.data.is_closed && sourceOrder.data && (
          <button
            className="btn secondary block mt-3"
            disabled={repeating}
            onClick={() => repeat(sourceOrder.data!.id)}
          >
            <Icon name="refresh" size={18} />
            {repeating ? t('Создаём…') : t('Повторить груз')}
          </button>
        )}
      </AdHero>

      <div className="section-title">{t('Предложения водителей')} {active.length > 0 && `· ${active.length}`}</div>
      <ErrorBox error={error ?? bids.error} />
      {bids.loading ? (
        <SkeletonList count={2} />
      ) : list.length === 0 ? (
        <Empty icon="tag">{ad.data.is_closed ? t('Груз закрыт.') : t('Водители ещё не предложили цену.')}</Empty>
      ) : (
        [...active, ...other].map((bid) => {
          const state = bidState(bid);
          const waitingDriver = bid.last_counter_by === 'client' && !bid.is_driver_agreed_to_amount;
          return (
            <div className="card" key={bid.id}>
              <div className="row between">
                <div className="grow">
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    <b>{fullName(bid.driver_user)}</b>
                    <TrustBadges user={bid.driver_user} compact />
                  </div>
                  <div className="muted small">
                    {bid.driver_user?.average_rating ? (
                      <span className="inline-icon">
                        <Icon name="star" size={13} filled />
                        {`${Number(bid.driver_user.average_rating).toFixed(1)} (${bid.driver_user.total_ratings})`}
                      </span>
                    ) : (
                      t('Нет оценок')
                    )}
                  </div>
                </div>
                <div className="price">{money(bid.current_amount, bid.currency)}</div>
              </div>
              <div className="card-foot">
                <span className={`badge ${state.tone}`}>{state.label}</span>
                <span className="muted small">{date(bid.created_at, true)}</span>
              </div>
              {state.active && !ad.data!.is_closed && (
                <div className="btn-row">
                  <button
                    className="btn"
                    disabled={busyId === bid.id || waitingDriver}
                    onClick={() => accept(bid)}
                  >
                    {t('Выбрать')}
                  </button>
                  {bid.can_counter_by_client && (
                    <button className="btn secondary" disabled={busyId === bid.id} onClick={() => openCounter(bid)}>
                      {t('Торг')}
                    </button>
                  )}
                  <button
                    className="btn danger icon"
                    style={{ borderRadius: 12, width: 48, height: 48 }}
                    disabled={busyId === bid.id}
                    aria-label={t('Отклонить')}
                    onClick={() => run(bid.id, () => Bids.reject(bid.id))}
                  >
                    <Icon name="close" size={20} />
                  </button>
                </div>
              )}
              {counterFor === bid.id && (
                <div className="row" style={{ marginTop: 10 }}>
                  <input
                    className="input grow"
                    inputMode="decimal"
                    autoFocus
                    value={counterValue}
                    onChange={(e) => setCounterValue(e.target.value.replace(/[^\d.]/g, ''))}
                  />
                  <button
                    className="btn"
                    disabled={busyId === bid.id || !(Number(counterValue) > 0)}
                    onClick={() => sendCounter(bid)}
                  >
                    {t('Отправить')}
                  </button>
                </div>
              )}
              {waitingDriver && state.active && (
                <p className="muted small" style={{ margin: '8px 0 0' }}>
                  {t('Ждём, согласится ли водитель на вашу цену.')}
                </p>
              )}
            </div>
          );
        })
      )}

      <div className="section-title">{t('Детали груза')}</div>
      <AdInfo ad={ad.data} withRoute={false} />

      {!ad.data.is_closed && (
        <div className="btn-row" style={{ marginTop: 20 }}>
          <Link className="btn secondary block grow" to={`/ads/${ad.data.id}/edit`}>
            {t('Редактировать')}
          </Link>
          <button className="btn danger block grow" onClick={remove}>
            {t('Удалить груз')}
          </button>
        </div>
      )}
    </div>
  );
}
