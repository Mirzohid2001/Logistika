import React, { useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Image, TouchableOpacity, Alert } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { launchImageLibrary } from 'react-native-image-picker';
import { authService, VerificationDocumentPhoto } from '../services/authService';
import { useAuth } from '../context/AuthContext';
import { Card } from '../components/Card';
import { Button } from '../components/Button';
import { AppHeader } from '../components/AppHeader';
import { ScreenBackground } from '../components/ScreenBackground';
import { DriverVerificationBanner } from '../components/DriverVerificationBanner';
import { useTranslation } from '../hooks/useTranslation';
import { useAppTheme } from '../theme/useAppTheme';
import { spacing, borderRadius, fontSize, fontWeight } from '../theme';
import { getMediaUrl } from '../services/api';
import { getVerificationBannerPalette } from '../theme/bannerPalette';
import { getApiErrorText } from '../utils/apiErrorCode';

const MAX_PHOTOS_PER_UPLOAD = 5;
const MAX_ACCOUNT_PHOTOS = 10;
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const PHOTO_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const UploadDocumentsScreen = () => {
  const navigation = useNavigation();
  const { user, updateUser } = useAuth();
  const { t } = useTranslation();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [documents, setDocuments] = useState<VerificationDocumentPhoto[]>([]);
  const [pending, setPending] = useState<'pick' | 'upload' | null>(null);
  const operationInFlight = useRef(false);
  const existingDocuments: string[] = Array.isArray(user?.document_photos)
    ? (user?.document_photos ?? [])
    : [];

  const replacingRejected = user?.verification_status === 'rejected';
  const storedPhotoCount = replacingRejected ? 0 : existingDocuments.length;
  const maxSelected = Math.max(0, Math.min(MAX_PHOTOS_PER_UPLOAD, MAX_ACCOUNT_PHOTOS - storedPhotoCount));
  const remaining = maxSelected - documents.length;

  const handlePickImages = async () => {
    if (operationInFlight.current || remaining <= 0) {return;}
    operationInFlight.current = true;
    setPending('pick');
    try {
      const response = await launchImageLibrary({
        mediaType: 'photo',
        quality: 0.8,
        assetRepresentationMode: 'compatible',
        selectionLimit: remaining,
      });
      if (response.didCancel) {return;}
      if (response.errorCode || !response.assets?.length) {
        Alert.alert(t('common.error'), t('uploadDocuments.pickError'));
        return;
      }

      const selected: VerificationDocumentPhoto[] = [];
      const warnings = new Set<string>();
      for (const asset of response.assets) {
        if (selected.length >= remaining) {
          warnings.add(t('uploadDocuments.selectionLimit', { limit: maxSelected }));
          break;
        }
        const type = asset.type?.toLowerCase() || 'image/jpeg';
        const extension = PHOTO_EXTENSIONS[type];
        if (!asset.uri || asset.fileSize === 0) {
          warnings.add(t('uploadDocuments.pickError'));
        } else if (!extension) {
          warnings.add(t('uploadDocuments.unsupportedPhoto'));
        } else if (asset.fileSize !== undefined && asset.fileSize > MAX_PHOTO_BYTES) {
          warnings.add(t('uploadDocuments.photoTooLarge'));
        } else {
          selected.push({
            uri: asset.uri,
            type,
            fileName: `document_${documents.length + selected.length + 1}.${extension}`,
          });
        }
      }
      setDocuments(current => [...current, ...selected]);
      if (warnings.size) {
        Alert.alert(t('common.error'), Array.from(warnings).join('\n'));
      }
    } catch {
      Alert.alert(t('common.error'), t('uploadDocuments.pickError'));
    } finally {
      operationInFlight.current = false;
      setPending(null);
    }
  };

  const handleRemoveImage = (document: VerificationDocumentPhoto) => {
    if (!operationInFlight.current) {
      setDocuments(current => current.filter(photo => photo !== document));
    }
  };

  const handleSubmit = async () => {
    if (operationInFlight.current) {return;}

    if (documents.length === 0) {
      Alert.alert(t('common.error'), t('uploadDocuments.minOneDocument'));
      return;
    }
    if (documents.length > maxSelected) {
      Alert.alert(t('common.error'), t('uploadDocuments.selectionLimit', { limit: maxSelected }));
      return;
    }

    operationInFlight.current = true;
    setPending('upload');
    try {
      const updatedUser = await authService.uploadDocuments(documents);
      updateUser(updatedUser);
      setDocuments([]);
      Alert.alert(t('common.success'), t('uploadDocuments.uploadSuccess'), [
        { text: t('common.ok'), onPress: () => navigation.goBack() },
      ]);
    } catch (error: unknown) {
      Alert.alert(t('common.error'), getApiErrorText(error) || t('uploadDocuments.uploadError'));
    } finally {
      operationInFlight.current = false;
      setPending(null);
    }
  };

  return (
    <ScreenBackground>
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <AppHeader variant="hero" title={t('uploadDocuments.title')} subtitle={t('uploadDocuments.description')} />
      <DriverVerificationBanner />
      {user?.verification_status === 'pending' && (
        <Card style={styles.statusCard}>
          <Text style={styles.statusTitle}>{t('driverVerification.pendingTitle')}</Text>
          <Text style={styles.statusMessage}>{t('driverVerification.pendingMessage')}</Text>
        </Card>
      )}
      {replacingRejected && (
        <Card
          style={[
            styles.statusCard,
            {
              backgroundColor: getVerificationBannerPalette(colors, 'rejected').bg,
              borderColor: getVerificationBannerPalette(colors, 'rejected').border,
            },
          ]}>
          <Text style={[styles.statusTitle, { color: getVerificationBannerPalette(colors, 'rejected').title }]}>
            {t('driverVerification.rejectedTitle')}
          </Text>
          <Text style={[styles.statusMessage, { color: getVerificationBannerPalette(colors, 'rejected').message }]}>
            {t('uploadDocuments.replaceRejected')}
          </Text>
        </Card>
      )}
      {existingDocuments.length > 0 && (
        <Card style={styles.card}>
          <Text style={styles.cardTitle}>{t('uploadDocuments.existingDocuments')}</Text>
          <View style={styles.existingDocsRow}>
            {existingDocuments.map((photoPath, index) => {
              const uri = getMediaUrl(photoPath) || photoPath;
              return uri ? (
                <Image key={`${photoPath}-${index}`} source={{ uri }} style={styles.existingDocThumb} />
              ) : null;
            })}
          </View>
        </Card>
      )}
      <Card style={styles.card}>
        <Text style={styles.description}>{t('uploadDocuments.description')}</Text>
        <Text style={styles.listItem}>• {t('uploadDocuments.passport')}</Text>
        <Text style={styles.listItem}>• {t('uploadDocuments.license')}</Text>
        <Text style={styles.listItem}>• {t('uploadDocuments.vehiclePassport')}</Text>
        <Text style={styles.note}>{t('uploadDocuments.note')}</Text>
      </Card>

      <Text accessibilityLiveRegion="polite" style={styles.selectionCount}>
        {maxSelected > 0
          ? t('uploadDocuments.selectedPhotos', { selected: documents.length, limit: maxSelected })
          : t('uploadDocuments.accountPhotoLimit', { limit: MAX_ACCOUNT_PHOTOS })}
      </Text>
      <Button
        title={t('uploadDocuments.addDocument')}
        onPress={handlePickImages}
        disabled={remaining <= 0 || pending !== null}
        loading={pending === 'pick'}
        variant="outline"
        style={styles.addButton}
      />

      {documents.map((doc, index) => (
        <Card key={`${doc.uri}-${index}`} style={styles.documentCard}>
          <Text style={styles.documentLabel}>
            {t('uploadDocuments.documentLabel', { number: index + 1 })}
          </Text>
          <View style={styles.imageContainer}>
            <Image source={{ uri: doc.uri }} style={styles.image} />
            <TouchableOpacity
              style={styles.removeButton}
              onPress={() => handleRemoveImage(doc)}
              disabled={pending !== null}
              accessibilityRole="button"
            >
              <Text style={styles.removeButtonText}>{t('uploadDocuments.remove')}</Text>
            </TouchableOpacity>
          </View>
        </Card>
      ))}

      <Button
        title={t('uploadDocuments.submit')}
        onPress={handleSubmit}
        disabled={documents.length === 0 || documents.length > maxSelected || pending !== null}
        loading={pending === 'upload'}
        variant="primary"
        style={styles.submitButton}
      />
    </ScrollView>
    </ScreenBackground>
  );
};

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) =>
  StyleSheet.create({
    container: {
      flex: 1,
    },
    statusCard: {
      marginBottom: spacing.lg,
      backgroundColor: colors.primaryGlow,
      borderColor: colors.primary,
      borderWidth: 1,
    },
    statusTitle: {
      fontSize: fontSize.md,
      fontWeight: fontWeight.bold,
      color: colors.primaryDark,
      marginBottom: spacing.xs,
    },
    statusMessage: {
      fontSize: fontSize.sm,
      color: colors.primary,
      lineHeight: 20,
    },
    content: {
      padding: spacing.lg,
      paddingBottom: spacing.xxxl,
    },
    card: {
      marginBottom: spacing.lg,
    },
    cardTitle: {
      fontSize: fontSize.lg,
      fontWeight: fontWeight.bold,
      color: colors.text,
      marginBottom: spacing.md,
    },
    description: {
      fontSize: fontSize.md,
      color: colors.textSecondary,
      marginBottom: spacing.md,
    },
    listItem: {
      fontSize: fontSize.md,
      color: colors.text,
      marginBottom: spacing.sm,
      paddingLeft: spacing.sm,
    },
    note: {
      fontSize: fontSize.sm,
      color: colors.warning,
      marginTop: spacing.md,
      fontStyle: 'italic',
      lineHeight: 20,
    },
    documentCard: {
      marginBottom: spacing.lg,
    },
    documentLabel: {
      fontSize: fontSize.md,
      fontWeight: fontWeight.semibold,
      color: colors.text,
      marginBottom: spacing.md,
    },
    imageContainer: {
      alignItems: 'center',
    },
    image: {
      width: '100%',
      height: 200,
      borderRadius: borderRadius.sm,
      marginBottom: spacing.sm,
      backgroundColor: colors.border,
    },
    removeButton: {
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.sm,
      backgroundColor: colors.danger,
      borderRadius: borderRadius.sm,
      minHeight: 44,
      justifyContent: 'center',
    },
    removeButtonText: {
      color: colors.textLight,
      fontSize: fontSize.md,
      fontWeight: fontWeight.semibold,
    },
    selectionCount: {
      fontSize: fontSize.sm,
      color: colors.textSecondary,
      marginBottom: spacing.md,
    },
    addButton: {
      marginBottom: spacing.lg,
    },
    submitButton: {
      marginTop: spacing.sm,
    },
    existingDocsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    existingDocThumb: {
      width: 96,
      height: 96,
      borderRadius: borderRadius.sm,
      backgroundColor: colors.border,
    },
  });

export default UploadDocumentsScreen;
