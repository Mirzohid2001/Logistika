import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { t } from '../../i18n';
import type { FleetMapProps } from './FleetMap';

const DEFAULT_CENTER: L.LatLngTuple = [41.3, 69.24];

/**
 * Leaflet map for many vehicles/orders at once. Colours come from CSS classes (see styles.css),
 * so markers follow the theme tokens instead of hardcoded hex values.
 */
export default function FleetMapImpl({ markers, onSelect, route, track, stops, focus, fitKey, onUserMove, tall }: FleetMapProps) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;
  const moveRef = useRef(onUserMove);
  moveRef.current = onUserMove;

  useEffect(() => {
    if (!box.current || map.current) return;
    const m = L.map(box.current, { zoomControl: true, attributionControl: true }).setView(DEFAULT_CENTER, 6);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '© OpenStreetMap',
    }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    m.on('dragstart', () => moveRef.current?.());
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
  }, []);

  // Draw layers.
  useEffect(() => {
    const group = layer.current;
    if (!group) return;
    group.clearLayers();

    if (route && route.length > 1) L.polyline(route, { className: 'dsp-line-plan', weight: 4 }).addTo(group);
    if (track && track.length > 1) L.polyline(track, { className: 'dsp-line-track', weight: 4 }).addTo(group);

    for (const s of stops ?? []) {
      L.circleMarker([s.lat, s.lng], { radius: 6, className: `dsp-mk dsp-stop ${s.pickup ? 'success' : 'danger'}` })
        .bindTooltip(s.label)
        .addTo(group);
    }

    // Selected marker last so it sits on top.
    const ordered = [...markers].sort((a, b) => Number(Boolean(a.selected)) - Number(Boolean(b.selected)));
    for (const mk of ordered) {
      L.circleMarker([mk.lat, mk.lng], {
        radius: mk.selected ? 11 : 8,
        className: `dsp-mk ${mk.tone}${mk.selected ? ' selected' : ''}`,
      })
        .bindTooltip(mk.label)
        .on('click', () => selectRef.current?.(mk.id))
        .addTo(group);
    }
  }, [markers, route, track, stops]);

  // Fit the view only when the parent asks for it (initial load, selection change, follow mode).
  useEffect(() => {
    const m = map.current;
    if (!m || fitKey === undefined) return;
    const pts: L.LatLngTuple[] = focus?.length ? focus : markers.map((mk) => [mk.lat, mk.lng] as L.LatLngTuple);
    if (!pts.length) return;
    if (pts.length === 1) m.setView(pts[0], Math.max(m.getZoom(), 11));
    else m.fitBounds(L.latLngBounds(pts), { padding: [28, 28], maxZoom: 13 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  return <div ref={box} className={`map dsp-map ${tall ? 'tall' : ''}`} role="application" aria-label={t('Карта')} />;
}
