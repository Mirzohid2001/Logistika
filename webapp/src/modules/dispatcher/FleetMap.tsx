import { lazy, Suspense } from 'react';

export interface FleetMarker {
  id: string;
  lat: number;
  lng: number;
  /** CSS tone class: accent (default) | success | warning | danger | muted */
  tone: string;
  label: string;
  selected?: boolean;
}

export interface FleetStop {
  lat: number;
  lng: number;
  pickup: boolean;
  label: string;
}

export interface FleetMapProps {
  markers: FleetMarker[];
  onSelect?: (id: string) => void;
  /** Planned route (dashed). */
  route?: [number, number][];
  /** Driven track (solid). */
  track?: [number, number][];
  stops?: FleetStop[];
  /** Points to fit when `fitKey` changes; defaults to all markers. */
  focus?: [number, number][];
  /** Change it to re-fit the view; leave undefined until data is loaded. */
  fitKey?: string | number;
  /** Called when the user drags the map (e.g. to switch off auto-follow). */
  onUserMove?: () => void;
  tall?: boolean;
}

// Leaflet is ~150 KB: keep it out of the dispatcher chunk until a map is on screen.
const Impl = lazy(() => import('./FleetMapImpl'));

export default function FleetMap(props: FleetMapProps) {
  return (
    <Suspense fallback={<div className={`map dsp-map map-placeholder ${props.tall ? 'tall' : ''}`} />}>
      <Impl {...props} />
    </Suspense>
  );
}
