import type { RouteStop } from '../api/types';
import { t } from '../i18n';
import { haptic, openExternal } from '../telegram';

type Target = { stop: RouteStop; lat: number; lng: number };

/** The stop the driver should head to now: the first one not done yet. */
export function nextStop(stops: RouteStop[] | undefined): Target | null {
  const ordered = [...(stops ?? [])].sort((a, b) => a.sequence - b.sequence);
  const open = ordered.filter((s) => s.status !== 'completed' && s.status !== 'skipped');
  for (const stop of open) {
    const lat = Number(stop.lat);
    const lng = Number(stop.lng);
    if (stop.lat != null && stop.lng != null && Number.isFinite(lat) && Number.isFinite(lng)) {
      return { stop, lat, lng };
    }
  }
  return null;
}

// https links only: Telegram's WebView cannot open app schemes (yandexnavi://, geo:),
// while openLink hands https to the system, which offers the installed maps app.
export function yandexRouteUrl(lat: number, lng: number) {
  return `https://yandex.uz/maps/?rtext=~${lat},${lng}&rtt=auto`;
}

export function googleRouteUrl(lat: number, lng: number) {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;
}

/** "How to get there" — opens turn-by-turn navigation to the next stop. */
export default function RouteNav({ stops }: { stops: RouteStop[] | undefined }) {
  const target = nextStop(stops);
  if (!target) return null;
  const pickup = target.stop.stop_type === 'pickup';
  const go = (url: string) => {
    haptic('light');
    openExternal(url);
  };
  return (
    <div className="card mt-2">
      <div className="small muted">{pickup ? t('Едем на погрузку') : t('Едем на выгрузку')}</div>
      <div className="mb-2">
        <b>{target.stop.address || (pickup ? t('Погрузка') : t('Выгрузка'))}</b>
      </div>
      <div className="btn-row">
        <button type="button" className="btn" onClick={() => go(yandexRouteUrl(target.lat, target.lng))}>
          {t('Яндекс Карты')}
        </button>
        <button type="button" className="btn secondary" onClick={() => go(googleRouteUrl(target.lat, target.lng))}>
          {t('Google Maps')}
        </button>
      </div>
    </div>
  );
}
