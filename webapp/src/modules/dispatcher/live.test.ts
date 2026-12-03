import { describe, expect, it } from 'vitest';
import { applyOrderPatches, applyPatches, type LocationPatch } from './live';
import type { DriverLocation, MapOrder } from './api';

describe('applyPatches', () => {
  it('updates driver location when patch is newer', () => {
    const drivers = [
      {
        driver: { id: 7 },
        location: { lat: 41, lng: 69 },
        driver_last_seen_at: '2026-01-01T12:00:00Z',
        location_updated_at: '2026-01-01T12:00:00Z',
      },
    ] as DriverLocation[];
    const patches = new Map<number, LocationPatch>([
      [7, { lat: 41.5, lng: 69.5, updated_at: '2026-01-01T12:00:10Z' }],
    ]);
    const next = applyPatches(drivers, patches);
    expect(next[0].location).toEqual({ lat: 41.5, lng: 69.5 });
  });

  it('keeps older WS-less REST data when patch is stale', () => {
    const drivers = [
      {
        driver: { id: 7 },
        location: { lat: 41.5, lng: 69.5 },
        driver_last_seen_at: '2026-01-01T12:00:20Z',
      },
    ] as DriverLocation[];
    const patches = new Map<number, LocationPatch>([
      [7, { lat: 41, lng: 69, updated_at: '2026-01-01T12:00:00Z' }],
    ]);
    expect(applyPatches(drivers, patches)[0].location).toEqual({ lat: 41.5, lng: 69.5 });
  });
});

describe('applyOrderPatches', () => {
  it('patches map orders by order id', () => {
    const orders = [
      {
        id: 3,
        current_location_lat: 41,
        current_location_lng: 69,
        driver_last_seen_at: '2026-01-01T12:00:00Z',
        status: { code: 'in_transit', name: 'В пути' },
      },
    ] as MapOrder[];
    const patches = new Map<number, LocationPatch>([
      [3, { lat: 42, lng: 70, updated_at: '2026-01-01T12:00:05Z', status_code: 'in_progress', estimated_eta_minutes: 9 }],
    ]);
    const next = applyOrderPatches(orders, patches);
    expect(next[0].current_location_lat).toBe(42);
    expect(next[0].estimated_eta_minutes).toBe(9);
    expect(next[0].status.code).toBe('in_progress');
  });
});
