import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { loadCities } from './CitySelect';
import { toast } from './ui';
import { t } from '../i18n';

export interface Point {
  lat: number;
  lng: number;
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/**
 * Tap-to-place map for a pickup/delivery point. The backend needs exact coordinates:
 * the driver's arrival at a stop is detected by a geofence around them.
 */
export default function PointPicker({
  cityId,
  value,
  onChange,
  color,
}: {
  cityId: number | '';
  value: Point | null;
  onChange: (p: Point | null) => void;
  color: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.CircleMarker | null>(null);
  const change = useRef(onChange);
  change.current = onChange;
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    if (!box.current || map.current) return;
    const m = L.map(box.current, { zoomControl: true, attributionControl: true }).setView([41.3, 69.24], 5);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap',
    }).addTo(m);
    m.on('click', (e: L.LeafletMouseEvent) => change.current({ lat: round6(e.latlng.lat), lng: round6(e.latlng.lng) }));
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
      marker.current = null;
    };
  }, []);

  // Jump to the chosen city; a point picked in another city no longer applies.
  useEffect(() => {
    if (!cityId) return;
    let alive = true;
    loadCities()
      .then((cities) => {
        const city = cities.find((c) => c.id === cityId);
        if (!alive || !city || city.latitude == null || city.longitude == null || !map.current) return;
        const center = L.latLng(Number(city.latitude), Number(city.longitude));
        if (value && center.distanceTo([value.lat, value.lng]) > 60_000) change.current(null);
        if (!value || center.distanceTo([value.lat, value.lng]) > 60_000) map.current.setView(center, 12);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cityId]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!value) {
      marker.current?.remove();
      marker.current = null;
      return;
    }
    const ll = L.latLng(value.lat, value.lng);
    if (marker.current) marker.current.setLatLng(ll);
    else
      marker.current = L.circleMarker(ll, { radius: 9, color: '#fff', weight: 3, fillColor: color, fillOpacity: 1 }).addTo(m);
  }, [value, color]);

  const locate = () => {
    if (!navigator.geolocation) return toast(t('Геолокация недоступна'));
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const p = { lat: round6(pos.coords.latitude), lng: round6(pos.coords.longitude) };
        change.current(p);
        map.current?.setView([p.lat, p.lng], 16);
      },
      () => {
        setLocating(false);
        toast(t('Нет доступа к геолокации'));
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  return (
    <div className="point-picker">
      <div ref={box} className="map small-map" />
      <div className="row between small" style={{ marginTop: 6 }}>
        <span className={value ? 'muted' : 'warn-text'}>
          {value ? t('Точка выбрана: {lat}, {lng}', { lat: value.lat.toFixed(5), lng: value.lng.toFixed(5) }) : t('Нажмите на карту, чтобы отметить точку')}
        </span>
        <button type="button" className="btn ghost small" disabled={locating} onClick={locate}>
          {t('Я здесь')}
        </button>
      </div>
    </div>
  );
}
