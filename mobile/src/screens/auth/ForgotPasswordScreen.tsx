import React, {useState} from 'react';
import {Linking, StyleSheet, Text} from 'react-native';
import {useNavigation, useRoute} from '@react-navigation/native';
import {useTranslation} from '../../hooks/useTranslation';
import {Button} from '../../components/Button';
import {Input} from '../../components/Input';
import {AuthLayout} from '../../components/auth/AuthLayout';
import {authService} from '../../services/authService';
import {errorService} from '../../services/errorService';
import {toastService} from '../../services/toastService';
import {spacing} from '../../theme';
import {useAppTheme} from '../../theme/useAppTheme';
import {useAuthMethods} from '../../hooks/useAuthMethods';
import {getLoginEntryPoints} from '../../utils/authMethods';
import {TELEGRAM_MOBILE_AUTH_ENABLED} from '../../config/auth';
import {isValidUzPhone} from '../../utils/phone';
import {PASSWORD_MIN_LENGTH, PasswordFormErrors, validatePasswordForm} from '../../utils/passwordForm';

/**
 * SMS password reset. Only offered when the server enables it
 * (GET /auth/methods/ -> password_reset_sms); otherwise explains the
 * Telegram -> Profile -> Password route, also for old deep links.
 */
const ForgotPasswordScreen = () => {
  const navigation = useNavigation();
  const route = useRoute();
  const {t} = useTranslation();
  const {colors} = useAppTheme();
  const authMethods = useAuthMethods();
  const {showForgotPassword} = getLoginEntryPoints(authMethods, TELEGRAM_MOBILE_AUTH_ENABLED);
  const usernameAccount = !TELEGRAM_MOBILE_AUTH_ENABLED &&
    (route.params as {usernameAccount?: boolean} | undefined)?.usernameAccount === true;

  const [phone, setPhone] = useState('');
  const [smsCode, setSmsCode] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<PasswordFormErrors>({});

  const goToLogin = () => (navigation as any).navigate('Login');
  const openSupport = () => {
    void Linking.openURL('https://logivo.uz/support/').catch(() => {
      toastService.error(t('authLayout.linkOpenFailed'));
    });
  };

  if (usernameAccount || !showForgotPassword) {
    return (
      <AuthLayout
        title={t('auth.passwordResetDisabledSubtitle')}
        subtitle={t(TELEGRAM_MOBILE_AUTH_ENABLED ? 'auth.telegramLoginSubtitle' : 'auth.passwordHelpSubtitle')}>
        <Text style={[styles.body, {color: colors.textSecondary}]}>
          {t(TELEGRAM_MOBILE_AUTH_ENABLED
            ? 'auth.passwordResetDisabledBody'
            : usernameAccount ? 'auth.usernameRecoveryBody' : 'auth.smsResetUnavailable')}
        </Text>
        {TELEGRAM_MOBILE_AUTH_ENABLED && (
          <Button
            title={t('auth.telegramLogin')}
            onPress={goToLogin}
            variant="primary"
            style={styles.primaryButton}
          />
        )}
        {!TELEGRAM_MOBILE_AUTH_ENABLED && (
          <Button
            title={t('authLayout.support')}
            onPress={openSupport}
            variant="primary"
            style={styles.primaryButton}
          />
        )}
        <Button
          title={t('auth.backToLogin')}
          onPress={goToLogin}
          variant="outline"
          style={styles.secondaryButton}
        />
      </AuthLayout>
    );
  }

  const handleSendCode = async () => {
    if (!isValidUzPhone(phone)) {
      toastService.error(t('auth.invalidPhone'));
      return;
    }
    setSendingCode(true);
    try {
      await authService.sendSMSCode(phone, 'reset_password');
      setCodeSent(true);
      toastService.success(t('auth.smsSent'));
    } catch (error: any) {
      const appError = errorService.parseError(error);
      toastService.error(errorService.getUserFriendlyMessage(appError) || t('auth.smsSendError'));
    } finally {
      setSendingCode(false);
    }
  };

  const handleReset = async () => {
    if (!isValidUzPhone(phone)) {
      toastService.error(t('auth.invalidPhone'));
      return;
    }
    if (!smsCode.trim()) {
      toastService.error(t('auth.enterPhoneAndCode'));
      return;
    }
    const nextErrors = validatePasswordForm({
      hasPassword: false,
      currentPassword: '',
      newPassword: password,
      confirmPassword: passwordConfirm,
    });
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    setLoading(true);
    try {
      await authService.resetPassword({
        phone,
        new_password: password,
        new_password_confirm: passwordConfirm,
        sms_code: smsCode.trim(),
      });
      toastService.success(t('auth.resetPasswordSuccess'));
      goToLogin();
    } catch (error: any) {
      toastService.error(errorService.getUserFriendlyMessage(errorService.parseError(error)));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout title={t('auth.resetPasswordTitle')} subtitle={t('auth.resetPasswordSubtitle')}>
      <Input
        label={t('auth.phone')}
        value={phone}
        onChangeText={setPhone}
        placeholder="+998901234567"
        keyboardType="phone-pad"
        autoCapitalize="none"
        editable={!codeSent}
      />
      <Button
        title={codeSent ? t('auth.resendSmsCode') : t('auth.sendSMS')}
        onPress={handleSendCode}
        loading={sendingCode}
        disabled={loading}
        variant="outline"
        size="sm"
        style={styles.sendCodeButton}
      />
      {codeSent ? (
        <>
          <Input
            label={t('auth.smsCode')}
            value={smsCode}
            onChangeText={setSmsCode}
            placeholder="123456"
            keyboardType="number-pad"
            maxLength={6}
            autoCapitalize="none"
          />
          <Input
            label={t('passwordSettings.newPassword')}
            value={password}
            onChangeText={(value) => {
              setPassword(value);
              setErrors((prev) => ({...prev, newPassword: undefined}));
            }}
            placeholder={t('auth.passwordMinPlaceholder')}
            secureTextEntry
            autoCapitalize="none"
            error={errors.newPassword ? t(errors.newPassword, {min: PASSWORD_MIN_LENGTH}) : undefined}
          />
          <Input
            label={t('auth.passwordConfirm')}
            value={passwordConfirm}
            onChangeText={(value) => {
              setPasswordConfirm(value);
              setErrors((prev) => ({...prev, confirmPassword: undefined}));
            }}
            placeholder={t('auth.enterPasswordAgain')}
            secureTextEntry
            autoCapitalize="none"
            error={errors.confirmPassword ? t(errors.confirmPassword) : undefined}
          />
          <Button
            title={t('auth.resetPasswordAction')}
            onPress={handleReset}
            loading={loading}
            disabled={sendingCode}
            variant="primary"
            style={styles.primaryButton}
          />
        </>
      ) : null}
      <Button
        title={t('auth.backToLogin')}
        onPress={goToLogin}
        variant="outline"
        style={styles.secondaryButton}
      />
    </AuthLayout>
  );
};

const styles = StyleSheet.create({
  body: {
    marginTop: spacing.sm,
    lineHeight: 22,
    textAlign: 'center',
  },
  sendCodeButton: {
    marginTop: -spacing.sm,
    marginBottom: spacing.lg,
  },
  primaryButton: {
    marginTop: spacing.xl,
  },
  secondaryButton: {
    marginTop: spacing.md,
  },
});

export default ForgotPasswordScreen;
