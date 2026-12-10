import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Alert } from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import { Card } from './Card';
import { Button } from './Button';
import { Input } from './Input';
import { ScreenBackground } from './ScreenBackground';
import { AppHeader } from './AppHeader';
import { spacing, borderRadius, fontSize, fontWeight } from '../theme';
import { useThemedStyles } from '../theme/useThemedStyles';
import type { AppColors } from '../theme/colors';
import { useAppTheme } from '../theme/useAppTheme';
import { useTranslation } from '../hooks/useTranslation';
import { getApiErrorMessage } from '../services/errorService';
import { shareCsv } from '../services/csvShareService';
import { buildCsv, buildExportFileName, extractExportRows, isValidExportDate } from '../utils/csvExport';

interface CsvExportPanelProps {
  /** Locale namespace with the export* strings: 'dispatcherLists' | 'updaterLists'. */
  copyNamespace: 'dispatcherLists' | 'updaterLists';
  /** File name prefix, e.g. 'dispatcher_assignments'. */
  filePrefix: string;
  /** Column order of the CSV (backend field names). */
  columns: string[];
  fetchRows: (params: { date_from?: string; date_to?: string }) => Promise<unknown>;
}

/**
 * Shared body of the dispatcher/updater export screens: optional date range,
 * fetch JSON rows, build a CSV on the device and open the share sheet.
 */
export const CsvExportPanel: React.FC<CsvExportPanelProps> = ({
  copyNamespace,
  filePrefix,
  columns,
  fetchRows,
}) => {
  const styles = useThemedStyles(createStyles);
  const { colors } = useAppTheme();
  const { t } = useTranslation();
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [exporting, setExporting] = useState(false);
  const k = (key: string) => `${copyNamespace}.${key}`;

  const dateFromInvalid = !isValidExportDate(dateFrom);
  const dateToInvalid = !isValidExportDate(dateTo);

  const handleExport = async () => {
    if (dateFromInvalid || dateToInvalid) {
      Alert.alert(t('common.error'), t('exportCsv.invalidDate'));
      return;
    }
    const from = dateFrom.trim();
    const to = dateTo.trim();
    if (from && to && from > to) {
      Alert.alert(t('common.error'), t('exportCsv.invalidRange'));
      return;
    }

    setExporting(true);
    try {
      const response = await fetchRows({ date_from: from || undefined, date_to: to || undefined });
      const rows = extractExportRows(response);
      if (rows.length === 0) {
        Alert.alert(t('exportCsv.emptyTitle'), t('exportCsv.emptyMessage'));
        return;
      }
      const headers = Object.fromEntries(
        columns.map((column) => [column, t(`exportCsv.columns.${column}`, { defaultValue: column })]),
      );
      const extraColumns = Object.keys(rows[0]).filter((key) => !columns.includes(key));
      const csv = buildCsv(rows, { columns: [...columns, ...extraColumns], headers, bom: true });
      await shareCsv({ csv, fileName: buildExportFileName(filePrefix) });
    } catch (error) {
      Alert.alert(t('common.error'), getApiErrorMessage(error, t(k('exportError'))));
    } finally {
      setExporting(false);
    }
  };

  return (
    <ScreenBackground>
      <AppHeader title={t('dispatcherOps.openExport')} subtitle={t('exportCsv.subtitle')} />
      <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Card style={styles.card}>
          <Text style={styles.cardTitle}>{t(k('exportDateRangeOptional'))}</Text>
          <Input
            label={t(k('exportDateFromLabel'))}
            value={dateFrom}
            onChangeText={setDateFrom}
            placeholder="2026-01-01"
            autoCapitalize="none"
            error={dateFromInvalid ? t('exportCsv.invalidDate') : undefined}
          />
          <Input
            label={t(k('exportDateToLabel'))}
            value={dateTo}
            onChangeText={setDateTo}
            placeholder="2026-02-11"
            autoCapitalize="none"
            error={dateToInvalid ? t('exportCsv.invalidDate') : undefined}
          />
        </Card>

        <Card variant="soft" style={styles.infoCard}>
          <MaterialIcons name="info" size={24} color={colors.primary} />
          <View style={styles.infoBody}>
            <Text style={styles.infoText}>{t(k('exportInfoText'))}</Text>
            <Text style={[styles.infoText, styles.infoNote]}>{t('exportCsv.excelNote')}</Text>
          </View>
        </Card>

        <Button
          title={t(k('exportButton'), { format: 'CSV' })}
          onPress={handleExport}
          loading={exporting}
          variant="primary"
          style={styles.exportButton}
        />
      </ScrollView>
    </ScreenBackground>
  );
};

const createStyles = (colors: AppColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
    },
    content: {
      padding: spacing.lg,
    },
    card: {
      marginBottom: spacing.lg,
    },
    cardTitle: {
      fontSize: fontSize.lg,
      fontWeight: fontWeight.bold,
      color: colors.text,
      marginBottom: spacing.lg,
    },
    infoCard: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
      marginBottom: spacing.lg,
      padding: spacing.lg,
      backgroundColor: colors.primaryGlow,
      borderRadius: borderRadius.lg,
    },
    infoBody: {
      flex: 1,
    },
    infoText: {
      fontSize: fontSize.md,
      color: colors.text,
      lineHeight: 20,
    },
    infoNote: {
      marginTop: spacing.sm,
      color: colors.textSecondary,
    },
    exportButton: {
      marginTop: spacing.sm,
    },
  });
