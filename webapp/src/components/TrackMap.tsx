import { lazy, Suspense } from 'react';
import type { LiveFix, Order } from '../api/types';

// Leaflet is ~150 KB: load it only when a map is actually on screen.
const Impl = lazy(() => import('./TrackMapImpl'));

export default function TrackMap(props: { order: Order; live: boolean; liveFix?: LiveFix | null }) {
  return (
    <Suspense fallback={<div className="card map-card"><div className="map map-placeholder" /></div>}>
      <Impl {...props} />
    </Suspense>
  );
}
