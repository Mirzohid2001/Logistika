import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Orders } from '../api/endpoints';
import type { OrderStatus, PublicTrackingShare } from '../api/types';
import { BackHeader, ErrorBox, Spinner } from '../components/ui';
import { ORDER_STATUS } from '../format';
import { t } from '../i18n';

const POLL_MS = 20_000;

/** Logged-out public tracking — matches backend PublicOrderTrackingShareView payload. */
export default function PublicTrack() {
  const { token = '' } = useParams();
  const [data, setData] = useState<PublicTrackingShare | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.CircleMarker | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const next = await Orders.publicTrack(token);
        if (!alive) return;
        setData(next);
        setError(null);
      } catch (e) {
        if (!alive) return;
        setError(e);
        setData(null);
      } finally {
        if (alive) setLoading(false);
      }
    };
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [token]);

  const hasLoc = data?.current_location?.lat != null && data?.current_location?.lng != null;

  // Init map only after the map container is in the DOM (not while Spinner is shown).
  useEffect(() => {
    if (!hasLoc || !box.current || map.current) return;
    map.current = L.map(box.current, { zoomControl: false, attributionControl: true }).setView([41.3, 69.24], 6);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '© OpenStreetMap',
    }).addTo(map.current);
    return () => {
      map.current?.remove();
      map.current = null;
      marker.current = null;
    };
  }, [hasLoc]);

  useEffect(() => {
    const m = map.current;
    if (!m || !data?.current_location) return;
    const { lat, lng } = data.current_location;
    if (lat == null || lng == null) return;
    const ll: L.LatLngExpression = [lat, lng];
    if (!marker.current) {
      marker.current = L.circleMarker(ll, {
        radius: 9,
        color: '#fff',
        weight: 2,
        fillColor: '#1565C0',
        fillOpacity: 1,
      }).addTo(m);
      m.setView(ll, 13);
    } else {
      marker.current.setLatLng(ll);
    }
  }, [data]);

  if (loading && !data) return <Spinner />;
  if (!data) {
    return (
      <div className="page">
        <BackHeader title={t('Отслеживание')} />
        <ErrorBox error={error} />
      </div>
    );
  }

  const st = ORDER_STATUS[data.status_code as OrderStatus] ?? { label: data.status_code, tone: '' };
  const live = data.status_code === 'in_progress' || data.status_code === 'in_transit';

  return (
    <div className="page">
      <BackHeader title={t('Заказ №{id}', { id: data.order_id })} />
      <div className="card">
        <div className="row between">
          <span className={`badge ${st.tone}`}>{st.label}</span>
          {data.eta_minutes != null && live && (
            <span className="muted small">{t('~{n} мин', { n: data.eta_minutes })}</span>
          )}
        </div>
        {!hasLoc && (
          <p className="muted small" style={{ marginBottom: 0 }}>
            {t('Местоположение водителя пока недоступно')}
          </p>
        )}
      </div>
      {hasLoc && (
        <>
          <div className="section-title">{t('Где груз')}</div>
          <div ref={box} className="map" style={{ height: 280, borderRadius: 12, overflow: 'hidden' }} />
        </>
      )}
      {data.expires_at && (
        <p className="muted small" style={{ marginTop: 12 }}>
          {t('Ссылка действует до {date}', { date: new Date(data.expires_at).toLocaleString() })}
        </p>
      )}
    </div>
  );
}
