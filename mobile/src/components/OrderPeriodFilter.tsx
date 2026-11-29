import React, { useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import DateTimePicker, {
  DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { useTranslation } from '../hooks/useTranslation';
import { spacing, borderRadius, fontSize, fontWeight } from '../theme';
import type { AppColors } from '../theme/colors';
import { useAppTheme } from '../theme/useAppTheme';
import { useThemedStyles } from '../theme/useThemedStyles';
import {
  detectPeriodPreset,
  formatYmd,
  parseYmd,
  rangeForPreset,
  type OrderPeriodPreset,
} from '../utils/orderPeriod';

type Props = {
  dateFrom?: string;
  dateTo?: string;
  onChange: (next: { dateFrom?: string; dateTo?: string }) => void;
};

export const OrderPeriodFilter: React.FC<Props> = ({ dateFrom, dateTo, onChange }) => {
  const { t, currentLanguage } = useTranslation();
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const [pickerField, setPickerField] = useState<'from' | 'to' | null>(null);
  const [pickerDate, setPickerDate] = useState(new Date());

  const activePreset = detectPeriodPreset(dateFrom, dateTo);
  const localeTag =
    currentLanguage === 'ru' ? 'ru-RU' : currentLanguage === 'en' ? 'en-US' : 'uz-UZ';

  const presets = useMemo(
    () =>
      [
        { id: 'all' as const, label: t('orders.periodAll') },
        { id: '7' as const, label: t('orders.period7d') },
        { id: '30' as const, label: t('orders.period30d') },
        { id: '90' as const, label: t('orders.period90d') },
        { id: 'custom' as const, label: t('orders.periodCustom') },
      ],
    [t]
  );

  const formatChipDate = (value?: string) => {
    const parsed = parseYmd(value);
    if (!parsed) {
      return '—';
    }
    return parsed.toLocaleDateString(localeTag, {
      day: 'numeric',
      month: 'short',
    });
  };

  const applyPreset = (preset: OrderPeriodPreset) => {
    if (preset === 'custom') {
      const from = dateFrom || rangeForPreset('30').dateFrom;
      const to = dateTo || rangeForPreset('30').dateTo;
      onChange({ dateFrom: from, dateTo: to });
      return;
    }
    onChange(rangeForPreset(preset));
  };

  const openPicker = (field: 'from' | 'to') => {
    const current = field === 'from' ? dateFrom : dateTo;
    setPickerDate(parseYmd(current) || new Date());
    setPickerField(field);
  };

  const applyPickedDate = (value: Date) => {
    const ymd = formatYmd(value);
    if (pickerField === 'from') {
      const nextTo = dateTo && ymd > dateTo ? ymd : dateTo;
      onChange({ dateFrom: ymd, dateTo: nextTo });
    } else if (pickerField === 'to') {
      const nextFrom = dateFrom && ymd < dateFrom ? ymd : dateFrom;
      onChange({ dateFrom: nextFrom, dateTo: ymd });
    }
  };

  const handlePickerChange = (event: DateTimePickerEvent, selected?: Date) => {
    if (event.type === 'dismissed') {
      setPickerField(null);
      return;
    }
    const next = selected || pickerDate;
    setPickerDate(next);
    if (Platform.OS === 'android') {
      applyPickedDate(next);
      setPickerField(null);
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        {presets.map((preset) => {
          const selected = activePreset === preset.id;
          return (
            <TouchableOpacity
              key={preset.id}
              style={[styles.chip, selected && styles.chipActive]}
              onPress={() => applyPreset(preset.id)}
              accessibilityRole="button"
              accessibilityState={{ selected }}>
              <Text style={[styles.chipText, selected && styles.chipTextActive]}>
                {preset.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {activePreset === 'custom' ? (
        <View style={styles.customRow}>
          <TouchableOpacity
            style={styles.dateButton}
            onPress={() => openPicker('from')}
            accessibilityRole="button"
            accessibilityLabel={t('orders.dateFrom')}>
            <Text style={styles.dateLabel}>{t('orders.dateFrom')}</Text>
            <Text style={styles.dateValue}>{formatChipDate(dateFrom)}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.dateButton}
            onPress={() => openPicker('to')}
            accessibilityRole="button"
            accessibilityLabel={t('orders.dateTo')}>
            <Text style={styles.dateLabel}>{t('orders.dateTo')}</Text>
            <Text style={styles.dateValue}>{formatChipDate(dateTo)}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {pickerField && Platform.OS === 'android' ? (
        <DateTimePicker
          value={pickerDate}
          mode="date"
          display="default"
          onChange={handlePickerChange}
        />
      ) : null}

      {pickerField && Platform.OS === 'ios' ? (
        <Modal transparent animationType="fade" visible>
          <View style={styles.pickerOverlay}>
            <View style={styles.pickerCard}>
              <DateTimePicker
                value={pickerDate}
                mode="date"
                display="spinner"
                onChange={handlePickerChange}
                themeVariant="light"
              />
              <View style={styles.pickerActions}>
                <TouchableOpacity onPress={() => setPickerField(null)}>
                  <Text style={styles.pickerAction}>{t('common.cancel')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    applyPickedDate(pickerDate);
                    setPickerField(null);
                  }}>
                  <Text style={[styles.pickerAction, { color: colors.primary }]}>
                    {t('common.done')}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
};

const createStyles = (colors: AppColors) =>
  StyleSheet.create({
    wrap: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      paddingBottom: spacing.sm,
      backgroundColor: colors.backgroundSecondary,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderLight,
    },
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    chip: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: borderRadius.round,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.borderLight,
      minHeight: 36,
      justifyContent: 'center',
    },
    chipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    chipText: {
      fontSize: fontSize.sm,
      color: colors.textSecondary,
      fontWeight: fontWeight.semibold,
    },
    chipTextActive: {
      color: colors.textLight,
      fontWeight: fontWeight.bold,
    },
    customRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.sm,
    },
    dateButton: {
      flex: 1,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: borderRadius.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderLight,
    },
    dateLabel: {
      fontSize: fontSize.xs,
      color: colors.textTertiary,
      fontWeight: fontWeight.semibold,
      marginBottom: 2,
    },
    dateValue: {
      fontSize: fontSize.md,
      color: colors.text,
      fontWeight: fontWeight.bold,
    },
    pickerOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.35)',
      justifyContent: 'flex-end',
    },
    pickerCard: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: borderRadius.lg,
      borderTopRightRadius: borderRadius.lg,
      paddingBottom: spacing.xl,
    },
    pickerActions: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
    },
    pickerAction: {
      fontSize: fontSize.md,
      fontWeight: fontWeight.bold,
      color: colors.textSecondary,
    },
  });
