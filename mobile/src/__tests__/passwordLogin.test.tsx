import React from 'react';
import { Linking, Text } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import ForgotPasswordScreen from '../screens/auth/ForgotPasswordScreen';
import LoginScreen from '../screens/auth/LoginScreen';

const mockLogin = jest.fn();
const mockNavigate = jest.fn();
let mockTelegramAvailable = false;
let mockSmsReset = false;
let mockUsernameAccount = false;

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: () => undefined,
  useNavigation: () => ({ navigate: mockNavigate }),
  useRoute: () => ({ params: { usernameAccount: mockUsernameAccount } }),
}));
jest.mock('react-native/Libraries/Settings/Settings', () => ({
  get: jest.fn(),
  set: jest.fn(),
}));
jest.mock('react-native/Libraries/Linking/Linking', () => ({
  addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  getInitialURL: jest.fn().mockResolvedValue(null),
  openURL: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../config/auth', () => ({
  get TELEGRAM_MOBILE_AUTH_ENABLED() { return mockTelegramAvailable; },
}));
jest.mock('../components/auth/AuthLayout', () => ({
  AuthLayout: ({ children }: { children: React.ReactNode }) => children,
  AuthFooter: () => null,
}));
jest.mock('../components/Button', () => ({ Button: () => null }));
jest.mock('../components/Input', () => ({ Input: () => null }));
jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ login: mockLogin }) }));
jest.mock('../hooks/useAuthMethods', () => ({
  useAuthMethods: () => ({
    ...jest.requireActual('../utils/authMethods').DEFAULT_AUTH_METHODS,
    password_reset_sms: mockSmsReset,
  }),
}));
jest.mock('../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../services/accountDeletionReceipt', () => ({
  readDeletionReceipt: jest.fn().mockResolvedValue(null),
}));
jest.mock('../services/authService', () => ({ authService: {} }));
jest.mock('../services/errorService', () => ({ errorService: {} }));
jest.mock('../services/toastService', () => ({ toastService: { error: jest.fn() } }));
jest.mock('../theme/useAppTheme', () => ({ useAppTheme: () => ({ colors: {} }) }));
jest.mock('../utils/navigationHelpers', () => ({ navigateRoot: jest.fn() }));

describe('iOS password sign-in', () => {
  let screen: TestRenderer.ReactTestRenderer;

  const button = (title: string) =>
    screen.root.findAllByType(Button).find(element => element.props.title === title);
  const input = (label: string) =>
    screen.root.findAllByType(Input).find(element => element.props.label === label);
  const fill = (label: string, value: string) => act(() => input(label)!.props.onChangeText(value));

  beforeEach(() => {
    mockTelegramAvailable = false;
    mockSmsReset = false;
    mockUsernameAccount = false;
    mockLogin.mockReset().mockResolvedValue(undefined);
    mockNavigate.mockReset();
    jest.mocked(Linking.openURL).mockClear();
  });

  afterEach(() => {
    act(() => screen?.unmount());
    jest.restoreAllMocks();
  });

  it.each([
    [' Driver-123 ', { username: 'driver-123' }],
    ['+998 90 123 45 67', '+998 90 123 45 67'],
  ])('routes %s to the correct credential without depending on signup availability', async (identifier, credentials) => {
    act(() => { screen = TestRenderer.create(<LoginScreen />); });
    expect(button('auth.telegramLogin')).toBeUndefined();
    fill('auth.usernameOrPhone', identifier);
    fill('auth.password', 'Secret-password');
    await act(async () => button('auth.login')!.props.onPress());
    expect(mockLogin).toHaveBeenCalledWith(credentials, 'Secret-password');
  });

  it('passes a known username to the support-oriented recovery flow', () => {
    mockSmsReset = true;
    act(() => { screen = TestRenderer.create(<LoginScreen />); });
    fill('auth.usernameOrPhone', 'driver-123');
    const forgot = screen.root.findAllByType(Text)
      .find(element => element.props.children === 'auth.forgotPassword');
    act(() => forgot!.props.onPress());
    expect(mockNavigate).toHaveBeenCalledWith('ForgotPassword', { usernameAccount: true });
  });

  it('provides a support button when username recovery cannot use SMS', () => {
    mockSmsReset = true;
    mockUsernameAccount = true;
    act(() => { screen = TestRenderer.create(<ForgotPasswordScreen />); });
    expect(input('auth.phone')).toBeUndefined();
    expect(button('auth.telegramLogin')).toBeUndefined();
    act(() => button('authLayout.support')!.props.onPress());
    expect(Linking.openURL).toHaveBeenCalledWith('https://logivo.uz/support/');
  });

  it('retains an SMS reset path for a phone account and Telegram sign-in on Android', () => {
    mockSmsReset = true;
    act(() => { screen = TestRenderer.create(<ForgotPasswordScreen />); });
    expect(input('auth.phone')).toBeDefined();
    expect(button('auth.sendSMS')).toBeDefined();

    mockTelegramAvailable = true;
    act(() => screen.update(<LoginScreen />));
    expect(button('auth.telegramLogin')).toBeDefined();
    expect(input('auth.phone')).toBeDefined();
    expect(input('auth.usernameOrPhone')).toBeUndefined();
  });
});
