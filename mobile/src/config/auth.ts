import {Platform} from 'react-native';

// iOS uses Logivo's own account system. Telegram remains available on Android.
export const TELEGRAM_MOBILE_AUTH_ENABLED = Platform.OS !== 'ios';
