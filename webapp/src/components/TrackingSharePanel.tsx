import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Orders } from '../api/endpoints';
import { haptic } from '../telegram';
import { copyLink, shareLink } from '../share';
import { toast } from './ui';
import { t } from '../i18n';

const HOURS = [6, 24, 72] as const;

/** Webapp HashRouter URL for a share token (backend public_url is API JSON). */
export function webappTrackUrl(token: string): string {
  const base = `${window.location.origin}${window.location.pathname.replace(/\/$/, '')}`;
  return `${base}/#/track/${token}`;
}

/** Create / copy a public tracking link for an order. */
export default function TrackingSharePanel({
  orderId,
  existingToken,
}: {
  orderId: number;
  existingToken?: string | null;
}) {
  const [hours, setHours] = useState<(typeof HOURS)[number]>(24);
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState<string | null>(existingToken ?? null);
  const [url, setUrl] = useState<string | null>(existingToken ? webappTrackUrl(existingToken) : null);
  const [linkHours, setLinkHours] = useState<(typeof HOURS)[number] | null>(existingToken ? 24 : null);

  useEffect(() => {
    if (existingToken) {
      setToken(existingToken);
      setUrl(webappTrackUrl(existingToken));
    }
  }, [existingToken]);

  const pickHours = (h: (typeof HOURS)[number]) => {
    setHours(h);
    // Changing TTL invalidates the cached link so the next share uses the new expiry.
    if (linkHours != null && linkHours !== h) {
      setToken(null);
      setUrl(null);
      setLinkHours(null);
    }
  };

  /** Reuse an existing token when possible; create only when missing. */
  const ensureLink = async () => {
    if (token) {
      const link = url ?? webappTrackUrl(token);
      setUrl(link);
      return { token, webapp_url: link };
    }
    const result = await Orders.shareLink(orderId, hours);
    const link = webappTrackUrl(result.token);
    setToken(result.token);
    setUrl(link);
    setLinkHours(hours);
    return { token: result.token, webapp_url: link };
  };

  const copy = async () => {
    setBusy(true);
    try {
      const result = await ensureLink();
      const text = t('Отслеживание заказа №{id}: {url}', { id: orderId, url: result.webapp_url });
      await copyLink(text);
    } catch (e) {
      haptic('error');
      toast(e instanceof Error ? e.message : t('Не удалось создать ссылку'));
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    setBusy(true);
    try {
      const result = await ensureLink();
      // Telegram share sheet inside the Mini App, system sheet or clipboard elsewhere.
      await shareLink({
        url: result.webapp_url,
        text: t('Отслеживание заказа №{id}', { id: orderId }),
        title: t('Отслеживание заказа'),
      });
    } catch (e) {
      haptic('error');
      toast(e instanceof Error ? e.message : t('Не удалось поделиться'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card" style={{ marginTop: 10 }}>
      <b>{t('Ссылка для получателя')}</b>
      <p className="muted small" style={{ margin: '4px 0 10px' }}>
        {t('Получатель увидит статус и местоположение без входа.')}
      </p>
      <div className="chips">
        {HOURS.map((h) => (
          <button key={h} type="button" className={`chip ${hours === h ? 'active' : ''}`} onClick={() => pickHours(h)}>
            {t('{n} ч', { n: h })}
          </button>
        ))}
      </div>
      <div className="btn-row">
        <button className="btn secondary" disabled={busy} onClick={share}>
          {t('Поделиться')}
        </button>
        <button className="btn secondary" disabled={busy} onClick={copy}>
          {t('Копировать')}
        </button>
        {token && (
          <Link className="btn" to={`/track/${token}`}>
            {t('Открыть')}
          </Link>
        )}
      </div>
      {url && (
        <div className="muted small ellipsis" style={{ marginTop: 8 }}>
          {url}
        </div>
      )}
    </div>
  );
}
