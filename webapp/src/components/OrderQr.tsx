import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import { t } from '../i18n';

/** Shows ORDER-{id} as a locally generated QR plus manual code. */
export default function OrderQr({ orderId, mode }: { orderId: number; mode: 'verify' | 'approve' }) {
  const code = `ORDER-${orderId}`;
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    setSrc(null);
    QRCode.toDataURL(code, {
      width: 180,
      margin: 1,
      color: { dark: '#0f1d22', light: '#ffffff' },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (!cancelled) setSrc(url);
      })
      .catch(() => {
        if (!cancelled) {
          setSrc(null);
          setFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [code]);

  return (
    <div className="card" style={{ marginTop: 10, textAlign: 'center' }}>
      <b>{t('QR заказа')}</b>
      <p className="muted small">{t('Покажите код клиенту или отсканируйте код другой стороны.')}</p>
      {src ? (
        <img src={src} alt={code} width={180} height={180} style={{ margin: '8px auto', display: 'block' }} />
      ) : (
        <div className="muted small" style={{ margin: '24px 0' }}>
          {failed ? t('Не удалось создать QR. Используйте код ниже.') : t('Загрузка…')}
        </div>
      )}
      <div className="mono" style={{ fontWeight: 600, letterSpacing: 0.5 }}>
        {code}
      </div>
      <Link className="btn secondary block" style={{ marginTop: 12 }} to={`/qr?mode=${mode}`}>
        {mode === 'approve' ? t('Сканировать QR для подтверждения') : t('Сканировать / ввести QR')}
      </Link>
    </div>
  );
}
