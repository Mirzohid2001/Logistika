import { describe, expect, it } from 'vitest';
import type { Order, TrackPoint } from '../api/types';
import {
  appendLiveTrackPoint,
  isNewerPublicShare,
  mergeLiveFix,
  mergeLocationTracks,
  mergeOrderTrackingSnapshot,
} from './trackingUpdates';

const baseOrder = {
  id: 1,
  advertisement: {} as Order['advertisement'],
  driver: null,
  client: null,
  status: { id: 1, name: 'В пути', code: 'in_transit' as const },
  total_amount: '100',
  route_stops: [],
  created_at: '2026-01-01T00:00:00Z',
};

describe('mergeOrderTrackingSnapshot', () => {
  it('keeps newer WS location when REST is older', () => {
    const current = {
      ...baseOrder,
      current_location_lat: '41.4',
      current_location_lng: '69.3',
      driver_last_seen_at: '2026-01-01T12:00:10Z',
      estimated_eta_minutes: 5,
    } as Order;
    const incoming = {
      ...baseOrder,
      current_location_lat: '41.1',
      current_location_lng: '69.1',
      driver_last_seen_at: '2026-01-01T12:00:00Z',
      estimated_eta_minutes: 20,
      status: { id: 1, name: 'В пути', code: 'in_transit' as const },
    } as Order;

    const merged = mergeOrderTrackingSnapshot(current, incoming);
    expect(merged.current_location_lat).toBe('41.4');
    expect(merged.estimated_eta_minutes).toBe(5);
    expect(merged.status.code).toBe('in_transit');
  });

  it('accepts newer REST snapshots', () => {
    const current = {
      ...baseOrder,
      current_location_lat: '41.1',
      driver_last_seen_at: '2026-01-01T12:00:00Z',
    } as Order;
    const incoming = {
      ...baseOrder,
      current_location_lat: '41.5',
      driver_last_seen_at: '2026-01-01T12:00:30Z',
    } as Order;
    expect(mergeOrderTrackingSnapshot(current, incoming).current_location_lat).toBe('41.5');
  });
});

describe('mergeLiveFix / tracks', () => {
  it('rejects older live fixes', () => {
    const prev = { lat: 1, lng: 2, at: '2026-01-01T12:00:10Z' };
    const older = { lat: 3, lng: 4, at: '2026-01-01T12:00:00Z' };
    expect(mergeLiveFix(prev, older)).toEqual(prev);
  });

  it('appends and merges track points newest-first', () => {
    const a: TrackPoint[] = [{ id: 1, lat: '41', lng: '69', timestamp: '2026-01-01T12:00:00Z' }];
    const withLive = appendLiveTrackPoint(a, { lat: 41.1, lng: 69.1, at: '2026-01-01T12:00:05Z' });
    expect(withLive[0].lat).toBe('41.1');
    const merged = mergeLocationTracks(withLive, [
      { id: 2, lat: '41.2', lng: '69.2', timestamp: '2026-01-01T12:00:10Z' },
    ]);
    expect(merged[0].lat).toBe('41.2');
    expect(merged).toHaveLength(3);
  });
});

describe('isNewerPublicShare', () => {
  it('rejects stale polls', () => {
    expect(
      isNewerPublicShare(
        { driver_last_seen_at: '2026-01-01T12:00:10Z', updated_at: '2026-01-01T12:00:10Z' },
        { driver_last_seen_at: '2026-01-01T12:00:00Z', updated_at: '2026-01-01T12:00:00Z' },
      ),
    ).toBe(false);
  });
});
