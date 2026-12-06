import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { AuthRoleSelector } from '../components/auth/AuthRoleSelector';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import RegisterScreen from '../screens/auth/RegisterScreen';

const mockSendSMSCode = jest.fn();
const mockRegister = jest.fn();
let mockPasswordRegistration = false;

jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({}) }));
jest.mock('../components/auth/AuthLayout', () => ({
  AuthLayout: ({ children }: { children: React.ReactNode }) => children,
  AuthFooter: () => null,
}));
jest.mock('../components/auth/AuthRoleSelector', () => ({ AuthRoleSelector: () => null }));
jest.mock('../components/Button', () => ({ Button: () => null }));
jest.mock('../components/Input', () => ({ Input: () => null }));
jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ register: mockRegister }) }));
jest.mock('../hooks/useAuthMethods', () => ({
  useAuthMethods: () => ({ password_registration: mockPasswordRegistration }),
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
  const fill = (label: string, value: string) => {
    const field = screen.root.findAllByType(Input).find(element => element.props.label === label);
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
    mockSendSMSCode.mockReset().mockResolvedValue({ message: 'Code sent' });
    mockRegister.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    act(() => screen.unmount());
  });

  it('keeps Telegram available when the server disables SMS signup', () => {
    openRegistration();
    expect(button('auth.telegramRegister')).toBeDefined();
    expect(button('auth.passwordRegisterAction')).toBeUndefined();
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

    act(() => button('auth.passwordRegisterAction')!.props.onPress());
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
