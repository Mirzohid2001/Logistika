/**
 * REST calls for the common extras module. Every endpoint here is one the mobile app already uses
 * (mobile/src/services: chatService.uploadVoice, newsService, contentService, notificationService,
 * subscriptionsService, authService company*, paymentsService.getPaymentStatus).
 */
import { api, asPage, type Page } from '../../api/client';
import type { Message, Num, Payment, User } from '../../api/types';

// ---------- chat voice ----------

/** POST /chats/messages/upload-voice/ (multipart: chat_id + voice). */
export function uploadVoice(chatId: number, voice: Blob, fileName: string): Promise<Message> {
  const form = new FormData();
  form.append('chat_id', String(chatId));
  form.append('voice', voice, fileName);
  return api<Message>('/chats/messages/upload-voice/', { method: 'POST', body: form });
}

// ---------- news ----------

export interface NewsItem {
  id: number;
  photo: string | null;
  title: string;
  text?: string;
  date: string;
  created_at: string;
  updated_at?: string;
}

export const News = {
  list: async (page = 1): Promise<Page<NewsItem>> =>
    asPage(await api<NewsItem[] | Page<NewsItem>>('/news/', { query: { page } })),
  get: (id: number | string) => api<NewsItem>(`/news/${id}/`),
};

// ---------- static content ----------

export type ContentSlug = 'public-offer' | 'disclaimer' | 'guide-clients' | 'guide-drivers';

export interface StaticContent {
  id: number;
  content_type: string;
  content: string;
  updated_at: string;
}

export const Content = {
  get: (slug: ContentSlug) => api<StaticContent>(`/content/${slug}/`),
};

// ---------- notification preferences ----------

export interface ChannelPrefs {
  push_enabled: boolean;
  in_app_enabled: boolean;
}

export interface NotificationPreferences extends ChannelPrefs {
  types: Record<string, ChannelPrefs>;
}

export interface PreferencesPatch {
  push_enabled?: boolean;
  in_app_enabled?: boolean;
  types?: Record<string, Partial<ChannelPrefs>>;
}

export const NotificationPrefs = {
  get: () => api<NotificationPreferences>('/notifications/preferences/'),
  update: (body: PreferencesPatch) =>
    api<NotificationPreferences>('/notifications/preferences/', { method: 'PATCH', body }),
};

// ---------- company ----------

export interface CompanyProfile {
  inn: string;
  name: string;
  address: string;
  phone: string;
  director_name: string;
  bank_name: string;
  bank_account: string;
  mfo: string;
  oked: string;
}

export interface CompanyMember {
  id: number;
  role: 'admin' | 'member' | string;
  joined_at: string;
  user: User;
}

export interface CompanyMembersResponse {
  company_inn: string | null;
  company: CompanyProfile | null;
  members: CompanyMember[];
}

export type CompanyLegalPatch = Partial<Omit<CompanyProfile, 'inn'>>;

export const Company = {
  bootstrap: () => api<{ company_inn: string; role: string }>('/auth/company/bootstrap/', { method: 'POST', body: {} }),
  members: () => api<CompanyMembersResponse>('/auth/company/members/'),
  invite: (phone: string) => api<CompanyMember>('/auth/company/members/', { method: 'POST', body: { phone } }),
  update: (body: CompanyLegalPatch) =>
    api<{ company: CompanyProfile }>('/auth/company/', { method: 'PATCH', body }),
};

// ---------- subscriptions ----------

export interface SubscriptionPlan {
  id: number;
  code: string;
  audience: 'client' | 'driver' | string;
  name: string;
  description: string;
  price: Num;
  regular_price?: Num | null;
  your_price?: Num | null;
  intro_eligible?: boolean;
  discount_percent?: number;
  is_intro_purchase?: boolean;
  currency: string;
  duration_days: number;
}

export interface TrialStatus {
  enabled?: boolean;
  granted?: number;
  consumed?: number;
  remaining?: number;
  disabled?: boolean;
  disabled_reason?: 'device_missing' | 'device_reuse' | 'not_initialized' | string | null;
}

export interface SubscriptionStatus {
  required: boolean;
  active: boolean;
  expires_at: string | null;
  plan_code: string | null;
  plan_name: string | null;
  days_remaining: number | null;
  trial?: TrialStatus | null;
  has_access: boolean;
}

export type PaymentMethodId = 'click' | 'payme' | 'uzum' | 'mock';

export interface SubscribeResponse {
  subscription: unknown | null;
  payment?: Payment & { gateway_response?: unknown };
  status?: SubscriptionStatus;
  checkout_required?: boolean;
}

export const Subscriptions = {
  plans: async () => asPage(await api<SubscriptionPlan[] | Page<SubscriptionPlan>>('/subscriptions/plans/')).results,
  me: () => api<SubscriptionStatus & { subscription?: unknown }>('/subscriptions/me/'),
  subscribe: (planId: number, paymentMethod: PaymentMethodId) =>
    api<SubscribeResponse>('/subscriptions/subscribe/', {
      method: 'POST',
      body: { plan_id: planId, payment_method: paymentMethod },
      idempotent: true,
    }),
  paymentStatus: (id: number) => api<Payment & { gateway_response?: unknown }>(`/payments/${id}/status/`),
};

/** Same lookup as mobile utils/paymentCheckout.ts: checkout_url, then known keys in gateway_response. */
const URL_KEYS = ['checkout_url', 'payment_url', 'redirect_url', 'pay_url', 'url', 'link'];
const isHttpUrl = (v: unknown): v is string => typeof v === 'string' && /^https?:\/\//i.test(v);

function fromGateway(gateway: unknown): string | null {
  if (!gateway || typeof gateway !== 'object') return null;
  const rec = gateway as Record<string, unknown>;
  for (const key of URL_KEYS) if (isHttpUrl(rec[key])) return rec[key] as string;
  for (const nested of ['result', 'data', 'payment', 'checkout']) {
    const found = fromGateway(rec[nested]);
    if (found) return found;
  }
  return null;
}

export function checkoutUrl(payment: (Payment & { gateway_response?: unknown }) | null | undefined): string | null {
  if (!payment) return null;
  if (isHttpUrl(payment.checkout_url)) return payment.checkout_url;
  return fromGateway(payment.gateway_response);
}
