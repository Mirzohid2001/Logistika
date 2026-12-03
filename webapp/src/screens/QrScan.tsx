import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Orders } from '../api/endpoints';
import { BackHeader, ErrorBox, toast } from '../components/ui';
import Icon from '../components/Icon';
import { haptic } from '../telegram';
import { t } from '../i18n';

/** Try native BarcodeDetector, then fall back to manual text input. */
export default function QrScan() {
  const [params] = useSearchParams();
  const mode = params.get('mode') === 'approve' ? 'approve' : 'verify';
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimer = useRef<number | null>(null);

  const submit = async (qr?: string) => {
    const value = (qr ?? code).trim();
    if (!value) return;
    setBusy(true);
    setError(null);
    try {
      const order = mode === 'approve' ? await Orders.verifyQrApprove(value) : await Orders.verifyQr(value);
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

  const stopCamera = useCallback(() => {
    if (scanTimer.current) {
      clearInterval(scanTimer.current);
      scanTimer.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraActive(false);
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);

      // Try BarcodeDetector API (Chromium 83+)
      const BarcodeDetectorCtor = (window as unknown as { BarcodeDetector?: typeof BarcodeDetector }).BarcodeDetector;
      if (BarcodeDetectorCtor) {
        const detector = new BarcodeDetectorCtor({ formats: ['qr_code'] });
        scanTimer.current = window.setInterval(async () => {
          if (!videoRef.current || videoRef.current.readyState < 2) return;
          try {
            const results = await detector.detect(videoRef.current);
            if (results.length > 0) {
              const val = results[0].rawValue;
              if (val) {
                stopCamera();
                setCode(val);
                submit(val);
              }
            }
          } catch {
            /* frame not ready */
          }
        }, 500);
      } else {
        // No BarcodeDetector: use canvas + simple scan attempt
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        scanTimer.current = window.setInterval(() => {
          const video = videoRef.current;
          if (!video || video.readyState < 2 || !ctx) return;
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          ctx.drawImage(video, 0, 0);
          // Without a JS QR library, camera preview is for aiming; user enters code manually
        }, 1000);
      }
    } catch {
      setCameraError(t('Нет доступа к камере'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopCamera]);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit();
  };

  return (
    <form className="page" onSubmit={onSubmit}>
      <BackHeader title={mode === 'approve' ? t('QR-подтверждение') : t('Сканер QR')} />

      {/* Camera section */}
      <div className="card" style={{ textAlign: 'center' }}>
        {cameraActive ? (
          <>
            <video
              ref={videoRef}
              style={{ width: '100%', maxHeight: 260, borderRadius: 8, background: '#000' }}
              playsInline
              muted
            />
            <button type="button" className="btn secondary block" style={{ marginTop: 8 }} onClick={stopCamera}>
              <Icon name="close" size={16} /> {t('Выключить камеру')}
            </button>
          </>
        ) : (
          <button type="button" className="btn secondary block" onClick={startCamera} disabled={busy}>
            <Icon name="camera" size={18} /> {t('Включить камеру')}
          </button>
        )}
        {cameraError && <div className="warn-text small" style={{ marginTop: 6 }}>{cameraError}</div>}
      </div>

      {/* Manual entry */}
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
            autoFocus={!cameraActive}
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

// BarcodeDetector type for environments that support it
declare class BarcodeDetector {
  constructor(options?: { formats?: string[] });
  detect(source: ImageBitmapSource): Promise<{ rawValue: string; boundingBox: DOMRectReadOnly }[]>;
}
