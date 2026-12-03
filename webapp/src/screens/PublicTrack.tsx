import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ApiError } from '../api/client';
import { Orders } from '../api/endpoints';
import type { OrderStatus, PublicTrackingShare } from '../api/types';
import { BackHeader, ErrorBox, Spinner } from '../components/ui';
import { ORDER_STATUS } from '../format';
import { formatDate, t } from '../i18n';
import { openPublicOrderTrackingChannel } from '../realtime/publicOrderTracking';
import { isNewerPublicShare, trackingTimestampMs } from '../realtime/trackingUpdates';

/** REST fallback while public WS is down. */
const POLL_MS = 5_000;

function agoLabel(iso?: string | null) {
  if (!iso) return null;
  const ms = trackingTimestampMs(iso);
  if (ms == null) return null;
  const min = Math.round((Date.now() - ms) / 60_000);
  if (min < 1) return t('только что');
  if (min < 60) return t('{n} мин назад', { n: min });
  const h = Math.floor(min / 60);
  return h < 24 ? t('{n} ч назад', { n: h }) : formatDate(new Date(iso));
}

/** Logged-out public tracking — REST + share-token WebSocket. */
export default function PublicTrack() {
  const { token = '' } = useParams();
  const [data, setData] = useState<PublicTrackingShare | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [expired, setExpired] = useState(false);
  const [loading, setLoading] = useState(true);
  const [live, setLive] = useState(false);
  const [tick, setTick] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.CircleMarker | null>(null);
  const inFlight = useRef(false);
  const latest = useRef<PublicTrackingShare | null>(null);
  const follow = useRef(true);
  const channelRef = useRef<ReturnType<typeof openPublicOrderTrackingChannel> | null>(null);

  const applyShare = useCallback((next: PublicTrackingShare) => {
    if (!isNewerPublicShare(latest.current, next)) return;
    latest.current = next;
    setData(next);
  }, []);

  const invalidateShare = useCallback((err: unknown, kind: 'expired' | 'missing') => {
    latest.current = null;
    setData(null);
    setExpired(kind === 'expired');
    setLive(false);
    channelRef.current?.stop();
    channelRef.current = null;
    setError(err);
  }, []);

  const load = useCallback(async () => {
    if (inFlight.current || expired) return;
    inFlight.current = true;
    try {
      const next = await Orders.publicTrack(token);
      applyShare(next);
      setExpired(false);
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 410) {
        invalidateShare(e, 'expired');
      } else if (e instanceof ApiError && e.status === 404) {
        invalidateShare(e, 'missing');
      } else {
        setError(e);
        if (!latest.current) setData(null);
      }
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, [token, applyShare, expired, invalidateShare]);

  useEffect(() => {
    void load();
    const ageTimer = window.setInterval(() => setTick((n) => n + 1), 15_000);
    return () => window.clearInterval(ageTimer);
  }, [load]);

  useEffect(() => {
    if (!token || expired) return;
    const channel = openPublicOrderTrackingChannel({
      token,
      pollIntervalMs: POLL_MS,
      onConnectionChange: setLive,
      onPoll: () => load(),
      onEvent: (ev) => {
        if (ev.type === 'location_update' && typeof ev.lat === 'number' && typeof ev.lng === 'number') {
          setData((prev) => {
            const base = prev ?? latest.current;
            if (!base) return prev;
            const next: PublicTrackingShare = {
              ...base,
              current_location: { lat: ev.lat, lng: ev.lng },
              speed_mps: ev.speed_mps ?? base.speed_mps,
              heading: ev.heading ?? base.heading,
              eta_minutes: ev.estimated_eta_minutes ?? base.eta_minutes,
              status_code: (ev.status_code as OrderStatus) || base.status_code,
              updated_at: ev.updated_at || base.updated_at,
              driver_last_seen_at: ev.driver_last_seen_at || base.driver_last_seen_at,
            };
            if (!isNewerPublicShare(latest.current, next)) return prev;
            latest.current = next;
            return next;
          });
          return;
        }
        if (ev.type === 'order_status_changed') void load();
      },
    });
    channelRef.current = channel;
    return () => {
      channel.stop();
      if (channelRef.current === channel) channelRef.current = null;
    };
  }, [token, load, expired]);
  const hasLoc = data?.current_location?.lat != null && data?.current_location?.lng != null;

  useEffect(() => {
    if (!hasLoc || !box.current || map.current) return;
    map.current = L.map(box.current, { zoomControl: false, attributionControl: true }).setView([41.3, 69.24], 6);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '© OpenStreetMap',
    }).addTo(map.current);
    map.current.on('dragstart', () => {
      follow.current = false;
    });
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
        fillColor: '#0E8F92',
        fillOpacity: 1,
      }).addTo(m);
      m.setView(ll, 13);
    } else {
      marker.current.setLatLng(ll);
      if (follow.current) m.panTo(ll, { animate: true, duration: 0.35 });
    }
  }, [data]);

  if (loading && !data) return <Spinner />;
  if (!data) {
    return (
      <div className="page">
        <BackHeader title={t('Отслеживание')} />
        {expired ? (
          <div className="card">
            <p style={{ margin: 0 }}>{t('Ссылка истекла или отключена')}</p>
          </div>
        ) : (
          <ErrorBox error={error} />
        )}
      </div>
    );
  }

  const st = ORDER_STATUS[data.status_code as OrderStatus] ?? { label: data.status_code, tone: '' };
  const moving = data.status_code === 'in_progress' || data.status_code === 'in_transit';
  const seenLabel = agoLabel(data.driver_last_seen_at || data.updated_at);
  void tick;

  return (
    <div className="page">
      <BackHeader title={t('Заказ №{id}', { id: data.order_id })} />
      <div className="card">
        <div className="row between">
          <span className={`badge ${st.tone}`}>{st.label}</span>
          <div className="row" style={{ gap: 8 }}>
            {data.eta_minutes != null && moving && (
              <span className="muted small">{t('~{n} мин', { n: data.eta_minutes })}</span>
            )}
            {moving && hasLoc && (
              <span className={`badge ${live ? 'success' : 'muted'}`}>
                {live ? t('онлайн') : t('обновление…')}
              </span>
            )}
          </div>
        </div>
        {!hasLoc && (
          <p className="muted small" style={{ marginBottom: 0 }}>
            {t('Местоположение водителя пока недоступно')}
          </p>
        )}
        {hasLoc && seenLabel && (
          <p className="muted small" style={{ marginBottom: 0, marginTop: 8 }}>
            {t('Последняя точка: {time}', { time: seenLabel })}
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
