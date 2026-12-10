import React from 'react';
import { useNavigation } from '@react-navigation/native';
import { Button } from '../Button';
import { useTranslation } from '../../hooks/useTranslation';
import { navigateRoot } from '../../utils/navigationHelpers';

export const DeleteAccountLink = () => {
  const navigation = useNavigation();
  const { t } = useTranslation();
  return (
    <Button
      title={t('accountDeletion.title')}
      variant="outline"
      onPress={() => navigateRoot(navigation, 'DeleteAccount')}
    />
  );
};
