import React from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import { useReportContent } from '../hooks/useReportContent';
import { useTranslation } from '../hooks/useTranslation';
import { spacing } from '../theme';
import { useAppTheme } from '../theme/useAppTheme';

interface ReportContentButtonProps {
  kind: 'review' | 'listing';
  targetId: number;
}

export const ReportContentButton = ({ kind, targetId }: ReportContentButtonProps) => {
  const { t } = useTranslation();
  const { colors } = useAppTheme();
  const report = useReportContent();
  return (
    <TouchableOpacity
      style={styles.button}
      accessibilityRole="button"
      onPress={() => report(kind, targetId)}>
      <MaterialIcons name="outlined-flag" size={18} color={colors.textSecondary} />
      <Text style={{ color: colors.textSecondary }}>{t('moderation.report')}</Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 44,
  },
});
