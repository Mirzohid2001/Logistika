import { api, asPage, type Page, type Query } from './client';
import type {
  Advertisement,
  AppNotification,
  BalancesResponse,
  Bid,
  Chat,
  Complaint,
  ComplaintCategory,
  CompletionFeesResponse,
  DocumentType,
  DriverDocument,
  Message,
  Order,
  OrderSOSAlert,
  Payment,
  PaymentMethod,
  Place,
  PublicTrackingShare,
  Rating,
  TrackPoint,
  User,
  Vehicle,
} from './types';

type List<T> = T[] | Page<T>;

export const Locations = {
  cities: (q?: string) => api<Place[]>('/locations/cities/', { auth: false, query: { q } }),
};

export interface CreateAdInput {
  title: string;
  description?: string;
  weight: string;
  volume_m3?: string;
  proposed_cost: string;
  currency: 'UZS' | 'USD';
  cargo_category: string;
  required_body_type?: string;
  departure_city: number;
  destination_city: number;
  departure_address: string;
  destination_address: string;
  pickup_window_start?: string;
  contact_name?: string;
  contact_phone?: string;
  receiver_name?: string;
  receiver_phone?: string;
  route_stops?: {
    sequence: number;
    stop_type: 'pickup' | 'delivery';
    label: string;
    address: string;
    lat: number;
    lng: number;
  }[];
}

export const Ads = {
  search: async (query: Query) =>
    asPage(await api<List<Advertisement>>('/advertisements/', { query })),
  mine: () => api<Advertisement[]>('/advertisements/my/'),
  get: (id: number | string) => api<Advertisement>(`/advertisements/${id}/`),
  create: ({ title, description, ...rest }: CreateAdInput) =>
    api<Advertisement>('/advertisements/', {
      method: 'POST',
      idempotent: true,
      body: {
        ...rest,
        // The API stores titles per language; the Mini App sends one text for all.
        title_ru: title,
        title_en: title,
        title_uz: title,
        description_ru: description || '',
        description_en: description || '',
        description_uz: description || '',
      },
    }),
  update: (id: number | string, { title, description, ...rest }: CreateAdInput) =>
    api<Advertisement>(`/advertisements/${id}/`, {
      method: 'PUT',
      body: {
        ...rest,
        title_ru: title,
        title_en: title,
        title_uz: title,
        description_ru: description || '',
        description_en: description || '',
        description_uz: description || '',
      },
    }),
  remove: (id: number) => api(`/advertisements/${id}/`, { method: 'DELETE' }),
};

export const Bids = {
  forAd: (adId: number | string) => api<Bid[]>(`/bids/advertisement/${adId}/`),
  mine: () => api<Bid[]>('/bids/my/'),
  place: (advertisement: number, proposed_amount: string) =>
    api<Bid>('/bids/', { method: 'POST', body: { advertisement, proposed_amount } }),
  accept: (id: number) =>
    api<{ bid: Bid; order_id: number }>(`/bids/${id}/accept-price/`, { method: 'POST', body: {} }),
  reject: (id: number) => api<Bid>(`/bids/${id}/reject/`, { method: 'POST', body: {} }),
  counter: (id: number, amount: string) =>
    api<Bid>(`/bids/${id}/counter-offer/`, { method: 'POST', body: { amount } }),
  agree: (id: number) => api<Bid>(`/bids/${id}/agree-counter/`, { method: 'POST', body: {} }),
};

export const Orders = {
  list: async (status: 'active' | 'history', period: { date_from?: string; date_to?: string } = {}) =>
    asPage(await api<List<Order>>('/orders/', { query: { status, page_size: 50, ...period } })),
  get: (id: number | string) => api<Order>(`/orders/${id}/`),
  action: (id: number, action: string, body: unknown = {}) =>
    api<Order>(`/orders/${id}/${action}/`, { method: 'POST', body }),
  updateLocation: (
    id: number,
    lat: number,
    lng: number,
    extra: { app_state?: 'foreground' | 'background'; speed_mps?: number; heading?: number } = {},
  ) =>
    api(`/orders/${id}/update-location/`, {
      method: 'POST',
      body: {
        lat: lat.toFixed(6),
        lng: lng.toFixed(6),
        app_state: extra.app_state ?? 'foreground',
        ...(extra.speed_mps != null ? { speed_mps: extra.speed_mps } : {}),
        ...(extra.heading != null ? { heading: extra.heading } : {}),
      },
    }),
  completeStop: (id: number, stopId: number) =>
    api<Order>(`/orders/${id}/route-stops/${stopId}/complete/`, { method: 'POST', body: {} }),
  proofOfDelivery: (id: number, form: FormData) =>
    api(`/orders/${id}/proof-of-delivery/`, { method: 'POST', body: form }),
  track: (id: number | string, limit = 200) =>
    api<TrackPoint[]>(`/orders/${id}/track/`, { query: { limit } }),
  triggerSos: (id: number, body: { lat: number; lng: number; message?: string }) =>
    api<OrderSOSAlert>(`/orders/${id}/sos/`, { method: 'POST', body }),
  acknowledgeSos: (id: number) => api<OrderSOSAlert>(`/orders/${id}/sos/acknowledge/`, { method: 'POST', body: {} }),
  resolveSos: (id: number) => api<OrderSOSAlert>(`/orders/${id}/sos/resolve/`, { method: 'POST', body: {} }),
  shareLink: (id: number, expires_in_hours = 24) =>
    api<{ token: string; expires_at: string; public_url: string }>(`/orders/${id}/share-link/`, {
      method: 'POST',
      body: { expires_in_hours },
    }),
  publicTrack: (token: string) =>
    api<PublicTrackingShare>(`/orders/share/${token}/`, { auth: false }),
  verifyQr: (qr_code: string) => api<Order>('/orders/verify-qr/', { method: 'POST', body: { qr_code } }),
  verifyQrApprove: (qr_code: string) =>
    api<Order>('/orders/verify-qr-approve/', { method: 'POST', body: { qr_code } }),
  clientStatistics: (date_from?: string, date_to?: string) =>
    api<ClientStatistics>('/orders/statistics/client/', { query: { date_from, date_to } }),
  returnQuality: (id: number, form: FormData) =>
    api<Order>(`/orders/${id}/return-quality/`, { method: 'POST', body: form }),
};

export interface ClientStatistics {
  date_from?: string;
  date_to?: string;
  total_spent: number;
  total_orders: number;
  completed_orders: number;
  settled_orders?: number;
  pending_orders: number;
  active_orders: number;
  avg_order_cost: number;
  spent_today: number;
  spent_week: number;
  spent_month: number;
  daily_spending: { date: string; spending?: number; amount?: number }[];
  monthly_spending: { month: string; spending?: number; amount?: number }[];
}

export const Me = {
  get: () => api<User>('/auth/me/'),
  update: (body: Partial<Pick<User, 'first_name' | 'last_name' | 'company_inn'>>) =>
    api<User>('/auth/me/', { method: 'PUT', body }),
  uploadAvatar: (avatar: File) => {
    const form = new FormData();
    form.append('avatar', avatar);
    return api<User>('/auth/me/', { method: 'PUT', body: form });
  },
  balances: (role: 'client' | 'driver') =>
    api<BalancesResponse>('/payments/balances/', { query: { role } }),
};

export const Verification = {
  uploadPhotos: (files: File[]) => {
    const form = new FormData();
    files.forEach((f) => form.append('document_photos', f));
    return api<User>('/auth/upload-documents/', { method: 'POST', body: form });
  },
  documents: () => api<DriverDocument[]>('/auth/driver-documents/'),
  addDocument: (body: {
    document_type: DocumentType;
    document_number?: string;
    issued_at?: string | null;
    expires_at: string;
    vehicle?: number | null;
  }) => api<DriverDocument>('/auth/driver-documents/', { method: 'POST', body }),
  removeDocument: (id: number) => api(`/auth/driver-documents/${id}/`, { method: 'DELETE' }),
};

export interface VehicleInput {
  make: string;
  model: string;
  number: string;
  cargo_volume: string;
  load_capacity: string;
  body_type: string;
  has_adr: boolean;
  is_reefer: boolean;
  is_heavy_haul: boolean;
  /** New angles to upload (several at once). */
  photos?: File[];
  /** Ids of existing photos to delete (edit only). */
  removePhotos?: number[];
}

function vehicleBody({ photos = [], removePhotos = [], ...fields }: VehicleInput) {
  if (photos.length === 0 && removePhotos.length === 0) return fields;
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => form.append(k, String(v)));
  photos.forEach((f) => form.append('photos', f));
  removePhotos.forEach((id) => form.append('remove_photos', String(id)));
  return form;
}

export const Vehicles = {
  list: () => api<Vehicle[]>('/users/vehicles/'),
  get: (id: number | string) => api<Vehicle>(`/users/vehicles/${id}/`),
  create: (input: VehicleInput) => api<Vehicle>('/users/vehicles/', { method: 'POST', body: vehicleBody(input) }),
  update: (id: number | string, input: VehicleInput) =>
    api<Vehicle>(`/users/vehicles/${id}/`, { method: 'PUT', body: vehicleBody(input) }),
  remove: (id: number) => api(`/users/vehicles/${id}/`, { method: 'DELETE' }),
};

export const Chats = {
  list: async () => asPage(await api<List<Chat>>('/chats/', { query: { page_size: 50 } })),
  get: (id: number | string) => api<Chat>(`/chats/${id}/`),
  forOrder: (orderId: number) => api<Chat>('/chats/create/', { method: 'POST', body: { order_id: orderId } }),
  send: (chatId: number, text: string) =>
    api<Message>(`/chats/${chatId}/messages/`, { method: 'POST', body: { text, message_type: 'text' } }),
  sendImage: (chatId: number, image: File) => {
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('image', image);
    return api<Message>('/chats/messages/upload-image/', { method: 'POST', body: form });
  },
  sendFile: (chatId: number, file: File) => {
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('file', file);
    return api<Message>('/chats/messages/upload-file/', { method: 'POST', body: form });
  },
  sendLocation: (chatId: number, lat: number, lng: number) =>
    api<Message>(`/chats/${chatId}/messages/`, {
      method: 'POST',
      body: { message_type: 'location', location_lat: lat.toFixed(6), location_lng: lng.toFixed(6) },
    }),
  markRead: (chatId: number) => api(`/chats/${chatId}/mark-read/`, { method: 'POST', body: {} }),
};

export const Notifications = {
  list: async () => asPage(await api<List<AppNotification>>('/notifications/')),
  unread: () => api<{ unread_count: number }>('/notifications/unread-count/'),
  markRead: (ids: number[]) =>
    api('/notifications/mark-read/', { method: 'POST', body: { notification_ids: ids } }),
  markAllRead: () => api('/notifications/mark-all-read/', { method: 'POST', body: {} }),
};

export const Payments = {
  topUp: (body: {
    balance_type: 'order' | 'commission';
    amount: string;
    currency: 'UZS' | 'USD';
    payment_method: PaymentMethod;
  }) => api<Payment>('/payments/balances/top-up/', { method: 'POST', body, idempotent: true }),
  mine: async () => asPage(await api<List<Payment>>('/payments/my/', { query: { page_size: 30 } })),
  status: (id: number) => api<Payment>(`/payments/${id}/status/`),
  completionFees: () =>
    api<CompletionFeesResponse>('/payments/completion-fees/', { query: { status: 'pending' } }),
  payCompletionFee: (id: number, payment_method: PaymentMethod) =>
    api<Payment>(`/payments/completion-fees/${id}/pay/`, {
      method: 'POST',
      body: { payment_method },
      idempotent: true,
    }),
};

export const Ratings = {
  forOrder: (orderId: number) => api<Rating[]>('/ratings/', { query: { order_id: orderId } }),
  received: (userId: number) => api<Rating[]>('/ratings/', { query: { user_id: userId } }),
  create: (body: { order_id: number; to_user_id: number; rating: number; comment?: string }) =>
    api<Rating>('/ratings/create/', { method: 'POST', body }),
};

export const Complaints = {
  mine: (direction: 'filed' | 'received' = 'filed') =>
    api<Complaint[]>('/ratings/complaints/', { query: { direction } }),
  create: (body: { order_id: number; to_user_id: number; category: ComplaintCategory; description: string }) =>
    api<Complaint>('/ratings/complaints/create/', { method: 'POST', body }),
};

// ---------------------------------------------------------------------------
// Auth: sign-in methods, password management, SMS sign-up/reset, referrals.
// ---------------------------------------------------------------------------

/** GET /auth/methods/: which sign-in options this server offers. */
export interface AuthMethods {
  password_login: boolean;
  telegram_webapp: boolean;
  password_registration: boolean;
  password_reset_sms: boolean;
  set_password: boolean;
}

export interface AuthTokens {
  user: User;
  access: string;
  refresh: string;
}

export interface RegisterInput {
  phone: string;
  sms_code: string;
  first_name: string;
  last_name?: string;
  password: string;
  password_confirm: string;
  is_driver: boolean;
  company_inn?: string;
  device_id?: string;
  referral_code?: string;
}

export interface ReferralInfo {
  code: string;
  start_param: string;
  link: string;
  invited_count: number;
  invited: { first_name: string; joined_at: string }[];
}

export const Auth = {
  methods: () => api<AuthMethods>('/auth/methods/', { auth: false }),
  setPassword: (body: { password: string; current_password?: string; telegram_init_data?: string }) =>
    api<{ has_password: boolean }>('/auth/set-password/', { method: 'POST', body }),
  sendSmsCode: (phone: string, purpose?: 'register' | 'reset_password') =>
    api<{ message: string }>('/auth/send-sms-code/', { method: 'POST', auth: false, body: { phone, purpose } }),
  register: (body: RegisterInput) => api<AuthTokens>('/auth/register/', { method: 'POST', auth: false, body }),
  resetPassword: (body: { phone: string; sms_code: string; new_password: string; new_password_confirm: string }) =>
    api<{ message: string }>('/auth/reset-password/', { method: 'POST', auth: false, body }),
  referral: () => api<ReferralInfo>('/auth/referral/'),
};
