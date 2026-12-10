import { useEffect, useState } from 'react';
import { getPriceHint, usableHint, type PriceHint as Hint } from '../api/growth';
import { money } from '../format';
import { t } from '../i18n';
import { haptic } from '../telegram';
import Icon from './Icon';

const DEBOUNCE_MS = 600;

/**
 * "Обычно на этом направлении: 1,8–2,4 млн (медиана 2,1 млн), по 12 рейсам" with a
 * one-tap "Подставить". Silent when the lane has too little data or the API fails.
 */
export default function PriceHint({
  departureCity,
  destinationCity,
  weight,
  currency,
  onApply,
}: {
  departureCity: number | '';
  destinationCity: number | '';
  weight: string;
  currency: 'UZS' | 'USD';
  onApply: (amount: string) => void;
}) {
  const [hint, setHint] = useState<Hint | null>(null);
  const ready = Boolean(departureCity && destinationCity && Number(weight) > 0);

  useEffect(() => {
    if (!ready) {
      setHint(null);
      return;
    }
    const signal = { cancelled: false };
    const timer = window.setTimeout(async () => {
      const next = await getPriceHint(
        { departure_city: Number(departureCity), destination_city: Number(destinationCity), weight, currency },
        signal,
      );
      if (!signal.cancelled) setHint(next);
    }, DEBOUNCE_MS);
    return () => {
      signal.cancelled = true;
      window.clearTimeout(timer);
    };
  }, [ready, departureCity, destinationCity, weight, currency]);

  if (!ready || !usableHint(hint)) return null;
  // A stale answer for the other currency must not be offered as this field's value.
  if (hint.currency && hint.currency !== currency) return null;
  const cur = currency;
  const median = Number(hint.median);
  const rounded = cur === 'USD' ? Math.round(median * 100) / 100 : Math.round(median);
  const vars = {
    from: money(hint.p25, cur),
    to: money(hint.p75, cur),
    median: money(hint.median, cur),
    n: hint.count,
  };

  return (
    <div className="notice" style={{ marginTop: 10, marginBottom: 0 }}>
      <div className="row" style={{ gap: 6, alignItems: 'flex-start' }}>
        <Icon name="chart" size={16} />
        <span className="small grow">
          {hint.basis === 'ads'
            ? t('Обычно на этом направлении: {from}–{to} (медиана {median}), по {n} объявлениям', vars)
            : t('Обычно на этом направлении: {from}–{to} (медиана {median}), по {n} рейсам', vars)}
        </span>
      </div>
      <button
        type="button"
        className="btn secondary sm mt-2"
        onClick={() => {
          haptic('light');
          onApply(String(rounded));
        }}
      >
        {t('Подставить {amount}', { amount: money(rounded, cur) })}
      </button>
    </div>
  );
}
