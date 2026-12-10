import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../hooks/useTranslation';
import { apiService } from '../services/api';
import { saveDeletionReceipt } from '../services/accountDeletionReceipt';
import { getApiErrorMessage } from '../services/errorService';
import { AppHeader } from '../components/AppHeader';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Input } from '../components/Input';
import { ScreenBackground } from '../components/ScreenBackground';
import { spacing, fontSize, fontWeight } from '../theme';
import { useThemedStyles, type AppColors } from '../theme/useThemedStyles';

type DeletionStatus = {
  state: 'not_requested' | 'pending' | 'completed';
  account_removed: boolean;
  receipt?: string;
  blockers: ('active_orders' | 'financial_activity')[];
};

const ENDPOINT = '/auth/delete-account/';

const DeleteAccountScreen = () => {
  const { user, logout } = useAuth();
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const [password, setPassword] = useState('');
  const [deletion, setDeletion] = useState<DeletionStatus | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [hasReceipt, setHasReceipt] = useState(false);
  const [error, setError] = useState('');
  const requirePassword = user?.has_password !== false;
  const pending = deletion?.state === 'pending';

  useEffect(() => {
    let active = true;
    apiService.get<DeletionStatus>(ENDPOINT)
      .then(response => {
        if (active) {
          setDeletion(response);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const openLink = async (path: 'privacy' | 'support') => {
    try {
      await Linking.openURL(`https://logivo.uz/${path}/`);
    } catch {
      setError(t('accountDeletion.linkError'));
    }
  };

  const removeAccount = async () => {
    if (submitting) {return;}
    setSubmitting(true);
    setError('');
    try {
      const result = await apiService.post<DeletionStatus>(ENDPOINT, {
        confirm: true,
        ...(requirePassword ? { password } : {}),
      });
      setDeletion(result);
      setPassword('');
      let receiptSaved = false;
      if (result.receipt) {
        try {
          await saveDeletionReceipt(result.receipt);
          receiptSaved = true;
          setHasReceipt(true);
        } catch {
          setError(t('accountDeletion.receiptSaveError'));
        }
      }
      if (result.account_removed) {
        await logout();
        const message = result.state === 'completed'
          ? t('accountDeletion.completed')
          : [t('accountDeletion.finishing'), t(
            receiptSaved ? 'accountDeletion.receiptLink' : 'accountDeletion.receiptSaveError',
          )].join(' ');
        Alert.alert(t('accountDeletion.title'), message);
      }
    } catch (failure) {
      const code = (failure as { response?: { data?: { code?: string } } })?.response?.data?.code;
      const message = code === 'invalid_password'
        ? t('accountDeletion.invalidPassword')
        : getApiErrorMessage(failure, t('accountDeletion.requestError'));
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  const confirmDeletion = () => {
    Alert.alert(t('accountDeletion.confirmTitle'), t('accountDeletion.confirmMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('accountDeletion.confirmAction'),
        style: 'destructive',
        onPress: () => { void removeAccount(); },
      },
    ]);
  };

  return (
    <ScreenBackground>
      <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <AppHeader title={t('accountDeletion.title')} showBack />
          <Card style={styles.card}>
            <Text style={styles.description}>{t('accountDeletion.description')}</Text>
            <Text style={styles.secondary}>{t('accountDeletion.retention')}</Text>
            <Text style={styles.secondary}>{t('accountDeletion.standardTiming')}</Text>
            <Button title={t('accountDeletion.privacy')} variant="outline" onPress={() => void openLink('privacy')} />
          </Card>
          {pending && (
            <Card style={styles.card}>
              <Text style={styles.status} accessibilityLiveRegion="polite">{t('accountDeletion.pending')}</Text>
              {deletion.blockers.includes('active_orders') && (
                <Text style={styles.secondary}>{t('accountDeletion.activeOrders')}</Text>
              )}
              {deletion.blockers.includes('financial_activity') && (
                <Text style={styles.secondary}>{t('accountDeletion.finances')}</Text>
              )}
              <Text style={styles.secondary}>{t('accountDeletion.pendingTiming')}</Text>
              {hasReceipt && <Text style={styles.secondary}>{t('accountDeletion.receiptLink')}</Text>}
              <Button title={t('accountDeletion.support')} variant="outline" onPress={() => void openLink('support')} />
            </Card>
          )}
          <View style={styles.actions}>
            {requirePassword && (
              <Input
                label={t('accountDeletion.password')}
                value={password}
                onChangeText={setPassword}
                autoCapitalize="none"
                secureTextEntry
                textContentType="password"
              />
            )}
            {!!error && <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}
            <Button
              title={t(pending ? 'accountDeletion.retry' : 'accountDeletion.title')}
              variant="danger"
              disabled={requirePassword && !password}
              loading={submitting}
              onPress={confirmDeletion}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenBackground>
  );
};

const createStyles = (colors: AppColors) => StyleSheet.create({
  container: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  card: { gap: spacing.md },
  actions: { gap: spacing.md },
  description: { color: colors.text, fontSize: fontSize.md, lineHeight: 22 },
  secondary: { color: colors.textSecondary, fontSize: fontSize.sm, lineHeight: 21 },
  status: { color: colors.text, fontSize: fontSize.md, fontWeight: fontWeight.semibold },
  error: { color: colors.error, fontSize: fontSize.sm },
});

export default DeleteAccountScreen;
