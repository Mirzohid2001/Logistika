import { useState } from 'react';
import { Orders } from '../api/endpoints';
import type { OrderSOSAlert } from '../api/types';
import { haptic } from '../telegram';
import { toast } from './ui';
import { t } from '../i18n';

/** Client / dispatcher view of an active SOS on an order. */
export default function SOSAlertPanel({
  alert,
  driverPhone,
  readOnly = true,
  onUpdated,
}: {
  alert: OrderSOSAlert;
  driverPhone?: string | null;
  readOnly?: boolean;
  onUpdated?: (alert: OrderSOSAlert | null) => void;
}) {
  const [busy, setBusy] = useState<'ack' | 'resolve' | null>(null);
  const active = alert.status === 'active';

  const run = async (kind: 'ack' | 'resolve') => {
    setBusy(kind);
    try {
      const updated =
        kind === 'ack' ? await Orders.acknowledgeSos(alert.order) : await Orders.resolveSos(alert.order);
      haptic('success');
      toast(kind === 'ack' ? t('SOS принят') : t('SOS закрыт'));
      onUpdated?.(updated.status === 'resolved' ? null : updated);
    } catch (e) {
      haptic('error');
      toast(e instanceof Error ? e.message : t('Не удалось обновить SOS'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="card" style={{ borderColor: 'var(--danger, #c62828)', marginTop: 10 }}>
      <div className="row between">
        <b>{readOnly ? t('Водитель запросил помощь') : t('SOS-сигнал')}</b>
        <span className={`badge ${active ? 'danger' : 'warning'}`}>
          {active ? t('Активен') : t('Принят')}
        </span>
      </div>
      {alert.driver_name && <div className="muted small">{alert.driver_name}</div>}
      {alert.message && <p style={{ margin: '8px 0' }}>{alert.message}</p>}
      {readOnly && (
        <p className="muted small" style={{ margin: '4px 0 8px' }}>
          {t('Свяжитесь с водителем или дождитесь диспетчера.')}
        </p>
      )}
      <div className="muted small">
        {Number(alert.lat).toFixed(5)}, {Number(alert.lng).toFixed(5)}
      </div>
      <div className="btn-row" style={{ marginTop: 10 }}>
        {driverPhone && (
          <a className="btn secondary" href={`tel:${driverPhone}`}>
            {t('Позвонить')}
          </a>
        )}
        <a
          className="btn secondary"
          href={`https://maps.google.com/?q=${alert.lat},${alert.lng}`}
          target="_blank"
          rel="noreferrer"
        >
          {t('На карте')}
        </a>
        {!readOnly && active && (
          <button className="btn secondary" disabled={busy !== null} onClick={() => run('ack')}>
            {t('Принять')}
          </button>
        )}
        {!readOnly && alert.status !== 'resolved' && (
          <button className="btn" disabled={busy !== null} onClick={() => run('resolve')}>
            {t('Закрыть SOS')}
          </button>
        )}
      </div>
    </div>
  );
}
