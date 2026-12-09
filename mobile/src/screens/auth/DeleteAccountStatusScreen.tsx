import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { AppHeader } from '../../components/AppHeader';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ScreenBackground } from '../../components/ScreenBackground';
import { useTranslation } from '../../hooks/useTranslation';
import { checkDeletionReceipt, clearDeletionReceipt, readDeletionReceipt } from '../../services/accountDeletionReceipt';
import { fontSize, spacing } from '../../theme';
import { useThemedStyles, type AppColors } from '../../theme/useThemedStyles';

type ReceiptStatus = 'pending' | 'completed' | 'unavailable' | 'error';

const DeleteAccountStatusScreen = () => {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const [status, setStatus] = useState<ReceiptStatus | null>(null);
  const [checking, setChecking] = useState(true);

  const check = useCallback(async () => {
    setChecking(true);
    try {
      const receipt = await readDeletionReceipt();
      if (!receipt) {
        setStatus('unavailable');
      } else {
        setStatus(await checkDeletionReceipt(receipt));
      }
    } catch (failure) {
      const code = (failure as { response?: { status?: number } })?.response?.status;
      if (code === 404) {
        setStatus('unavailable');
        await clearDeletionReceipt().catch(() => {});
      } else {
        setStatus('error');
      }
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  return (
    <ScreenBackground>
      <ScrollView contentContainerStyle={styles.content}>
        <AppHeader title={t('accountDeletion.checkStatus')} showBack />
        <Card style={styles.card}>
          <Text style={styles.text} accessibilityLiveRegion="polite">
            {t(status ? `accountDeletion.receiptStatus.${status}` : 'accountDeletion.checkingReceipt')}
          </Text>
          {status === 'pending' && (
            <Text style={styles.secondary}>{t('accountDeletion.pendingTiming')}</Text>
          )}
          <Button
            title={t('accountDeletion.checkAgain')}
            variant="outline"
            onPress={() => void check()}
            loading={checking}
          />
        </Card>
      </ScrollView>
    </ScreenBackground>
  );
};

const createStyles = (colors: AppColors) => StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md },
  card: { gap: spacing.md },
  text: { color: colors.text, fontSize: fontSize.md, lineHeight: 22 },
  secondary: { color: colors.textSecondary, fontSize: fontSize.sm, lineHeight: 21 },
});

export default DeleteAccountStatusScreen;
