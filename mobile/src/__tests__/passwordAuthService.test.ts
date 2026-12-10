import { authService } from '../services/authService';
import { isValidUsername, parsePasswordLoginIdentifier } from '../utils/username';

const mockPost = jest.fn();

jest.mock('../services/api', () => ({
  apiService: { post: (...args: unknown[]) => mockPost(...args) },
}));
jest.mock('../services/deviceService', () => ({
  deviceService: { getDeviceId: jest.fn().mockResolvedValue('test-device') },
}));

describe('password API credentials', () => {
  beforeEach(() => {
    mockPost.mockReset().mockResolvedValue({ user: { id: 42 } });
    jest.spyOn(authService, 'saveTokens').mockResolvedValue(undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it('registers with the username endpoint and no phone or SMS fields', async () => {
    await authService.registerUsername({
      username: ' Driver.TEST ',
      password: 'Secure-password',
      password_confirm: 'Secure-password',
      first_name: 'Test',
      last_name: 'Driver',
      is_driver: true,
    });
    expect(mockPost).toHaveBeenCalledWith('/auth/register-username/', {
      username: 'driver.test',
      password: 'Secure-password',
      password_confirm: 'Secure-password',
      first_name: 'Test',
      last_name: 'Driver',
      is_driver: true,
      device_id: 'test-device',
    });
  });

  it('keeps existing phone login payloads and sends username credentials separately', async () => {
    await authService.login('+998 90 123 45 67', 'Secret-password');
    await authService.login({ username: ' Driver.TEST ' }, 'Secret-password');
    expect(mockPost).toHaveBeenNthCalledWith(1, '/auth/login/', {
      phone: '998901234567', password: 'Secret-password', device_id: 'test-device',
    });
    expect(mockPost).toHaveBeenNthCalledWith(2, '/auth/login/', {
      username: 'driver.test', password: 'Secret-password', device_id: 'test-device',
    });
  });

  it('applies the username boundaries and distinguishes names from numbers', () => {
    expect(isValidUsername(' A._- ')).toBe(true);
    expect(isValidUsername('a'.repeat(24))).toBe(true);
    for (const rejected of ['1234', 'AbC', 'a'.repeat(25), 'a+bc', 'a bc', 'Водитель']) {
      expect(isValidUsername(rejected)).toBe(false);
    }
    expect(parsePasswordLoginIdentifier('driver998901234567')).toEqual({ username: 'driver998901234567' });
    expect(parsePasswordLoginIdentifier('+997901234567')).toBeNull();
  });
});
