/**
 * Operator ("updater" in the API) endpoints — the same ones the mobile app calls
 * (mobile/src/services/updaterService.ts, complaintsService.ts staff part).
 */
import { api } from '../../api/client';
import type { ChatUser, Complaint, Num, Order, OrderStatus, TrackPoint } from '../../api/types';

/** OrderSerializer as returned by /updater/* (superset of the marketplace Order type). */
export interface OpOrder extends Order {
  current_location_lat?: Num | null;
  current_location_lng?: Num | null;
  current_speed_mps?: number | null;
  updated_at?: string;
  driver_last_seen_at?: string | null;
  driver_presence?: { status?: string; age_seconds?: number | null; last_seen_at?: string | null } | null;
  tracking_summary?: {
    status?: string;
    speed_kmh?: number | null;
    progress_percent?: number | null;
    remaining_distance_km?: number | null;
    total_stop_minutes?: number | null;
    alert_level?: 'warning' | 'critical' | string | null;
    alert_message?: string | null;
  } | null;
  distance_summary?: { planned_distance_km?: number | null; tracked_distance_km?: number | null } | null;
  active_sos?: unknown;
  paid_amount?: Num | null;
  remaining_amount?: Num | null;
  is_fully_paid?: boolean;
}

export interface Dashboard {
  pending_updates: number;
  active_tracking: number;
  today_updates: number;
  week_updates: number;
}

export type UpdateType = 'status' | 'location' | 'payment' | 'other';

export interface UpdateLog {
  id: number;
  updater: ChatUser | null;
  order: OpOrder;
  update_type: UpdateType;
  old_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
  description: string | null;
  created_at: string;
}

export interface Statistics {
  total_updates: number;
  today_updates: number;
  week_updates: number;
  month_updates: number;
  status_updates: number;
  location_updates: number;
  payment_updates: number;
  daily_updates: { date: string; count: number }[];
  monthly_updates: { month: string; count: number }[];
}

export interface Analytics {
  updates_by_type: Partial<Record<UpdateType, number>>;
  orders_updated: number;
  hourly_distribution: { hour: number; count: number }[];
}

export interface MonitoredPayment {
  id: number;
  user: number;
  order: number | null;
  purpose: string;
  amount: Num;
  currency: string;
  payment_method: string;
  payment_status: string;
  transaction_id?: string | null;
  created_at: string;
  paid_at: string | null;
  is_refunded?: boolean;
  refund_amount?: Num | null;
}

export interface StaffComplaint extends Complaint {
  admin_notes?: string;
  updated_at?: string;
}

export type ComplaintStatus = StaffComplaint['status'];
export type ResolveAction = 'none' | 'warn' | 'suspend_7' | 'suspend_30' | 'block';

/**
 * POST /updater/bulk-operations/. Payment ('update_payment') is deliberately not offered:
 * the backend always refuses it (order payment is not on the platform).
 */
export type BulkAction = 'update_status' | 'update_location';
export interface BulkRequest {
  order_ids: number[];
  action: BulkAction;
  status_code?: OrderStatus;
  lat?: number;
  lng?: number;
  description?: string;
}
/** Ids that do not exist are silently skipped by the backend (in neither list). */
export interface BulkResult {
  success: number[];
  failed: { order_id: number; error: unknown }[];
}

/** One row of GET /updater/export/ (the caller's own update log). */
export interface ExportRow {
  id: number;
  order_id: number;
  update_type: UpdateType | string;
  /** Python repr of the dict, e.g. "{'status': 'new'}" — kept verbatim like the backend CSV. */
  old_value: string;
  new_value: string;
  description: string;
  /** "YYYY-MM-DD HH:MM:SS" in server time. */
  created_at: string;
}
export interface ExportResponse {
  data: ExportRow[];
  format?: string;
  message?: string;
}

export const Updater = {
  dashboard: () => api<Dashboard>('/updater/dashboard/'),
  pendingUpdates: () => api<OpOrder[]>('/updater/pending-updates/'),
  activeTracking: () => api<OpOrder[]>('/updater/active-tracking/'),
  problematic: () => api<OpOrder[]>('/updater/problematic-orders/'),
  tracking: (id: number | string) => api<{ order: OpOrder; tracks: TrackPoint[] }>(`/updater/orders/${id}/tracking/`),
  updateStatus: (id: number, status_code: OrderStatus, description = '') =>
    api<OpOrder>(`/updater/orders/${id}/update-status/`, { method: 'POST', body: { status_code, description } }),
  updateLocation: (id: number, lat: number, lng: number, description = '') =>
    api<OpOrder>(`/updater/orders/${id}/update-location/`, {
      method: 'POST',
      // The serializer accepts at most 6 decimal places.
      body: { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)), description },
    }),
  logs: (query: { order_id?: number | string; update_type?: string; date_from?: string; date_to?: string } = {}) =>
    api<UpdateLog[]>('/updater/logs/', { query }),
  orderHistory: (query: { order_id?: number | string; date_from?: string; date_to?: string } = {}) =>
    api<OpOrder[]>('/updater/order-history/', { query }),
  paymentMonitoring: () => api<MonitoredPayment[]>('/updater/payment-monitoring/'),
  statistics: () => api<Statistics>('/updater/statistics/'),
  analytics: (query: { date_from?: string; date_to?: string } = {}) =>
    api<Analytics>('/updater/analytics/', { query }),
  bulkOperations: (body: BulkRequest) =>
    api<BulkResult>('/updater/bulk-operations/', { method: 'POST', body }),
  /**
   * GET /updater/export/ — the same endpoint the mobile export screen calls, but WITHOUT
   * `format`: DRF treats `?format=` as its renderer override, so `format=csv` and
   * `format=excel` both answer 404. Without it the view returns its JSON branch
   * ({data: rows}) and the CSV is built client-side with the backend's column order.
   */
  exportLogs: (query: { date_from?: string; date_to?: string } = {}) =>
    api<ExportResponse>('/updater/export/', { query }),
};

export const StaffComplaints = {
  list: (query: { status?: string; order_id?: number | string } = {}) =>
    api<StaffComplaint[]>('/ratings/complaints/staff/', { query }),
  resolve: (id: number, body: { status: Exclude<ComplaintStatus, 'pending'>; admin_notes?: string; action?: ResolveAction }) =>
    api<StaffComplaint>(`/ratings/complaints/${id}/resolve/`, { method: 'POST', body }),
};
