import { Link } from 'react-router-dom';
import { t } from '../i18n';

/** Shows ORDER-{id} as a scannable QR (via public QR image API) plus manual code. */
export default function OrderQr({ orderId, mode }: { orderId: number; mode: 'verify' | 'approve' }) {
  const code = `ORDER-${orderId}`;
  const src = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(code)}`;

  return (
    <div className="card" style={{ marginTop: 10, textAlign: 'center' }}>
      <b>{t('QR заказа')}</b>
      <p className="muted small">{t('Покажите код клиенту или отсканируйте код другой стороны.')}</p>
      <img src={src} alt={code} width={180} height={180} style={{ margin: '8px auto', display: 'block' }} />
      <div className="mono" style={{ fontWeight: 600, letterSpacing: 0.5 }}>
        {code}
      </div>
      <Link className="btn secondary block" style={{ marginTop: 12 }} to={`/qr?mode=${mode}`}>
        {mode === 'approve' ? t('Сканировать QR для подтверждения') : t('Сканировать / ввести QR')}
      </Link>
    </div>
  );
}
