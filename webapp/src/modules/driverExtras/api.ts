/**
 * Driver extras API — the same endpoints the mobile app uses
 * (mobile/src/services/userService.ts, ordersService.ts, authService.ts, advertisementsService.ts).
 */
import { api } from '../../api/client';
import type { Advertisement, Place } from '../../api/types';

// ---------- earnings & analytics ----------

/** GET /users/earnings/ */
export interface Earnings {
  completed_orders: number;
  settled_orders?: number;
  total_earnings: number;
  available_balance?: number;
  held_balance?: number;
  reserved_payouts?: number;
  disputed_orders?: number;
  earnings_source?: string;
  platform_payments_enabled?: boolean;
}

/** GET /orders/statistics/driver/ */
export interface DriverStatistics {
  date_from?: string;
  date_to?: string;
  total_earnings: number;
  completed_orders: number;
  settled_orders?: number;
  pending_orders: number;
  in_progress_orders: number;
  avg_order_amount: number;
  earnings_today: number;
  earnings_week: number;
  earnings_month: number;
  daily_earnings: { date: string; earnings: number }[];
  monthly_earnings: { month: string; earnings: number }[];
}

/** GET /users/analytics/?type=driver */
export interface AdvancedAnalytics {
  earnings_analysis?: {
    total_earnings: number;
    total_payments: number;
    average_per_order: number;
    daily_earnings: { date: string; earnings: number }[];
  };
  best_times?: {
    hourly_distribution: { hour: number; count: number }[];
    best_hour: number | null;
  };
  best_routes?: { from: string; to: string; count: number; total_earnings?: number; total_cost?: number }[];
}

export type PayoutStatus = 'pending' | 'paid' | 'rejected';
export interface PayoutRequest {
  id: number;
  amount: number;
  bank_details: string;
  status: PayoutStatus | string;
  admin_note?: string;
  created_at: string;
  updated_at?: string;
}

export const EarningsApi = {
  summary: () => api<Earnings>('/users/earnings/'),
  statistics: (date_from?: string, date_to?: string) =>
    api<DriverStatistics>('/orders/statistics/driver/', { query: { date_from, date_to } }),
  analytics: (date_from?: string, date_to?: string) =>
    api<AdvancedAnalytics>('/users/analytics/', { query: { type: 'driver', date_from, date_to } }),
  payouts: () =>
    api<{ available_balance: number; total_earnings: number; results: PayoutRequest[] }>('/auth/payout-requests/'),
  requestPayout: (amount: number, bank_details: string) =>
    api<PayoutRequest>('/auth/payout-requests/', { method: 'POST', body: { amount, bank_details } }),
};

// ---------- availability, lanes, matches ----------

export interface DriverAvailability {
  status: 'available' | 'busy' | 'scheduled' | string;
  effective: 'available' | 'busy' | 'scheduled' | 'on_trip' | string;
  available_from?: string | null;
  current_city_id?: number | null;
  current_city?: string;
  note?: string;
  on_trip?: boolean;
  active_order_id?: number | null;
  anchor_city_id?: number | null;
  anchor_reason?: string | null;
}

export interface DriverLane {
  id: number;
  departure_city_id: number;
  destination_city_id: number;
  departure_city: string;
  destination_city: string;
  weekdays: number[];
  time_from_hour?: number | null;
  time_to_hour?: number | null;
  include_backhaul: boolean;
  is_active: boolean;
}

export interface LaneInput {
  departure_city: number;
  destination_city: number;
  weekdays: number[];
  include_backhaul: boolean;
  time_from_hour: number | null;
  time_to_hour: number | null;
}

export interface DriverMatch {
  advertisement_id: number;
  title: string;
  departure_city: string;
  destination_city: string;
  weight: number;
  proposed_cost?: number | string | null;
  currency?: 'UZS' | 'USD' | string;
  cargo_category: string;
  match_score: number;
  match_reason: string;
  reasons?: string[];
  is_backhaul?: boolean;
  required_body_type?: string;
  requires_adr?: boolean;
  requires_reefer?: boolean;
  is_heavy?: boolean;
}

export interface MatchesResponse {
  available: boolean;
  anchor_city_id?: number | null;
  anchor_reason?: string | null;
  matches: DriverMatch[];
  message?: string;
  availability?: DriverAvailability;
  lanes?: DriverLane[];
  vehicle?: { id: number; make?: string; model?: string; body_type?: string } | null;
}

export const MatchingApi = {
  availability: () => api<DriverAvailability>('/advertisements/driver/availability/'),
  updateAvailability: (body: {
    status?: 'available' | 'busy' | 'scheduled';
    available_from?: string | null;
    current_city?: number | null;
    note?: string;
  }) => api<DriverAvailability>('/advertisements/driver/availability/', { method: 'PATCH', body }),
  lanes: () => api<{ lanes: DriverLane[] }>('/advertisements/driver/lanes/'),
  createLane: (body: LaneInput) =>
    api<DriverLane>('/advertisements/driver/lanes/', { method: 'POST', body }),
  updateLane: (
    id: number,
    body: Partial<Pick<DriverLane, 'weekdays' | 'include_backhaul' | 'is_active' | 'time_from_hour' | 'time_to_hour'>>,
  ) => api<DriverLane>(`/advertisements/driver/lanes/${id}/`, { method: 'PATCH', body }),
  removeLane: (id: number) => api(`/advertisements/driver/lanes/${id}/`, { method: 'DELETE' }),
  matches: (limit?: number) => api<MatchesResponse>('/advertisements/for-driver/', { query: { limit } }),
  backhaul: (limit?: number) =>
    api<MatchesResponse>('/advertisements/backhaul-matches/', { query: { limit } }),
};

// ---------- saved searches & favorites ----------

export interface SavedSearch {
  id: number;
  name: string;
  query: string;
  departure_city: Place | null;
  destination_city: Place | null;
  min_weight: string | number | null;
  max_weight: string | number | null;
  min_cost: string | number | null;
  max_cost: string | number | null;
  filters: { cargo_category?: string; [key: string]: unknown } | null;
  alerts_enabled: boolean;
  created_at: string;
  updated_at?: string;
}

export interface SavedSearchInput {
  name: string;
  query?: string;
  departure_city?: number | null;
  destination_city?: number | null;
  min_weight?: number | null;
  max_weight?: number | null;
  min_cost?: number | null;
  max_cost?: number | null;
  filters?: Record<string, unknown>;
  alerts_enabled?: boolean;
}

export interface Favorite {
  id: number;
  advertisement: Advertisement;
  created_at: string;
}

export const SavedSearchApi = {
  list: () => api<SavedSearch[]>('/advertisements/saved-searches/'),
  get: (id: number | string) => api<SavedSearch>(`/advertisements/saved-searches/${id}/`),
  create: (body: SavedSearchInput) =>
    api<SavedSearch>('/advertisements/saved-searches/create/', { method: 'POST', body }),
  update: (id: number, body: Partial<SavedSearchInput>) =>
    api<SavedSearch>(`/advertisements/saved-searches/${id}/`, { method: 'PUT', body }),
  remove: (id: number) => api(`/advertisements/saved-searches/${id}/`, { method: 'DELETE' }),
  apply: (id: number | string) => api<Advertisement[]>(`/advertisements/saved-searches/${id}/apply/`),
};

export const FavoritesApi = {
  list: () => api<Favorite[]>('/advertisements/favorites/'),
  add: (advertisementId: number) =>
    api<Favorite>(`/advertisements/${advertisementId}/favorite/`, { method: 'POST', body: {} }),
  /** `id` is the favorite row id, not the advertisement id. */
  remove: (favoriteId: number) => api(`/advertisements/favorites/${favoriteId}/`, { method: 'DELETE' }),
};
