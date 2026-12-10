import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Ads, Bids, Orders } from '../../api/endpoints';
import type { Advertisement } from '../../api/types';
import AdInfo, { AdHero } from '../../components/AdInfo';
import PriceEstimate from '../../components/PriceEstimate';
import { ShareAdButton } from '../../components/ShareButton';
import TrustBadges from '../../components/TrustBadges';
import { BackHeader, ErrorBox, Spinner, toast, useAsync } from '../../components/ui';
import Icon from '../../components/Icon';
import { bidState, fullName, money } from '../../format';
import { haptic, openExternal, openTelegramLink } from '../../telegram';
import { useAuth } from '../../auth';
import { t } from '../../i18n';
import { FavoriteButton } from '../../modules/driverExtras';

export default function DriverAdDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const ad = useAsync(() => Ads.get(id!), [id]);
  // Bids for this cargo only (avoid fetching the driver's entire bid history).
  const adBids = useAsync(() => Bids.forAd(id!), [id]);
  // The API refuses bids while the driver has an unfinished order: say so up front.
  const activeOrders = useAsync(() => Orders.list('active'), []);
  const [amount, setAmount] = useState('');
  const [suggested, setSuggested] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const myBid = (adBids.data ?? [])
    .filter((b) => (user ? b.driver === user.id : false))
    .sort((a, b) => b.id - a.id)[0];
  const state = myBid ? bidState(myBid) : null;

  const act = async (fn: () => Promise<unknown>, message: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      haptic('success');
      toast(message);
      await adBids.reload();
    } catch (e) {
      haptic('error');
      setError(e);
    } finally {
      setBusy(false);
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

  const price = ad.data.proposed_cost;
  const blocked = user?.account?.driver_verification_required;
  const currentTrip = (activeOrders.data?.results ?? []).find((o) => user && o.driver?.id === user.id);
  const tripLock = currentTrip && (
    <div className="notice">
      {t('Ставки откроются после завершения текущего рейса.')}{' '}
      <Link to={`/orders/${currentTrip.id}`}>{t('Заказ №{id}', { id: currentTrip.id })}</Link>
    </div>
  );

  return (
    <div className="page">
      <BackHeader title={t('Груз №{id}', { id: ad.data.id })} />
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: -6, gap: 8 }}>
        <ShareAdButton ad={ad.data} />
        <FavoriteButton adId={ad.data.id} />
      </div>
      <AdHero ad={ad.data}>
        {!Number(price) && <PriceEstimate ad={ad.data} onSuggest={setSuggested} />}
      </AdHero>
      {!ad.data.source && <div className="section-title">{t('Ваше предложение')}</div>}
      <ErrorBox error={error} />

      {ad.data.source ? null : myBid && state?.active ? (
        <div className="card">
          <div className="row between">
            <span className={`badge ${state.tone}`}>{state.label}</span>
            <span className="price">{money(myBid.current_amount, myBid.currency)}</span>
          </div>
          <div className="btn-row">
            {myBid.can_agree_to_counter_by_driver && !currentTrip && (
              <button className="btn" disabled={busy} onClick={() => act(() => Bids.agree(myBid.id), t('Вы согласились с ценой'))}>
                {t('Согласиться')}
              </button>
            )}
            <button
              className="btn danger"
              disabled={busy}
              onClick={() => act(() => Bids.reject(myBid.id), t('Ставка отозвана'))}
            >
              {t('Отозвать')}
            </button>
          </div>
          {myBid.can_agree_to_counter_by_driver && tripLock && <div className="mt-3">{tripLock}</div>}
        </div>
      ) : ad.data.is_closed ? (
        <div className="card muted">{t('Груз уже закрыт.')}</div>
      ) : tripLock ? (
        tripLock
      ) : blocked ? (
        <div className="notice">
          {t('Ставки доступны после проверки документов.')} <Link to="/profile">{t('Подробнее')}</Link>
        </div>
      ) : (
        <div className="card">
          {myBid && state && (
            <p className="small" style={{ marginTop: 0 }}>
              {t('Прошлая ставка:')} <span className={`badge ${state.tone}`}>{state.label}</span>
            </p>
          )}
          <label className="field">
            <span>{t('Ваша цена, {currency}', { currency: ad.data.currency })}</span>
            <input
              className="input"
              inputMode="decimal"
              value={amount}
              placeholder={price ? String(Math.round(Number(price))) : suggested}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))}
            />
          </label>
          <div className="btn-row" style={{ marginTop: 0 }}>
            {price && (
              <button
                className="btn secondary"
                disabled={busy}
                onClick={() => act(() => Bids.place(ad.data!.id, String(price)), t('Ставка отправлена'))}
              >
                {t('За {amount}', { amount: money(price, ad.data.currency) })}
              </button>
            )}
            {!Number(price) && suggested && amount !== suggested && (
              <button className="btn secondary" disabled={busy} onClick={() => setAmount(suggested)}>
                {t('Подставить {amount}', { amount: money(suggested, ad.data.currency) })}
              </button>
            )}
            <button
              className="btn"
              disabled={busy || !(Number(amount) > 0)}
              onClick={() => act(() => Bids.place(ad.data!.id, amount), t('Ставка отправлена'))}
            >
              {t('Предложить')}
            </button>
          </div>
        </div>
      )}

      {ad.data.source ? (
        <ImportedContact ad={ad.data} />
      ) : ad.data.client_user && (
        <div className="card">
          <div className="muted small">{t('Заказчик')}</div>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <b>{fullName(ad.data.client_user)}</b>
            <TrustBadges user={ad.data.client_user} />
          </div>
          <div className="muted small">
            {ad.data.client_user.average_rating ? (
              <span className="inline-icon">
                <Icon name="star" size={13} filled />
                {`${Number(ad.data.client_user.average_rating).toFixed(1)} (${ad.data.client_user.total_ratings})`}
              </span>
            ) : (
              t('Нет оценок')
            )}
          </div>
        </div>
      )}

      <div className="section-title">{t('Детали груза')}</div>
      <AdInfo ad={ad.data} withRoute={false} />
    </div>
  );
}

/** Loads imported from Telegram channels: the driver deals with the shipper directly. */
function ImportedContact({ ad }: { ad: Advertisement }) {
  const phone = ad.contact_phone;
  const username = ad.contact_name?.startsWith('@') ? ad.contact_name.slice(1) : '';
  const openChat = (url: string) => {
    if (!openTelegramLink(url)) openExternal(url);
  };
  return (
    <div className="card">
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        <span className="badge">{t('Из Telegram')}</span>
        <span className="muted small">{t('Груз опубликован в Telegram-канале. Договаривайтесь с владельцем груза напрямую.')}</span>
      </div>
      {!phone && !username && <p className="muted small">{t('Контакт доступен после входа.')}</p>}
      <div className="btn-row">
        {phone && (
          <a className="btn" href={`tel:${phone}`}>
            {t('Позвонить {phone}', { phone })}
          </a>
        )}
        {username && (
          <button className="btn secondary" onClick={() => openChat(`https://t.me/${username}`)}>
            {t('Написать в Telegram')}
          </button>
        )}
        {ad.source_url && (
          <button className="btn secondary" onClick={() => openChat(ad.source_url!)}>
            {t('Открыть пост')}
          </button>
        )}
      </div>
    </div>
  );
}
