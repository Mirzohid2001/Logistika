import { describe, expect, it } from 'vitest';
import type { Order } from '../api/types';
import { activeRouteStop, nearestProgressOnRoute, phaseLabel, plannedRoute, splitRouteByProgress, type LatLng } from './routeGeometry';

const route: LatLng[] = [[41.0, 69.0], [41.0, 69.1], [41.0, 69.2]];

describe('routeGeometry (mobile parity)', () => {
  it('splits the route at the driver into traveled and remaining', () => {
    const progress = nearestProgressOnRoute(route, [41.001, 69.15]);
    const { traveled, remaining } = splitRouteByProgress(route, progress);
    expect(traveled[0]).toEqual(route[0]);
    expect(remaining[remaining.length - 1]).toEqual(route[2]);
    expect(traveled[traveled.length - 1][1]).toBeCloseTo(69.15, 3);
    expect(remaining[0][1]).toBeCloseTo(69.15, 3);
  });

  it('keeps the whole route remaining before the driver moves', () => {
    expect(splitRouteByProgress(route, 0)).toEqual({ traveled: [], remaining: route });
  });

  it('prefers the road polyline, then stops', () => {
    const stops = [
      { sequence: 2, stop_type: 'delivery', address: 'B', lat: '39.6', lng: '66.9', status: 'pending' },
      { sequence: 1, stop_type: 'pickup', address: 'A', lat: '41.3', lng: '69.2', status: 'arrived' },
    ];
    const order = { status: { code: 'in_progress' }, route_stops: stops } as unknown as Order;
    expect(plannedRoute(order)).toEqual([[41.3, 69.2], [39.6, 66.9]]);
    expect(activeRouteStop(stops as Order['route_stops'])?.address).toBe('A');
    expect(phaseLabel(order)).toBe('На погрузке');
    const withRoad = { ...order, optimized_route_polyline: [{ lat: 1, lng: 2 }, { lat: 3, lng: 4 }] } as unknown as Order;
    expect(plannedRoute(withRoad)).toEqual([[1, 2], [3, 4]]);
  });
});
