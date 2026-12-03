import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../hooks/useTranslation';
import { authService } from '../services/authService';
import { toastService } from '../services/toastService';
import { getApiErrorMessage } from '../services/errorService';
import { Card } from '../components/Card';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { AppHeader } from '../components/AppHeader';
import { ScreenBackground } from '../components/ScreenBackground';
import { spacing, fontSize, fontWeight, borderRadius } from '../theme';
import type { AppColors } from '../theme/colors';
import { useThemedStyles } from '../theme/useThemedStyles';
import { useAppTheme } from '../theme/useAppTheme';
import {
  PASSWORD_MIN_LENGTH,
  PasswordFormErrors,
  PasswordFormField,
  mapSetPasswordError,
  validatePasswordForm,
} from '../utils/passwordForm';

/**
 * Set a password for phone + password sign-in (accounts created via Telegram have none)
 * or change the existing one. POST /auth/set-password/.
 */
const PasswordSettingsScreen = () => {
  const navigation = useNavigation();
  const { user, updateUser, refreshUser } = useAuth();
  const { t } = useTranslation();
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);

  // Unknown (older API) is treated as "has a password": the backend ignores
  // current_password when there is none, so asking for it is harmless.
  const hasPassword = user?.has_password !== false;

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<PasswordFormErrors>({});
  const [serverFieldMessage, setServerFieldMessage] = useState<{ field: PasswordFormField; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const clearFieldError = (field: PasswordFormField) => {
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
    setServerFieldMessage((prev) => (prev?.field === field ? null : prev));
  };

  const fieldError = (field: PasswordFormField): string | undefined => {
    if (serverFieldMessage?.field === field) {
      return serverFieldMessage.text;
    }
    const key = errors[field];
    return key ? t(key, { min: PASSWORD_MIN_LENGTH }) : undefined;
  };

  const handleSubmit = async () => {
    const nextErrors = validatePasswordForm({ hasPassword, currentPassword, newPassword, confirmPassword });
    setErrors(nextErrors);
    setServerFieldMessage(null);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    setSaving(true);
    try {
      await authService.setPassword({
        password: newPassword,
        current_password: hasPassword ? currentPassword : undefined,
      });
      if (user) {
        updateUser({ ...user, has_password: true });
      }
      void refreshUser({ force: true });
      toastService.success(hasPassword ? t('passwordSettings.changed') : t('passwordSettings.set'));
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      if (navigation.canGoBack()) {
        navigation.goBack();
      }
    } catch (error) {
      const mapped = mapSetPasswordError(error);
      if (mapped?.field) {
        setServerFieldMessage({ field: mapped.field, text: mapped.serverMessage || t(mapped.messageKey) });
      } else if (mapped) {
        toastService.error(t(mapped.messageKey));
      } else {
        toastService.error(getApiErrorMessage(error, t('passwordSettings.errors.saveFailed')));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScreenBackground>
      <AppHeader title={t('passwordSettings.title')} subtitle={t('passwordSettings.subtitle')} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Card variant="soft" style={styles.card}>
            <View style={styles.statusRow}>
              <View
                style={[
                  styles.statusIcon,
                  { backgroundColor: (hasPassword ? colors.success : colors.warning) + '22' },
                ]}>
                <MaterialIcons
                  name={hasPassword ? 'lock' : 'lock-open'}
                  size={20}
                  color={hasPassword ? colors.success : colors.warning}
                />
              </View>
              <View style={styles.statusBody}>
                <Text style={styles.statusTitle}>
                  {hasPassword ? t('passwordSettings.statusSet') : t('passwordSettings.statusNotSet')}
                </Text>
                <Text style={styles.statusHint}>
                  {hasPassword ? t('passwordSettings.changeHint') : t('passwordSettings.setHint')}
                </Text>
              </View>
            </View>
            {user?.phone ? (
              <Text style={styles.phoneHint}>{t('passwordSettings.loginWithPhone', { phone: user.phone })}</Text>
            ) : null}
          </Card>

          <Card variant="soft" style={styles.card}>
            {hasPassword ? (
              <Input
                label={t('passwordSettings.currentPassword')}
                value={currentPassword}
                onChangeText={(value) => {
                  setCurrentPassword(value);
                  clearFieldError('currentPassword');
                }}
                placeholder={t('passwordSettings.currentPasswordPlaceholder')}
                secureTextEntry
                autoCapitalize="none"
                error={fieldError('currentPassword')}
              />
            ) : null}
            <Input
              label={t('passwordSettings.newPassword')}
              value={newPassword}
              onChangeText={(value) => {
                setNewPassword(value);
                clearFieldError('newPassword');
              }}
              placeholder={t('auth.passwordMinPlaceholder')}
              secureTextEntry
              autoCapitalize="none"
              error={fieldError('newPassword')}
            />
            <Input
              label={t('passwordSettings.confirmPassword')}
              value={confirmPassword}
              onChangeText={(value) => {
                setConfirmPassword(value);
                clearFieldError('confirmPassword');
              }}
              placeholder={t('auth.enterPasswordAgain')}
              secureTextEntry
              autoCapitalize="none"
              error={fieldError('confirmPassword')}
            />
            <Text style={styles.rules}>{t('passwordSettings.rules', { min: PASSWORD_MIN_LENGTH })}</Text>
            <Button
              title={hasPassword ? t('passwordSettings.submitChange') : t('passwordSettings.submitSet')}
              onPress={handleSubmit}
              loading={saving}
              variant="primary"
              style={styles.submit}
            />
            {hasPassword ? (
              <Text style={styles.forgotHint}>{t('passwordSettings.forgotCurrentHint')}</Text>
            ) : null}
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenBackground>
  );
};

const createStyles = (colors: AppColors) =>
  StyleSheet.create({
    flex: {
      flex: 1,
    },
    content: {
      padding: spacing.lg,
      gap: spacing.md,
    },
    card: {
      padding: spacing.lg,
    },
    statusRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
    },
    statusIcon: {
      width: 36,
      height: 36,
      borderRadius: borderRadius.full,
      alignItems: 'center',
      justifyContent: 'center',
    },
    statusBody: {
      flex: 1,
    },
    statusTitle: {
      fontSize: fontSize.md,
      fontWeight: fontWeight.semibold,
      color: colors.text,
    },
    statusHint: {
      marginTop: spacing.xs,
      fontSize: fontSize.sm,
      color: colors.textSecondary,
      lineHeight: 18,
    },
    phoneHint: {
      marginTop: spacing.md,
      fontSize: fontSize.sm,
      color: colors.textSecondary,
    },
    rules: {
      marginTop: -spacing.sm,
      fontSize: fontSize.sm,
      color: colors.textSecondary,
      lineHeight: 18,
    },
    submit: {
      marginTop: spacing.lg,
    },
    forgotHint: {
      marginTop: spacing.md,
      fontSize: fontSize.sm,
      color: colors.textSecondary,
      lineHeight: 18,
      textAlign: 'center',
    },
  });

export default PasswordSettingsScreen;
