import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { AuthRoleSelector } from '../components/auth/AuthRoleSelector';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import RegisterScreen from '../screens/auth/RegisterScreen';

const mockSendSMSCode = jest.fn();
const mockRegister = jest.fn();
const mockRegisterUsername = jest.fn();
let mockPasswordRegistration = false;
let mockUsernameRegistration = false;
let mockTelegramAvailable = false;

jest.mock('../config/auth', () => ({
  get TELEGRAM_MOBILE_AUTH_ENABLED() {
    return mockTelegramAvailable;
  },
}));

jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({}) }));
jest.mock('../components/auth/AuthLayout', () => ({
  AuthLayout: ({ children }: { children: React.ReactNode }) => children,
  AuthFooter: () => null,
}));
jest.mock('../components/auth/AuthRoleSelector', () => ({ AuthRoleSelector: () => null }));
jest.mock('../components/Button', () => ({ Button: () => null }));
jest.mock('../components/Input', () => ({ Input: () => null }));
jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ register: mockRegister, registerUsername: mockRegisterUsername }),
}));
jest.mock('../hooks/useAuthMethods', () => ({
  useAuthMethods: () => ({
    password_registration: mockPasswordRegistration,
    username_registration: mockUsernameRegistration,
  }),
}));
jest.mock('../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../services/authService', () => ({
  authService: { sendSMSCode: (...args: unknown[]) => mockSendSMSCode(...args) },
}));
jest.mock('../services/errorService', () => ({
  errorService: {
    parseError: (error: unknown) => error,
    getUserFriendlyMessage: (error: unknown) => String(error),
  },
}));
jest.mock('../services/toastService', () => ({
  toastService: { success: jest.fn(), error: jest.fn() },
}));
jest.mock('../theme/useAppTheme', () => ({ useAppTheme: () => ({ colors: {} }) }));

describe('password registration', () => {
  let screen: TestRenderer.ReactTestRenderer;

  const button = (title: string) =>
    screen.root.findAllByType(Button).find(element => element.props.title === title);
  const input = (label: string) =>
    screen.root.findAllByType(Input).find(element => element.props.label === label);
  const fill = (label: string, value: string) => {
    const field = input(label);
    if (!field) {
      throw new Error(`Missing input ${label}`);
    }
    act(() => field.props.onChangeText(value));
  };

  const openRegistration = () => {
    act(() => {
      screen = TestRenderer.create(<RegisterScreen />);
    });
  };

  beforeEach(() => {
    mockPasswordRegistration = false;
    mockUsernameRegistration = false;
    mockTelegramAvailable = false;
    mockSendSMSCode.mockReset().mockResolvedValue({ message: 'Code sent' });
    mockRegister.mockReset().mockResolvedValue(undefined);
    mockRegisterUsername.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    act(() => screen.unmount());
  });

  it('keeps Telegram primary on Android even when the server advertises username signup', () => {
    mockTelegramAvailable = true;
    mockUsernameRegistration = true;
    openRegistration();
    expect(button('auth.telegramRegister')).toBeDefined();
    expect(button('auth.passwordRegisterAction')).toBeUndefined();
    expect(input('auth.username')).toBeUndefined();
  });

  it('never offers Telegram or an unusable signup form on iOS while SMS is disabled', () => {
    openRegistration();
    expect(button('auth.telegramRegister')).toBeUndefined();
    expect(button('auth.sendSMS')).toBeUndefined();
    expect(input('auth.username')).toBeUndefined();
  });

  it.each([
    { isDriver: false, companyInn: '123456789' },
    { isDriver: true, companyInn: undefined },
  ])('creates a username account on iOS without phone or SMS (driver: $isDriver)', async ({isDriver, companyInn}) => {
    mockUsernameRegistration = true;
    openRegistration();
    act(() => screen.root.findByType(AuthRoleSelector).props.onChange(isDriver));
    if (companyInn) {fill('auth.companyInn', companyInn);}
    expect(input('auth.phone')).toBeUndefined();
    expect(button('auth.sendSMS')).toBeUndefined();
    expect(button('auth.telegramRegister')).toBeUndefined();

    fill('auth.username', ' Driver.FIRST ');
    fill('profile.firstName', ' Test ');
    fill('profile.lastName', ' Driver ');
    fill('auth.password', 'Secure-pass-2026');
    fill('auth.passwordConfirm', 'Secure-pass-2026');
    await act(async () => button('auth.register')!.props.onPress());

    expect(mockRegisterUsername).toHaveBeenCalledTimes(1);
    expect(mockRegisterUsername).toHaveBeenCalledWith({
      username: 'driver.first',
      password: 'Secure-pass-2026',
      password_confirm: 'Secure-pass-2026',
      first_name: 'Test',
      last_name: 'Driver',
      is_driver: isDriver,
      company_inn: companyInn,
    });
    expect(mockRegister).not.toHaveBeenCalled();
    expect(mockSendSMSCode).not.toHaveBeenCalled();
  });

  it('lets iOS users choose SMS signup if enabled and switch back to username signup', () => {
    mockUsernameRegistration = true;
    mockPasswordRegistration = true;
    openRegistration();
    expect(input('auth.username')).toBeDefined();
    act(() => button('auth.passwordRegisterAction')!.props.onPress());
    expect(input('auth.phone')).toBeDefined();
    act(() => button('auth.usernameRegisterAction')!.props.onPress());
    expect(input('auth.username')).toBeDefined();
    expect(input('auth.phone')).toBeUndefined();
  });

  it('shows inline username format and duplicate errors without activating an account', async () => {
    mockUsernameRegistration = true;
    openRegistration();
    act(() => screen.root.findByType(AuthRoleSelector).props.onChange(true));
    fill('auth.username', '1wrong');
    fill('profile.firstName', 'Test');
    fill('profile.lastName', 'Driver');
    fill('auth.password', 'Secure-pass-2026');
    fill('auth.passwordConfirm', 'Secure-pass-2026');
    await act(async () => button('auth.register')!.props.onPress());
    expect(input('auth.username')?.props.error).toBe('auth.usernameFormat');
    expect(mockRegisterUsername).not.toHaveBeenCalled();

    fill('auth.username', 'valid.driver');
    mockRegisterUsername.mockRejectedValueOnce({
      response: {data: {code: 'username_already_registered'}},
    });
    await act(async () => button('auth.register')!.props.onPress());
    expect(input('auth.username')?.props.error).toBe('auth.usernameAlreadyRegistered');
  });

  it.each([
    { isDriver: false, companyInn: '123456789' },
    { isDriver: true, companyInn: undefined },
  ])('registers a marketplace account with SMS proof (driver: $isDriver)', async ({ isDriver, companyInn }) => {
    mockPasswordRegistration = true;
    openRegistration();
    act(() => screen.root.findByType(AuthRoleSelector).props.onChange(isDriver));
    if (companyInn) {
      fill('auth.companyInn', companyInn);
    }

    expect(button('auth.telegramRegister')).toBeUndefined();
    fill('auth.phone', '+998901234567');
    await act(async () => button('auth.sendSMS')!.props.onPress());
    expect(mockSendSMSCode).toHaveBeenCalledWith(expect.stringMatching(/^\+?998901234567$/), 'register');

    fill('auth.smsCode', '123456');
    fill('profile.firstName', 'Test');
    fill('profile.lastName', 'User');
    fill('auth.password', 'Secure-pass-2026');
    fill('auth.passwordConfirm', 'Secure-pass-2026');
    await act(async () => button('auth.passwordRegisterAction')!.props.onPress());

    expect(mockRegister).toHaveBeenCalledTimes(1);
    expect(mockRegister).toHaveBeenCalledWith({
      phone: expect.stringMatching(/^\+?998901234567$/),
      first_name: 'Test',
      last_name: 'User',
      password: 'Secure-pass-2026',
      password_confirm: 'Secure-pass-2026',
      is_driver: isDriver,
      company_inn: companyInn,
      sms_code: '123456',
    });
  });
});
