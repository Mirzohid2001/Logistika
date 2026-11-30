/**
 * Dispatcher API — the same endpoints the mobile app uses
 * (mobile/src/services/dispatcherService.ts, complaintsService.ts, authService.getDriverDocumentMonitoring).
 */
import { api } from '../../api/client';
import type { Num, Order, User, Vehicle } from '../../api/types';

/** Staff serializers return the full UserSerializer payload. */
export interface StaffUser extends User {
  email?: string;
  is_blocked?: boolean;
  suspended_until?: string | null;
  trust_score?: number;
  trust_tier?: string;
  complaints_received_count?: number;
  complaints_pending_count?: number;
  has_expired_documents?: boolean;
  expired_document_count?: number;
  created_at?: string;
}

export type DOrder = Omit<Order, 'driver' | 'client'> & {
  driver: StaffUser | null;
  client: StaffUser | null;
  updated_at?: string;
  paid_amount?: Num;
  remaining_amount?: Num;
  is_fully_paid?: boolean;
  payment_progress?: number;
  driver_last_seen_at?: string | null;
  active_sos?: unknown;
};

export type AssignmentStatus = 'assigned' | 'reassigned' | 'cancelled' | 'completed';

export interface Assignment {
  id: number;
  dispatcher: StaffUser;
  assigned_driver: StaffUser | null;
  assigned_at: string;
  reassigned_at: string | null;
  status: AssignmentStatus;
  notes: string;
  created_at: string;
}

export interface DispatcherNote {
  id: number;
  dispatcher: StaffUser;
  order: number;
  note: string;
  created_at: string;
}

export type OrderDetail = DOrder & { assignments: Assignment[]; notes: DispatcherNote[] };

export interface Dashboard {
  total_orders: number;
  active_orders: number;
  pending_orders: number;
  problematic_orders: number;
  today_assignments: number;
  my_assignments: number;
}

export interface Statistics {
  scope: 'my' | 'all';
  date_from: string;
  date_to: string;
  total_assignments: number;
  today_assignments: number;
  week_assignments: number;
  month_assignments: number;
  completed_assignments: number;
  active_assignments: number;
  daily_assignments: { date: string; count: number }[];
  monthly_assignments: { month: string; count: number }[];
  status_distribution: Partial<Record<AssignmentStatus, number>>;
}

export interface Analytics {
  orders_by_status: Record<string, { name: string; count: number }>;
  drivers_performance: {
    assigned_driver__id: number;
    assigned_driver__first_name: string;
    assigned_driver__last_name: string;
    total_assignments: number;
    completed: number;
    cancelled: number;
  }[];
  hourly_distribution: { hour: number; count: number }[];
  average_completion_time: number | null;
}

export interface DriverDetail {
  driver: StaffUser;
  vehicles: Vehicle[];
  completed_orders: number;
  active_orders: number;
  total_assignments: number;
}

export interface ClientDetail {
  client: StaffUser;
  total_orders: number;
  completed_orders: number;
  active_orders: number;
  total_spent: number;
  recent_orders: DOrder[];
}

export type ComplaintStatus = 'pending' | 'in_review' | 'resolved' | 'dismissed';
export type ComplaintAction = 'none' | 'warn' | 'suspend_7' | 'suspend_30' | 'block';

export interface StaffComplaint {
  id: number;
  order_id: number;
  from_user: StaffUser;
  to_user: StaffUser;
  category: string;
  category_display: string;
  description: string;
  status: ComplaintStatus;
  status_display: string;
  admin_notes?: string;
  created_at: string;
  updated_at?: string;
}

export interface DocMonitorItem {
  id: number;
  driver_id: number;
  driver_name: string;
  driver_phone: string;
  document_type: string;
  document_type_name: string;
  document_number?: string;
  expires_at: string;
  days_left: number;
  status: 'expired' | 'soon';
  vehicle_number?: string | null;
}

export interface DocMonitor {
  count: number;
  expired_count: number;
  soon_count: number;
  items: DocMonitorItem[];
}

export const Dispatcher = {
  dashboard: () => api<Dashboard>('/dispatcher/dashboard/'),
  orders: (query: { status?: string; search?: string; date_from?: string; date_to?: string } = {}) =>
    api<DOrder[]>('/dispatcher/orders/', { query }),
  order: (id: number | string) => api<OrderDetail>(`/dispatcher/orders/${id}/`),
  assign: (orderId: number, driverId: number, notes = '') =>
    api<Assignment>(`/dispatcher/orders/${orderId}/assign/`, { method: 'POST', body: { driver_id: driverId, notes } }),
  /** Backend looks the record up by the *assignment* id (DispatcherAssignment pk, own assignments only). */
  reassign: (assignmentId: number, driverId: number, notes = '') =>
    api<Assignment>(`/dispatcher/orders/${assignmentId}/reassign/`, {
      method: 'POST',
      body: { driver_id: driverId, notes },
    }),
  cancel: (orderId: number) => api<DOrder>(`/dispatcher/orders/${orderId}/cancel/`, { method: 'POST' }),
  addNote: (orderId: number, note: string) =>
    api<DispatcherNote>(`/dispatcher/orders/${orderId}/note/`, { method: 'POST', body: { note } }),
  drivers: () => api<StaffUser[]>('/dispatcher/drivers/'),
  driver: (id: number | string) => api<DriverDetail>(`/dispatcher/drivers/${id}/`),
  driverOrders: (id: number | string) => api<DOrder[]>(`/dispatcher/drivers/${id}/orders/`),
  clients: () => api<StaffUser[]>('/dispatcher/clients/'),
  client: (id: number | string) => api<ClientDetail>(`/dispatcher/clients/${id}/`),
  clientOrders: (id: number | string) => api<DOrder[]>(`/dispatcher/clients/${id}/orders/`),
  statistics: (query: { scope?: 'my' | 'all'; date_from?: string; date_to?: string }) =>
    api<Statistics>('/dispatcher/statistics/', { query }),
  analytics: (query: { date_from?: string; date_to?: string }) =>
    api<Analytics>('/dispatcher/analytics/', { query }),
  documentMonitoring: (query: { days?: number; severity?: 'all' | 'expired' | 'soon' }) =>
    api<DocMonitor>('/auth/driver-documents/monitoring/', { query }),
};

export const StaffComplaints = {
  list: (query: { status?: string; order_id?: number } = {}) =>
    api<StaffComplaint[]>('/ratings/complaints/staff/', { query }),
  resolve: (id: number, body: { status: 'in_review' | 'resolved' | 'dismissed'; admin_notes?: string; action?: ComplaintAction }) =>
    api<StaffComplaint>(`/ratings/complaints/${id}/resolve/`, { method: 'POST', body }),
};

/** Statuses where the backend refuses to change the driver (trip started or order closed). */
export const DRIVER_LOCKED = new Set(['in_progress', 'in_transit', 'completed', 'cancelled', 'rejected', 'stopped']);
export const CLOSED = new Set(['completed', 'cancelled']);

/** YYYY-MM-DD in local time, `days` ago. */
export function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
