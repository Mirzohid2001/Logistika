import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Orders } from '../api/endpoints';
import { haptic } from '../telegram';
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
  const [url, setUrl] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(existingToken ?? null);

  const create = async () => {
    const result = await Orders.shareLink(orderId, hours);
    const link = webappTrackUrl(result.token);
    setUrl(link);
    setToken(result.token);
    return { ...result, webapp_url: link };
  };

  const copy = async () => {
    setBusy(true);
    try {
      const result = await create();
      const text = t('Отслеживание заказа №{id}: {url}', { id: orderId, url: result.webapp_url });
      await navigator.clipboard.writeText(text);
      haptic('success');
      toast(t('Ссылка скопирована'));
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
      const result = await create();
      const text = t('Отслеживание заказа №{id}: {url}', { id: orderId, url: result.webapp_url });
      if (navigator.share) {
        await navigator.share({ title: t('Отслеживание заказа'), text, url: result.webapp_url });
      } else {
        await navigator.clipboard.writeText(text);
        toast(t('Ссылка скопирована'));
      }
      haptic('success');
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return;
      haptic('error');
      toast(e instanceof Error ? e.message : t('Не удалось поделиться'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card" style={{ marginTop: 10 }}>
      <b>{t('Публичная ссылка трекинга')}</b>
      <p className="muted small" style={{ margin: '4px 0 10px' }}>
        {t('Получатель увидит статус и местоположение без входа.')}
      </p>
      <div className="chips">
        {HOURS.map((h) => (
          <button key={h} type="button" className={`chip ${hours === h ? 'active' : ''}`} onClick={() => setHours(h)}>
            {h}h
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
        {(token || existingToken) && (
          <Link className="btn" to={`/track/${token || existingToken}`}>
            {t('Открыть')}
          </Link>
        )}
      </div>
      {url && <div className="muted small ellipsis" style={{ marginTop: 8 }}>{url}</div>}
    </div>
  );
}
