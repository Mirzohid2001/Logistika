import { lazy, Suspense } from 'react';

export interface Point {
  lat: number;
  lng: number;
}

export interface PointPickerProps {
  cityId: number | '';
  value: Point | null;
  onChange: (p: Point | null) => void;
  color: string;
}

// Leaflet is loaded on demand (see TrackMap).
const Impl = lazy(() => import('./PointPickerImpl'));

export default function PointPicker(props: PointPickerProps) {
  return (
    <Suspense fallback={<div className="point-picker"><div className="map small-map map-placeholder" /></div>}>
      <Impl {...props} />
    </Suspense>
  );
}
