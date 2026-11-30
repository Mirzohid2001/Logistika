import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Orders } from '../api/endpoints';
import { BackHeader, ErrorBox, toast } from '../components/ui';
import { haptic } from '../telegram';
import { t } from '../i18n';

/** Manual QR entry (camera QR is unreliable in Telegram WebView). */
export default function QrScan() {
  const [params] = useSearchParams();
  const mode = params.get('mode') === 'approve' ? 'approve' : 'verify';
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const qr = code.trim();
    if (!qr) return;
    setBusy(true);
    setError(null);
    try {
      const order = mode === 'approve' ? await Orders.verifyQrApprove(qr) : await Orders.verifyQr(qr);
      haptic('success');
      toast(mode === 'approve' ? t('Заказ подтверждён') : t('Заказ найден'));
      navigate(`/orders/${order.id}`, { replace: true });
    } catch (err) {
      haptic('error');
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="page" onSubmit={submit}>
      <BackHeader title={mode === 'approve' ? t('QR-подтверждение') : t('Сканер QR')} />
      <div className="card">
        <p className="muted small" style={{ marginTop: 0 }}>
          {mode === 'approve'
            ? t('Введите код с экрана водителя (ORDER-123), чтобы подтвердить заказ.')
            : t('Введите код заказа (ORDER-123), чтобы открыть его.')}
        </p>
        <label className="field">
          <span>{t('Код')}</span>
          <input
            className="input"
            value={code}
            autoFocus
            placeholder="ORDER-123"
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
        </label>
        <ErrorBox error={error} />
        <button className="btn block" disabled={busy || !code.trim()}>
          {busy ? t('Проверяем…') : mode === 'approve' ? t('Подтвердить') : t('Открыть заказ')}
        </button>
      </div>
    </form>
  );
}
