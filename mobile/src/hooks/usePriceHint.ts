import { useEffect, useState } from 'react';
import { advertisementsService } from '../services/advertisementsService';
import { PRICE_HINT_DEBOUNCE_MS, PriceHint, PriceHintCurrency, buildPriceHintParams } from '../utils/priceHint';

/**
 * Debounced price hint for the ad form: asks the server once both cities and a
 * weight are set, and drops stale answers when the inputs change meanwhile.
 */
export function usePriceHint(input: {
  departureCity: number | null | undefined;
  destinationCity: number | null | undefined;
  weight: string;
  currency: PriceHintCurrency;
}): { hint: PriceHint | null; loading: boolean } {
  const params = buildPriceHintParams(input);
  const key = params
    ? `${params.departure_city}:${params.destination_city}:${params.weight}:${params.currency}`
    : null;
  const [state, setState] = useState<{ key: string | null; hint: PriceHint | null; loading: boolean }>({
    key: null,
    hint: null,
    loading: false,
  });

  useEffect(() => {
    if (!params || !key) {
      setState({ key: null, hint: null, loading: false });
      return;
    }
    let cancelled = false;
    setState((prev) => ({ key, hint: prev.key === key ? prev.hint : null, loading: true }));
    const timer = setTimeout(async () => {
      const hint = await advertisementsService.getPriceHint(params);
      if (!cancelled) {
        setState({ key, hint, loading: false });
      }
    }, PRICE_HINT_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // `key` captures every field of `params`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { hint: state.key === key ? state.hint : null, loading: state.key === key && state.loading };
}
