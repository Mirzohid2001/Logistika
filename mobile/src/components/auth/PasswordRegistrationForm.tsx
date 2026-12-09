import React, {useRef, useState} from 'react';
import {Platform, StyleSheet, Text, View} from 'react-native';
import {Button} from '../Button';
import {Input} from '../Input';
import {useAuth} from '../../context/AuthContext';
import {useTranslation} from '../../hooks/useTranslation';
import {authService} from '../../services/authService';
import {errorService} from '../../services/errorService';
import {spacing} from '../../theme';
import {useAppTheme} from '../../theme/useAppTheme';
import {getApiErrorCode} from '../../utils/apiErrorCode';
import {PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, validatePasswordForm} from '../../utils/passwordForm';
import {isValidUzPhone, normalizePhone} from '../../utils/phone';
import {isValidUsername, normalizeUsername} from '../../utils/username';

interface PasswordRegistrationFormProps {
  isDriver: boolean;
  companyInn: string;
  mode?: 'phone' | 'username';
  onBusyChange?: (busy: boolean) => void;
}

const SMS_CODE_LENGTH = 6;

const initialFields = {
  phone: '',
  username: '',
  smsCode: '',
  firstName: '',
  lastName: '',
  password: '',
  passwordConfirm: '',
};

type Field = keyof typeof initialFields;
type FieldErrors = Partial<Record<Field, string>>;
type Request = 'sms' | 'register';

export const PasswordRegistrationForm = ({
  isDriver, companyInn, mode = 'phone', onBusyChange,
}: PasswordRegistrationFormProps) => {
  const {register, registerUsername} = useAuth();
  const {t} = useTranslation();
  const {colors} = useAppTheme();

  const [fields, setFields] = useState(initialFields);
  const [sentPhone, setSentPhone] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState<Request | null>(null);
  const requestInFlight = useRef(false);
  const useUsername = mode === 'username';

  const updatePending = (request: Request | null) => {
    requestInFlight.current = request !== null;
    setPending(request);
    onBusyChange?.(request !== null);
  };

  const updateField = (field: Field, value: string) => {
    setFields(current => ({...current, [field]: value}));
    setErrors(current => ({...current, [field]: undefined}));
    setFormError(null);
  };

  const changePhone = () => {
    if (requestInFlight.current) {return;}
    setSentPhone(null);
    setFields(current => ({...current, smsCode: ''}));
    setErrors({});
    setFormError(null);
  };

  const handleSendCode = async () => {
    if (requestInFlight.current) {return;}
    if (!sentPhone && (fields.phone.replace(/\D/g, '').length > 12 || !isValidUzPhone(fields.phone))) {
      setErrors(current => ({...current, phone: t('auth.invalidPhone')}));
      return;
    }

    const destination = sentPhone ?? normalizePhone(fields.phone);
    updatePending('sms');
    setErrors(current => ({...current, phone: undefined, smsCode: undefined}));
    setFormError(null);

    try {
      await authService.sendSMSCode(destination, 'register');
      setSentPhone(destination);
      setFields(current => ({...current, smsCode: ''}));
    } catch (error: unknown) {
      const code = getApiErrorCode(error);
      if (code === 'phone_already_registered' && !sentPhone) {
        setErrors(current => ({...current, phone: t('auth.phoneAlreadyRegistered')}));
      } else {
        setFormError(code === 'sms_auth_unavailable'
          ? t('auth.registerSmsUnavailable')
          : errorService.getUserFriendlyMessage(errorService.parseError(error)));
      }
    } finally {
      updatePending(null);
    }
  };

  const handleRegister = async () => {
    if ((!useUsername && !sentPhone) || requestInFlight.current) {return;}

    const firstName = fields.firstName.trim();
    const lastName = fields.lastName.trim();
    const username = normalizeUsername(fields.username);
    const inn = companyInn.replace(/\D/g, '');
    const passwordErrors = validatePasswordForm({
      hasPassword: false,
      currentPassword: '',
      newPassword: fields.password,
      confirmPassword: fields.passwordConfirm,
    });
    const passwordLimits = {min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH};
    const nextErrors: FieldErrors = {};
    if (useUsername && !isValidUsername(username)) {nextErrors.username = t('auth.usernameFormat');}
    if (!useUsername && fields.smsCode.length !== SMS_CODE_LENGTH) {nextErrors.smsCode = t('auth.invalidCode');}
    if (!firstName) {nextErrors.firstName = t('auth.enterFirstName');}
    if (!lastName) {nextErrors.lastName = t('auth.enterLastName');}
    if (passwordErrors.newPassword) {
      nextErrors.password = t(passwordErrors.newPassword, passwordLimits);
    }
    if (passwordErrors.confirmPassword) {
      nextErrors.passwordConfirm = t(passwordErrors.confirmPassword);
    }
    const innError = !isDriver && inn.length !== 9 ? t('auth.innInvalid') : null;
    setErrors(nextErrors);
    setFormError(innError);
    if (innError || Object.keys(nextErrors).length) {return;}

    updatePending('register');
    try {
      const account = {
        password: fields.password,
        password_confirm: fields.passwordConfirm,
        first_name: firstName,
        last_name: lastName,
        is_driver: isDriver,
        company_inn: isDriver ? undefined : inn,
      };
      if (useUsername) {
        await registerUsername({...account, username});
      } else if (sentPhone) {
        await register({...account, phone: sentPhone, sms_code: fields.smsCode});
      }
    } catch (error: unknown) {
      const code = getApiErrorCode(error);
      const appError = errorService.parseError(error);
      if (code === 'username_already_registered') {
        setErrors(current => ({...current, username: t('auth.usernameAlreadyRegistered')}));
      } else if (code === 'username_registration_unavailable') {
        setFormError(t('auth.registrationUnavailable'));
      } else if (appError.fieldErrors?.username?.length) {
        setErrors(current => ({...current, username: t('auth.usernameFormat')}));
      } else if (code === 'phone_already_registered') {
        setFormError(t('auth.phoneAlreadyRegistered'));
      } else if (code === 'inn_already_registered') {
        setFormError(t('auth.innAlreadyRegistered'));
      } else if (code === 'sms_auth_unavailable') {
        setFormError(t('auth.registerSmsUnavailable'));
      } else if (appError.fieldErrors?.sms_code?.length) {
        setErrors(current => ({...current, smsCode: t('auth.registerInvalidSmsCode')}));
      } else {
        setFormError(errorService.getUserFriendlyMessage(appError));
      }
    } finally {
      updatePending(null);
    }
  };

  const busy = pending !== null;

  if (!useUsername && !sentPhone) {
    return (
      <View>
        <Input
          label={t('auth.phone')}
          placeholder="+998901234567"
          value={fields.phone}
          onChangeText={value => updateField('phone', value)}
          keyboardType="phone-pad"
          autoComplete="tel"
          autoCapitalize="none"
          editable={!busy}
          error={errors.phone}
        />
        {!!formError && (
          <Text accessibilityLiveRegion="polite" style={[styles.formError, {color: colors.danger}]}>
            {formError}
          </Text>
        )}
        <Button title={t('auth.sendSMS')} onPress={() => void handleSendCode()} loading={busy} />
      </View>
    );
  }

  return (
    <View>
      {useUsername ? (
        <Input
          label={t('auth.username')}
          placeholder="logivo_driver"
          value={fields.username}
          onChangeText={value => updateField('username', value)}
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect={false}
          editable={!busy}
          error={errors.username}
        />
      ) : (
        <>
          <Text accessibilityLiveRegion="polite" style={[styles.sentTo, {color: colors.textSecondary}]}>
            {t('auth.registerSmsSentTo', {phone: `+${sentPhone}`})}
          </Text>
          <Input
            label={t('auth.smsCode')}
            value={fields.smsCode}
            onChangeText={value => updateField('smsCode', value.replace(/\D/g, '').slice(0, SMS_CODE_LENGTH))}
            keyboardType="number-pad"
            autoComplete={Platform.OS === 'android' ? 'sms-otp' : undefined}
            textContentType={Platform.OS === 'ios' ? 'oneTimeCode' : undefined}
            editable={!busy}
            error={errors.smsCode}
          />
          <View style={styles.smsActions}>
            <Button
              title={t('auth.changePhone')}
              size="sm"
              variant="outline"
              onPress={changePhone}
              disabled={busy}
            />
            <Button
              title={t('auth.resendSmsCode')}
              size="sm"
              variant="outline"
              onPress={() => void handleSendCode()}
              loading={pending === 'sms'}
              disabled={busy}
            />
          </View>
        </>
      )}
      <Input
        label={t('profile.firstName')}
        value={fields.firstName}
        onChangeText={value => updateField('firstName', value)}
        autoCapitalize="words"
        autoComplete="given-name"
        maxLength={150}
        editable={!busy}
        error={errors.firstName}
      />
      <Input
        label={t('profile.lastName')}
        value={fields.lastName}
        onChangeText={value => updateField('lastName', value)}
        autoCapitalize="words"
        autoComplete="family-name"
        maxLength={150}
        editable={!busy}
        error={errors.lastName}
      />
      <Input
        label={t('auth.password')}
        placeholder={t('auth.passwordMinPlaceholder')}
        value={fields.password}
        onChangeText={value => updateField('password', value)}
        secureTextEntry
        autoCapitalize="none"
        maxLength={PASSWORD_MAX_LENGTH}
        editable={!busy}
        error={errors.password}
      />
      <Input
        label={t('auth.passwordConfirm')}
        value={fields.passwordConfirm}
        onChangeText={value => updateField('passwordConfirm', value)}
        secureTextEntry
        autoCapitalize="none"
        maxLength={PASSWORD_MAX_LENGTH}
        editable={!busy}
        error={errors.passwordConfirm}
      />
      {!!formError && (
        <Text accessibilityLiveRegion="polite" style={[styles.formError, {color: colors.danger}]}>
          {formError}
        </Text>
      )}
      <Button
        title={t(useUsername ? 'auth.register' : 'auth.passwordRegisterAction')}
        onPress={() => void handleRegister()}
        loading={pending === 'register'}
        disabled={busy}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  sentTo: {marginBottom: spacing.md, lineHeight: 20},
  smsActions: {gap: spacing.sm, marginBottom: spacing.xl},
  formError: {marginBottom: spacing.md, lineHeight: 20},
});
