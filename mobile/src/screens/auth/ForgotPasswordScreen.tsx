import React from 'react';
import {StyleSheet, Text} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import {useTranslation} from '../../hooks/useTranslation';
import {Button} from '../../components/Button';
import {AuthLayout} from '../../components/auth/AuthLayout';
import {spacing} from '../../theme';
import {useAppTheme} from '../../theme/useAppTheme';

/**
 * Password reset is disabled under Telegram-only registration.
 * Keep the route for old deep links, but never show the legacy form.
 */
const ForgotPasswordScreen = () => {
  const navigation = useNavigation();
  const {t} = useTranslation();
  const {colors} = useAppTheme();

  return (
    <AuthLayout
      title={t('auth.passwordResetDisabledSubtitle')}
      subtitle={t('auth.telegramLoginSubtitle')}>
      <Text style={[styles.body, {color: colors.textSecondary}]}>
        {t('auth.passwordResetDisabledBody')}
      </Text>
      <Button
        title={t('auth.telegramLogin')}
        onPress={() => (navigation as any).navigate('Login')}
        variant="primary"
        style={styles.primaryButton}
      />
      <Button
        title={t('auth.backToLogin')}
        onPress={() => (navigation as any).navigate('Login')}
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
  primaryButton: {
    marginTop: spacing.xl,
  },
  secondaryButton: {
    marginTop: spacing.md,
  },
});

export default ForgotPasswordScreen;
