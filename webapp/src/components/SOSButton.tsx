import { useState } from 'react';
import { Orders } from '../api/endpoints';
import { haptic } from '../telegram';
import { toast } from './ui';
import { t } from '../i18n';

function getPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error(t('Геолокация недоступна')));
    navigator.geolocation.getCurrentPosition(resolve, () => reject(new Error(t('Нет доступа к геолокации'))), {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 5000,
    });
  });
}

/** Driver SOS trigger — sends current coordinates to the order. */
export default function SOSButton({
  orderId,
  disabled,
  onSent,
}: {
  orderId: number;
  disabled?: boolean;
  onSent?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const send = async () => {
    if (busy || disabled || sent) return;
    setBusy(true);
    try {
      const pos = await getPosition();
      await Orders.triggerSos(orderId, {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        message: t('Нужна помощь'),
      });
      setSent(true);
      haptic('success');
      toast(t('SOS отправлен'));
      onSent?.();
    } catch (e) {
      haptic('error');
      toast(e instanceof Error ? e.message : t('Не удалось отправить SOS'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <button className="btn danger block" disabled={busy || disabled || sent} onClick={send}>
      {sent ? t('SOS активен') : busy ? t('Отправляем…') : t('SOS — нужна помощь')}
    </button>
  );
}
