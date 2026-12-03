import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../components/ui', () => ({ toast: vi.fn() }));
vi.mock('../telegram', () => ({ haptic: vi.fn() }));

import { toast } from '../components/ui';
import { haptic } from '../telegram';
import { notifyTrackingAlert } from './trackingAlerts';

describe('notifyTrackingAlert', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('toasts stop_alert and route_deviation', () => {
    expect(notifyTrackingAlert({ type: 'stop_alert', order_id: 3, message: 'long stop' })).toBe(true);
    expect(toast).toHaveBeenCalledWith('long stop');
    expect(haptic).toHaveBeenCalledWith('error');

    expect(
      notifyTrackingAlert({ type: 'route_deviation', order_id: 3, distance_meters: 120.4 }),
    ).toBe(true);
    expect(toast).toHaveBeenCalled();
  });

  it('toasts geofence and ignores location_update', () => {
    expect(
      notifyTrackingAlert({
        type: 'geofence_event',
        order_id: 9,
        message: 'entered pickup',
      }),
    ).toBe(true);
    expect(toast).toHaveBeenCalledWith('entered pickup');
    expect(haptic).toHaveBeenCalledWith('success');

    expect(
      notifyTrackingAlert({ type: 'location_update', order_id: 1, lat: 1, lng: 2 }),
    ).toBe(false);
  });
});
