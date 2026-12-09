import { apiService } from './api';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AuthResponse, User, DriverDocument, DriverDocumentMonitoringResponse, PasswordLoginIdentifier,
  PasswordRegistrationInput, UsernameRegistrationInput,
} from '../types';
import { deviceService } from './deviceService';
import { normalizePhone } from '../utils/phone';
import { normalizeUsername } from '../utils/username';
import { secureTokenStorage } from './secureTokenStorage';
import { AuthMethods, normalizeAuthMethods } from '../utils/authMethods';

export interface VerificationDocumentPhoto {
  uri: string;
  type?: string;
  fileName?: string;
}

export const authService = {
  async startTelegramAuth(data: {
    mode: 'login' | 'register';
    is_driver?: boolean;
    company_inn?: string;
  }): Promise<{ authorization_url: string; expires_in: number }> {
    const device_id = await deviceService.getDeviceId();
    return apiService.post('/auth/telegram/start/', { ...data, device_id }, undefined, false);
  },

  async completeTelegramAuth(ticket: string): Promise<AuthResponse> {
    const response = await apiService.post<AuthResponse>(
      '/auth/telegram/complete/',
      { ticket },
      undefined,
      false,
    );
    await this.saveTokens(response);
    return response;
  },

  async sendSMSCode(
    phone: string,
    purpose: 'register' | 'reset_password' = 'register',
  ): Promise<{ message: string }> {
    return apiService.post('/auth/send-sms-code/', { phone: normalizePhone(phone), purpose });
  },

  async verifySMS(phone: string, code: string): Promise<{ message: string }> {
    return apiService.post('/auth/verify-sms/', { phone: normalizePhone(phone), code, purpose: 'register' });
  },

  async register(data: PasswordRegistrationInput): Promise<AuthResponse> {
    const device_id = await deviceService.getDeviceId();
    const response = await apiService.post<AuthResponse>('/auth/register/', {
      ...data,
      phone: normalizePhone(data.phone),
      device_id,
    });
    await this.saveTokens(response);
    return response;
  },

  async registerUsername(data: UsernameRegistrationInput): Promise<AuthResponse> {
    const device_id = await deviceService.getDeviceId();
    const response = await apiService.post<AuthResponse>('/auth/register-username/', {
      ...data,
      username: normalizeUsername(data.username),
      device_id,
    });
    await this.saveTokens(response);
    return response;
  },

  async login(identifier: PasswordLoginIdentifier, password: string): Promise<AuthResponse> {
    const device_id = await deviceService.getDeviceId();
    const credentials = typeof identifier === 'string'
      ? { phone: normalizePhone(identifier) }
      : { username: normalizeUsername(identifier.username) };
    const response = await apiService.post<AuthResponse>('/auth/login/', { ...credentials, password, device_id });
    await this.saveTokens(response);
    return response;
  },

  /** Sign-in methods this server offers (no auth required). */
  async getAuthMethods(): Promise<AuthMethods> {
    const raw = await apiService.get<unknown>('/auth/methods/', undefined, false);
    return normalizeAuthMethods(raw);
  },

  /**
   * Set a password (Telegram sign-up accounts) or change it (current_password required then).
   * Errors carry code 'current_password_invalid' | 'password_weak' | 'rate_limited'.
   */
  async setPassword(data: { password: string; current_password?: string }): Promise<{ has_password: boolean }> {
    const payload: { password: string; current_password?: string } = { password: data.password };
    if (data.current_password) {
      payload.current_password = data.current_password;
    }
    return apiService.post('/auth/set-password/', payload);
  },

  async getCurrentUser(): Promise<User> {
    return apiService.get<User>('/auth/me/');
  },

  async updateProfile(data: Partial<User> & { company_inn?: string }): Promise<User> {
    return apiService.put<User>('/auth/me/', data);
  },

  async uploadAvatar(photo: { uri: string; type?: string; fileName?: string }): Promise<User> {
    const formData = new FormData();
    formData.append('avatar', {
      uri: photo.uri,
      type: photo.type || 'image/jpeg',
      name: photo.fileName || `avatar_${Date.now()}.jpg`,
    } as any);
    return apiService.put<User>('/auth/me/', formData);
  },

  async uploadDocuments(photos: VerificationDocumentPhoto[]): Promise<User> {
    const formData = new FormData();
    photos.forEach((photo, index) => {
      formData.append('document_photos', {
        uri: photo.uri,
        type: photo.type || 'image/jpeg',
        name: photo.fileName || `document_${index}.jpg`,
      } as any);
    });
    return apiService.postFormData<User>('/auth/upload-documents/', formData);
  },

  async getDriverDocuments(): Promise<DriverDocument[]> {
    return apiService.get<DriverDocument[]>('/auth/driver-documents/');
  },

  async getDriverDocumentMonitoring(params?: {
    days?: number;
    severity?: 'all' | 'expired' | 'soon';
    document_type?: string;
  }): Promise<DriverDocumentMonitoringResponse> {
    return apiService.get<DriverDocumentMonitoringResponse>(
      '/auth/driver-documents/monitoring/',
      params,
    );
  },

  async createDriverDocument(data: {
    document_type: DriverDocument['document_type'];
    document_number?: string;
    expires_at: string;
    issued_at?: string | null;
    vehicle?: number | null;
  }): Promise<DriverDocument> {
    return apiService.post<DriverDocument>('/auth/driver-documents/', data);
  },

  async deleteDriverDocument(id: number): Promise<void> {
    await apiService.delete(`/auth/driver-documents/${id}/`);
  },

  async updateDriverDocument(
    id: number,
    data: Partial<{
      document_type: DriverDocument['document_type'];
      document_number: string;
      expires_at: string;
      issued_at: string | null;
      vehicle: number | null;
      is_active: boolean;
    }>
  ): Promise<DriverDocument> {
    return apiService.put<DriverDocument>(`/auth/driver-documents/${id}/`, data);
  },

  async logout(): Promise<void> {
    await secureTokenStorage.clear();
    await AsyncStorage.multiRemove(['user']);
  },

  async saveTokens(response: AuthResponse): Promise<void> {
    await secureTokenStorage.setTokens(response.access, response.refresh);
    await AsyncStorage.setItem('user', JSON.stringify(response.user));
  },

  async saveUser(user: User): Promise<void> {
    await AsyncStorage.setItem('user', JSON.stringify(user));
  },

  async getStoredUser(): Promise<User | null> {
    const userStr = await AsyncStorage.getItem('user');
    return userStr ? JSON.parse(userStr) : null;
  },

  async isAuthenticated(): Promise<boolean> {
    return secureTokenStorage.hasTokens();
  },

  async resetPassword(data: {
    phone: string;
    new_password: string;
    new_password_confirm: string;
    sms_code?: string;
  }): Promise<{ message: string }> {
    return apiService.post('/auth/reset-password/', {
      ...data,
      phone: normalizePhone(data.phone),
    });
  },

  async bootstrapCompany(): Promise<{ company_inn: string; role: string }> {
    return apiService.post('/auth/company/bootstrap/', {});
  },

  async getCompanyMembers(): Promise<{ company_inn: string | null; company?: any; members: any[] }> {
    return apiService.get('/auth/company/members/');
  },

  async updateCompany(data: Record<string, string>): Promise<{ company: any }> {
    return apiService.patch('/auth/company/', data);
  },

  async inviteCompanyMember(phone: string): Promise<any> {
    return apiService.post('/auth/company/members/', { phone: normalizePhone(phone) });
  },

  async getPayoutRequests(): Promise<{ results: any[] }> {
    return apiService.get('/auth/payout-requests/');
  },

  async createPayoutRequest(data: { amount: number; bank_details?: string }): Promise<any> {
    return apiService.post('/auth/payout-requests/', data);
  },
};

