import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Ads, Bids } from '../../api/endpoints';
import type { Bid } from '../../api/types';
import AdInfo from '../../components/AdInfo';
import { BackHeader, Empty, ErrorBox, SkeletonList, Spinner, toast, useAsync } from '../../components/ui';
import Icon from '../../components/Icon';
import { bidState, date, fullName, money } from '../../format';
import { confirmDialog, haptic } from '../../telegram';
import { t } from '../../i18n';

export default function ClientAdDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const ad = useAsync(() => Ads.get(id!), [id]);
  const bids = useAsync(() => Bids.forAd(id!), [id]);
  const [error, setError] = useState<unknown>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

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

  const list = bids.data ?? [];
  const active = list.filter((b) => bidState(b).active);
  const other = list.filter((b) => !bidState(b).active);

  return (
    <div className="page">
      <BackHeader title={t('Груз №{id}', { id: ad.data.id })} />
      <AdInfo ad={ad.data} />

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
                  <b>{fullName(bid.driver_user)}</b>
                  <div className="muted small">
                    {bid.driver_user?.average_rating ? (
                      <span className="inline-icon">
                        <Icon name="star" size={13} filled />
                        {`${Number(bid.driver_user.average_rating).toFixed(1)} (${bid.driver_user.total_ratings})`}
                      </span>
                    ) : (
                      t('Нет оценок')
                    )}
                    {bid.driver_user?.is_verified && ` · ${t('проверен')}`}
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

      {!ad.data.is_closed && (
        <button className="btn danger block" style={{ marginTop: 20 }} onClick={remove}>
          {t('Удалить груз')}
        </button>
      )}
    </div>
  );
}
