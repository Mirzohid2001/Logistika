import * as Keychain from 'react-native-keychain';
import { apiService } from './api';

const SERVICE = 'logivo.account-deletion-receipt';

export async function readDeletionReceipt(): Promise<string | null> {
  const credentials = await Keychain.getGenericPassword({ service: SERVICE });
  return credentials ? credentials.password : null;
}

export async function saveDeletionReceipt(receipt: string): Promise<void> {
  const saved = await Keychain.setGenericPassword('account-deletion', receipt, {
    service: SERVICE,
    accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  if (!saved) {
    throw new Error('Failed to store account deletion receipt');
  }
}

export async function clearDeletionReceipt(): Promise<void> {
  await Keychain.resetGenericPassword({ service: SERVICE });
}

export async function checkDeletionReceipt(receipt: string): Promise<'pending' | 'completed'> {
  const result = await apiService.post<{ state: 'pending' | 'completed' }>(
    '/auth/delete-account/status/',
    { receipt },
  );
  return result.state;
}
