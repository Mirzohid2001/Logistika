import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/endpoints', () => ({
  Orders: {
    updateLocation: vi.fn(async () => ({})),
    list: vi.fn(async () => ({ results: [], next: null, count: 0 })),
    get: vi.fn(),
  },
}));

vi.mock('../telegram', () => ({
  enableClosingConfirmation: vi.fn(),
  disableClosingConfirmation: vi.fn(),
  disableVerticalSwipes: vi.fn(),
  enableVerticalSwipes: vi.fn(),
  requestTelegramLocation: vi.fn(async () => null),
}));

vi.mock('../nativeApp', () => ({
  maybeHandoffNativeOnBackground: vi.fn(),
  resetNativeHandoffMemory: vi.fn(),
}));

import { Orders } from '../api/endpoints';
import {
  getDriverLocationSnapshot,
  readPersistedSessionOrderId,
  resumeDriverLocationSessions,
  startDriverLocationSession,
  stopDriverLocationSession,
} from './driverLocationSession';

describe('driverLocationSession', () => {
  beforeEach(() => {
    localStorage.clear();
    stopDriverLocationSession();
    vi.mocked(Orders.updateLocation).mockClear();
    vi.mocked(Orders.list).mockReset();
    vi.mocked(Orders.get).mockReset();
    vi.stubGlobal('navigator', {
      ...navigator,
      geolocation: {
        watchPosition: vi.fn(() => 1),
        clearWatch: vi.fn(),
        getCurrentPosition: vi.fn((ok: PositionCallback) =>
          ok({
            coords: {
              latitude: 41.3,
              longitude: 69.2,
              accuracy: 10,
              altitude: null,
              altitudeAccuracy: null,
              heading: 90,
              speed: 5,
              toJSON() {
                return this;
              },
            },
            timestamp: Date.now(),
            toJSON() {
              return this;
            },
          } as GeolocationPosition),
        ),
      },
    });
  });

  afterEach(() => {
    stopDriverLocationSession();
    localStorage.clear();
  });

  it('persists active session and uploads a fix', async () => {
    startDriverLocationSession(42);
    expect(readPersistedSessionOrderId()).toBe(42);
    expect(getDriverLocationSnapshot().sharing).toBe(true);

    await vi.waitFor(() => {
      expect(Orders.updateLocation).toHaveBeenCalled();
    });
    const call = vi.mocked(Orders.updateLocation).mock.calls[0];
    expect(call[0]).toBe(42);
    expect(call[1]).toBeCloseTo(41.3);
    expect(call[2]).toBeCloseTo(69.2);
  });

  it('resumes from active moving order after reopen', async () => {
    vi.mocked(Orders.list).mockResolvedValue({
      results: [{ id: 77, status: { code: 'in_transit' } } as never],
      next: null,
      count: 1,
    });
    const id = await resumeDriverLocationSessions();
    expect(id).toBe(77);
    expect(readPersistedSessionOrderId()).toBe(77);
    stopDriverLocationSession();
  });

  it('prefers persisted order when multiple trips are moving', async () => {
    localStorage.setItem('lg.driver.loc.session', JSON.stringify({ orderId: 55 }));
    vi.mocked(Orders.list).mockResolvedValue({
      results: [
        { id: 11, status: { code: 'in_progress' } } as never,
        { id: 55, status: { code: 'in_transit' } } as never,
      ],
      next: null,
      count: 2,
    });
    const id = await resumeDriverLocationSessions();
    expect(id).toBe(55);
    stopDriverLocationSession();
  });

  it('clears persisted session when order is no longer moving', async () => {
    localStorage.setItem('lg.driver.loc.session', JSON.stringify({ orderId: 9 }));
    vi.mocked(Orders.list).mockResolvedValue({ results: [], next: null, count: 0 });
    vi.mocked(Orders.get).mockResolvedValue({ id: 9, status: { code: 'completed' } } as never);
    const id = await resumeDriverLocationSessions();
    expect(id).toBeNull();
    expect(readPersistedSessionOrderId()).toBeNull();
  });

  it('does not upload after session is stopped mid-flight', async () => {
    let releaseGps: ((pos: GeolocationPosition) => void) | null = null;
    const deferred = new Promise<GeolocationPosition>((resolve) => {
      releaseGps = resolve;
    });
    vi.stubGlobal('navigator', {
      ...navigator,
      geolocation: {
        watchPosition: vi.fn(() => 1),
        clearWatch: vi.fn(),
        getCurrentPosition: vi.fn((ok: PositionCallback, err?: PositionErrorCallback) => {
          void deferred.then(ok, () => err?.(new Error('gps') as unknown as GeolocationPositionError));
        }),
      },
    });

    startDriverLocationSession(42);
    expect(releaseGps).toBeTypeOf('function');
    // Stop before getCurrentPosition resolves.
    stopDriverLocationSession();
    releaseGps!({
      coords: {
        latitude: 41.3,
        longitude: 69.2,
        accuracy: 10,
        altitude: null,
        altitudeAccuracy: null,
        heading: 90,
        speed: 5,
        toJSON() {
          return this;
        },
      },
      timestamp: Date.now(),
      toJSON() {
        return this;
      },
    } as GeolocationPosition);

    await deferred;
    await Promise.resolve();
    await Promise.resolve();
    expect(Orders.updateLocation).not.toHaveBeenCalled();
  });
});
