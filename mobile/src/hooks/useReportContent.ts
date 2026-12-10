import { useRef } from 'react';
import { Alert } from 'react-native';
import { apiService } from '../services/api';
import { toastService } from '../services/toastService';
import { useTranslation } from './useTranslation';

type ContentKind = 'message' | 'review' | 'listing';

export const useReportContent = () => {
  const { t } = useTranslation();
  const pending = useRef(false);

  return (kind: ContentKind, targetId: number, { confirm = true } = {}) => {
    if (pending.current) {return;}
    const submit = async () => {
      if (pending.current) {return;}
      pending.current = true;
      try {
        await apiService.post('/moderation/reports/', { kind, target_id: targetId });
        toastService.success(t('moderation.reportSent'));
      } catch {
        toastService.error(t('moderation.reportError'));
      } finally {
        pending.current = false;
      }
    };
    if (!confirm) {
      void submit();
      return;
    }
    Alert.alert(t('moderation.report'), t('moderation.reportConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('moderation.report'), onPress: submit },
    ]);
  };
};
