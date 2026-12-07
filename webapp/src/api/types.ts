/** Shapes of the Logistika REST API used by the Mini App. Decimals arrive as strings. */

export type Num = string | number;

export interface OrderCompletionFeeSummary {
  required?: boolean;
  pending_count?: number;
  total_amount?: Num;
  currency?: string;
}

export interface AccountStatus {
  role: 'client' | 'driver' | null;
  can_access_platform: boolean;
  driver_verification_required: boolean;
  company_inn_required: boolean;
  marketplace_actions_allowed: boolean;
  subscription_required: boolean;
  subscription_active: boolean;
  service_fee_required?: boolean;
  service_fee?: OrderCompletionFeeSummary;
}

export interface OrderSOSAlert {
  id: number;
  order: number;
  driver: number;
  driver_name?: string;
  lat: number;
  lng: number;
  message?: string;
  status: 'active' | 'acknowledged' | 'resolved' | string;
  acknowledged_by?: number | null;
  acknowledged_at?: string | null;
  resolved_at?: string | null;
  created_at: string;
}

export interface User {
  /** False for accounts created via Telegram until a password is set (/auth/set-password/). */
  has_password?: boolean;
  id: number;
  phone: string;
  first_name: string;
  last_name: string;
  avatar: string | null;
  telegram_username?: string;
  telegram_photo_url?: string;
  is_driver: boolean;
  is_client: boolean;
  is_operator?: boolean;
  is_admin?: boolean;
  is_dispatcher?: boolean;
  is_updater?: boolean;
  is_verified: boolean;
  verification_status: 'not_submitted' | 'pending' | 'approved' | 'rejected';
  average_rating: Num | null;
  total_ratings: number;
  company_inn: string | null;
  trust_score?: Num | null;
  trust_tier?: string | null;
  account?: AccountStatus;
}

export interface Place {
  id: number;
  name: string;
  country?: { id: number; name: string; code: string };
  latitude?: Num | null;
  longitude?: Num | null;
}

export interface PublicUser {
  id: number;
  first_name: string;
  last_name: string;
  is_verified: boolean;
  average_rating: Num | null;
  total_ratings: number;
  trust_tier?: string;
}

export interface RouteStop {
  id?: number;
  sequence: number;
  stop_type: 'pickup' | 'delivery';
  label?: string;
  address: string;
  lat?: Num | null;
  lng?: Num | null;
  status?: 'pending' | 'arrived' | 'completed' | 'skipped';
  geofence_radius_meters?: number;
}

export interface Advertisement {
  id: number;
  title: string;
  photo: string | null;
  proposed_cost: Num | null;
  currency: 'UZS' | 'USD';
  weight: Num;
  cargo_category: string;
  required_body_type?: string;
  requires_adr?: boolean;
  requires_reefer?: boolean;
  is_heavy?: boolean;
  pickup_window_start?: string | null;
  delivery_deadline?: string | null;
  departure_city: Place | null;
  destination_city: Place | null;
  is_closed: boolean;
  client_user?: PublicUser;
  /** 'telegram' = imported from a public cargo channel: no bids, call the contact directly. */
  source?: string;
  created_at: string;
  // detail only
  source_url?: string;
  client?: number;
  description?: string;
  volume_m3?: Num | null;
  departure_address?: string;
  destination_address?: string;
  contact_name?: string;
  contact_phone?: string;
  receiver_name?: string;
  receiver_phone?: string;
  route_stops?: RouteStop[];
}

export interface Bid {
  id: number;
  advertisement: number;
  driver: number;
  driver_user?: PublicUser;
  proposed_amounts: { amount: string; by: 'driver' | 'client'; timestamp: string }[];
  current_amount: Num;
  currency: string;
  is_driver_agreed_to_amount: boolean;
  is_rejected_by_client: boolean;
  is_accepted_by_client: boolean;
  is_rejected_by_driver: boolean;
  last_counter_by: 'driver' | 'client' | null;
  can_counter_by_driver: boolean;
  can_counter_by_client: boolean;
  can_agree_to_counter_by_driver: boolean;
  created_at: string;
}

export interface Order {
  id: number;
  advertisement: Advertisement;
  driver: User | null;
  client: User | null;
  status: { id: number; name: string; code: OrderStatus };
  total_amount: Num | null;
  prepaid_funded?: boolean;
  client_delivery_confirmed?: boolean;
  route_stops: RouteStop[];
  proof_of_delivery?: { delivery_photo?: string; receiver_name?: string } | null;
  estimated_eta_minutes?: number | null;
  current_location_lat?: Num | null;
  current_location_lng?: Num | null;
  driver_last_seen_at?: string | null;
  driver_app_state?: string | null;
  driver_presence?: {
    status?: string;
    age_seconds?: number | null;
    last_seen_at?: string | null;
    app_state?: string | null;
  } | null;
  created_at: string;
  started_at?: string | null;
  completed_at?: string | null;
  active_sos?: OrderSOSAlert | null;
  return_quality?: {
    quality_status: 'ok' | 'opened' | 'damaged' | string;
    note?: string | null;
    photo?: string | null;
  } | null;
  tracking_share?: { token?: string | null; public_url?: string | null } | null;
  /** Driver shares Telegram live location with the bot (backend telegram_live.py). */
  telegram_live_location?: { active: boolean; until?: string | null; last_at?: string | null } | null;
}

/** Live driver fix from WS `location_update` (or seeded from order fields). */
export interface LiveFix {
  lat: number;
  lng: number;
  at?: string;
  speed_mps?: number | null;
  heading?: number | null;
}

export type OrderStatus =
  | 'new'
  | 'pending'
  | 'approved_by_client'
  | 'in_progress'
  | 'in_transit'
  | 'completed'
  | 'rejected'
  | 'stopped'
  | 'cancelled';

export interface Balance {
  id: number;
  type: 'order' | 'commission';
  base_currency: string;
  available: number;
  reserved: number;
  total: number;
}

export interface BalancesResponse {
  balances: Balance[];
  commission: { enabled: boolean; amount_per_order: number; currency: string };
}

// ---- driver verification ----
export type DocumentType = 'passport' | 'driver_license' | 'vehicle_insurance' | 'tech_inspection' | 'permit';

export interface DriverDocument {
  id: number;
  vehicle: number | null;
  vehicle_number?: string | null;
  document_type: DocumentType;
  document_type_name?: string;
  document_number: string;
  issued_at: string | null;
  expires_at: string;
  is_active: boolean;
  created_at: string;
}

export interface Vehicle {
  id: number;
  make: string;
  model: string;
  number: string;
  photo: string | null;
  /** All angles; the first one is also ``photo``. Missing on older API versions. */
  photos?: { id: number; url: string }[];
  cargo_volume: Num;
  load_capacity: Num;
  body_type: string | null;
  has_adr: boolean;
  is_reefer: boolean;
  is_heavy_haul: boolean;
  is_verified: boolean;
  verification_status: 'pending' | 'approved' | 'rejected' | string;
}

// ---- chat ----
export interface ChatUser {
  id: number;
  first_name: string;
  last_name: string;
  phone?: string;
  avatar: string | null;
}

export interface Message {
  id: number;
  sender: ChatUser;
  text: string | null;
  message_type: 'text' | 'image' | 'file' | 'voice' | 'location' | 'contact' | 'system' | string;
  is_read: boolean;
  is_edited: boolean;
  is_deleted: boolean;
  created_at: string;
  image: string | null;
  file: string | null;
  voice: string | null;
  file_name: string | null;
  location_lat: Num | null;
  location_lng: Num | null;
  location_address: string | null;
  contact_name: string | null;
  contact_phone: string | null;
}

export interface Chat {
  id: number;
  order: { id: number; title: string } | null;
  client: ChatUser;
  driver: ChatUser;
  last_message: { text: string | null; message_type: string; created_at: string; sender_id: number } | null;
  unread_count: number;
  updated_at: string;
  messages?: Message[];
}

// ---- notifications ----
export interface AppNotification {
  id: number;
  notification_type: string;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
  order?: { id: number } | null;
  advertisement?: { id: number } | number | null;
  chat_id?: number | null;
}

// ---- payments ----
export type PaymentMethod = 'click' | 'payme' | 'uzum' | 'mock';

export interface Payment {
  id: number;
  order: number | null;
  purpose: 'order' | 'balance_top_up' | 'completion_fee' | string;
  amount: Num;
  currency: string;
  payment_method: PaymentMethod | string;
  payment_status: 'pending' | 'processing' | 'completed' | 'failed' | 'cancelled' | 'refunded' | string;
  checkout_url: string | null;
  created_at: string;
  paid_at: string | null;
}

export interface CompletionFee {
  id: number;
  order: number | { id: number };
  amount: Num;
  currency: string;
  status: 'pending' | 'paid' | 'waived' | string;
  created_at: string;
}

export interface CompletionFeesResponse {
  summary: { required: boolean; pending_count: number; totals: { currency: string; amount: Num }[] };
  results: CompletionFee[];
}

// ---- ratings & complaints ----
export interface Rating {
  id: number;
  order: { id: number } | number;
  from_user: ChatUser;
  to_user: ChatUser;
  rating: number;
  comment: string;
  created_at: string;
}

export type ComplaintCategory = 'payment' | 'behavior' | 'cargo_damage' | 'communication' | 'other';

export interface Complaint {
  id: number;
  order_id: number;
  from_user: ChatUser;
  to_user: ChatUser;
  category: ComplaintCategory;
  category_display: string;
  description: string;
  status: 'pending' | 'in_review' | 'resolved' | 'dismissed';
  status_display: string;
  created_at: string;
}

export interface TrackPoint {
  id: number;
  lat: string;
  lng: string;
  timestamp: string;
}

/** GET /orders/share/{token}/ — AllowAny public tracking payload. */
export interface PublicTrackingShare {
  order_id: number;
  status_code: OrderStatus | string;
  current_location: { lat: number | null; lng: number | null };
  speed_mps?: number | null;
  heading?: number | null;
  eta_minutes: number | null;
  updated_at: string;
  expires_at: string;
  driver_last_seen_at?: string | null;
}
