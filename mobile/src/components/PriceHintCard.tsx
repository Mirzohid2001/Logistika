import React from 'react';
import { View, Text, StyleSheet, ActivityIndicator, TouchableOpacity } from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import { useTranslation } from '../hooks/useTranslation';
import { spacing, borderRadius, fontSize, fontWeight } from '../theme';
import type { AppColors } from '../theme/colors';
import { useAppTheme } from '../theme/useAppTheme';
import { useThemedStyles } from '../theme/useThemedStyles';
import { PriceHint, formatPriceHint } from '../utils/priceHint';

interface PriceHintCardProps {
  hint: PriceHint | null;
  loading: boolean;
  /** Current value of the price field, to mark the hint as applied. */
  currentPrice?: string;
  onApply: (amount: number) => void;
}

/** Compact "typical price on this route" note under the ad price field. Renders nothing without data. */
export const PriceHintCard: React.FC<PriceHintCardProps> = ({ hint, loading, currentPrice, onApply }) => {
  const { t } = useTranslation();
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const display = formatPriceHint(hint);

  if (loading && !display) {
    return (
      <View style={[styles.card, styles.loadingRow]}>
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={styles.meta}>{t('advertisementsCreate.priceHint.loading')}</Text>
      </View>
    );
  }

  if (!display || !hint) {
    return null;
  }

  const applied = currentPrice !== undefined && Number(currentPrice) === display.suggested;
  const basisText =
    hint.basis === 'orders'
      ? t('advertisementsCreate.priceHint.basisOrders', { count: hint.count })
      : t('advertisementsCreate.priceHint.basisAds', { count: hint.count });

  return (
    <View style={styles.card} accessibilityRole="summary">
      <View style={styles.headerRow}>
        <MaterialIcons name="insights" size={18} color={colors.primary} />
        <Text style={styles.title}>{t('advertisementsCreate.priceHint.title')}</Text>
      </View>
      {display.range ? (
        <Text style={styles.range}>{display.range}</Text>
      ) : null}
      <Text style={styles.median}>
        {t('advertisementsCreate.priceHint.median', { value: display.median })}
      </Text>
      <Text style={styles.meta}>
        {basisText}
        {display.weightRange
          ? ` · ${t('advertisementsCreate.priceHint.weightRange', { range: display.weightRange })}`
          : ''}
      </Text>
      <TouchableOpacity
        style={[styles.applyButton, applied && styles.applyButtonDone]}
        onPress={() => onApply(display.suggested)}
        disabled={applied}
        accessibilityRole="button"
        accessibilityLabel={t('advertisementsCreate.priceHint.applyA11y', { value: display.median })}>
        <MaterialIcons
          name={applied ? 'check' : 'south-west'}
          size={16}
          color={applied ? colors.success : colors.primary}
        />
        <Text style={[styles.applyText, applied && styles.applyTextDone]}>
          {applied ? t('advertisementsCreate.priceHint.applied') : t('advertisementsCreate.priceHint.apply')}
        </Text>
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: AppColors) =>
  StyleSheet.create({
    card: {
      marginTop: -spacing.sm,
      marginBottom: spacing.lg,
      padding: spacing.md,
      borderRadius: borderRadius.lg,
      backgroundColor: colors.primaryGlow,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    loadingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    title: {
      fontSize: fontSize.sm,
      fontWeight: fontWeight.semibold,
      color: colors.textSecondary,
    },
    range: {
      marginTop: spacing.xs,
      fontSize: fontSize.lg,
      fontWeight: fontWeight.bold,
      color: colors.text,
    },
    median: {
      marginTop: 2,
      fontSize: fontSize.sm,
      color: colors.text,
    },
    meta: {
      marginTop: 2,
      fontSize: fontSize.xs,
      color: colors.textSecondary,
    },
    applyButton: {
      marginTop: spacing.sm,
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingVertical: spacing.xs,
      paddingHorizontal: spacing.md,
      borderRadius: borderRadius.full,
      borderWidth: 1,
      borderColor: colors.primary,
    },
    applyButtonDone: {
      borderColor: colors.success,
    },
    applyText: {
      fontSize: fontSize.sm,
      fontWeight: fontWeight.semibold,
      color: colors.primary,
    },
    applyTextDone: {
      color: colors.success,
    },
  });
