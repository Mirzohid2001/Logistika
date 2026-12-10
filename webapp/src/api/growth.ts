/** Growth features API: repeat cargo, price hint (kept apart from endpoints.ts). */
import { api, ApiError, asPage, type Page } from './client';
import type { Advertisement, Order } from './types';

export interface PriceHint {
  count: number;
  currency: string;
  median: number | string | null;
  p25: number | string | null;
  p75: number | string | null;
  basis: 'orders' | 'ads' | 'none';
  weight_from?: number | string | null;
  weight_to?: number | string | null;
}

export interface PriceHintQuery {
  departure_city: number;
  destination_city: number;
  weight: string | number;
  currency: 'UZS' | 'USD';
}

/** Typical price on a lane. Never throws: 404 (endpoint not deployed) and errors → null. */
export async function getPriceHint(query: PriceHintQuery, signal?: { cancelled: boolean }): Promise<PriceHint | null> {
  try {
    const data = await api<PriceHint>('/advertisements/price-hint/', {
      query: {
        departure_city: query.departure_city,
        destination_city: query.destination_city,
        weight: query.weight,
        currency: query.currency,
      },
    });
    if (signal?.cancelled) return null;
    return data && typeof data === 'object' ? data : null;
  } catch (e) {
    if (!(e instanceof ApiError) && import.meta.env.DEV) console.debug('[price-hint]', e);
    return null;
  }
}

export interface PriceInsight {
  currency: string;
  min_amount: number;
  max_amount: number;
  suggested_amount: number;
  sample_count: number;
  confidence: 'low' | 'medium' | 'high';
}

/** Approximate price of a cargo's lane. Never throws: too little data and errors → null. */
export async function getPriceInsight(ad: Advertisement): Promise<PriceInsight | null> {
  if (!ad.departure_city?.id || !ad.destination_city?.id) return null;
  try {
    const data = await api<PriceInsight & { available: boolean }>('/advertisements/price-insight/', {
      query: {
        from_city: ad.departure_city.id,
        to_city: ad.destination_city.id,
        weight: ad.weight,
        // Telegram posts without a price have no real currency: the server picks it by route.
        currency: ad.source ? undefined : ad.currency,
      },
    });
    return data?.available && data.sample_count >= 3 ? data : null;
  } catch {
    return null;
  }
}

/** Show the hint only with enough data: ≥3 samples, a real basis and numeric quartiles. */
export function usableHint(h: PriceHint | null | undefined): h is PriceHint {
  if (!h || h.basis === 'none' || !(Number(h.count) >= 3)) return false;
  return [h.median, h.p25, h.p75].every((v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)));
}

/** POST /advertisements/reorder-from-order/<order_id>/ → the new (open) advertisement, 201. */
export const reorderFromOrder = (orderId: number) =>
  api<Advertisement>(`/advertisements/reorder-from-order/${orderId}/`, { method: 'POST', body: {}, idempotent: true });

/** Completed order that closed this ad (the reorder endpoint is keyed by order). */
export async function findCompletedOrderForAd(adId: number): Promise<Order | null> {
  const page: Page<Order> = asPage(
    await api<Order[] | Page<Order>>('/orders/', { query: { status: 'completed', page_size: 100 } }),
  );
  return page.results.find((o) => o.advertisement?.id === adId) ?? null;
}
