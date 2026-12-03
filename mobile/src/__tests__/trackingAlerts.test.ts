import { Vibration } from 'react-native';
import {
  handleStopAlertEvent,
  handleTrackingAlertEvent,
  isHighPriorityNotificationType,
} from '../utils/trackingAlerts';
import { toastService } from '../services/toastService';

jest.mock('react-native', () => ({
  Vibration: { vibrate: jest.fn() },
}));

describe('trackingAlerts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(toastService, 'error').mockImplementation(() => undefined);
    jest.spyOn(toastService, 'info').mockImplementation(() => undefined);
  });

  it('identifies high priority notification types', () => {
    expect(isHighPriorityNotificationType('stop_alert')).toBe(true);
    expect(isHighPriorityNotificationType('route_deviation')).toBe(true);
    expect(isHighPriorityNotificationType('geofence_event')).toBe(true);
    expect(isHighPriorityNotificationType('order_completed')).toBe(false);
  });

  it('shows critical stop alert with stronger vibration', () => {
    handleStopAlertEvent({
      type: 'stop_alert',
      order_id: 12,
      level: 'critical',
      message: '15 daqiqadan beri turibdi',
    });

    expect(Vibration.vibrate).toHaveBeenCalledWith([0, 350, 150, 350]);
    expect(toastService.error).toHaveBeenCalledWith('15 daqiqadan beri turibdi');
  });

  it('shows warning stop alert with short vibration', () => {
    handleStopAlertEvent({
      type: 'stop_alert',
      order_id: 7,
      level: 'warning',
      message: '5 daqiqadan beri turibdi',
    });

    expect(Vibration.vibrate).toHaveBeenCalledWith(250);
    expect(toastService.info).toHaveBeenCalledWith('5 daqiqadan beri turibdi');
  });

  it('handles route_deviation and geofence for matching order', () => {
    expect(
      handleTrackingAlertEvent(
        { type: 'route_deviation', order_id: 9, distance_meters: 120 },
        { orderId: 9, deviationFallback: 'Route off' },
      ),
    ).toBe(true);
    expect(toastService.info).toHaveBeenCalledWith('Route off');

    expect(
      handleTrackingAlertEvent(
        { type: 'geofence_event', order_id: 9, message: 'Pickup enter' },
        { orderId: 9 },
      ),
    ).toBe(true);
    expect(toastService.info).toHaveBeenCalledWith('Pickup enter');
  });

  it('ignores tracking alerts for other orders', () => {
    expect(
      handleTrackingAlertEvent(
        { type: 'stop_alert', order_id: 2, message: 'x' },
        { orderId: 1 },
      ),
    ).toBe(false);
    expect(toastService.info).not.toHaveBeenCalled();
    expect(toastService.error).not.toHaveBeenCalled();
  });
});
