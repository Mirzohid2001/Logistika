import { useState } from 'react';
import type { Advertisement } from '../api/types';
import { money, route, weight } from '../format';
import { t } from '../i18n';
import { miniAppLink, shareLink } from '../share';
import Icon from './Icon';

/** "Поделиться" for a Mini App deep link (start_param such as ad_12). */
export default function ShareButton({
  param,
  text,
  title,
  className = 'btn secondary sm',
  label,
}: {
  param: string;
  text?: string;
  title?: string;
  className?: string;
  label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const onClick = async () => {
    setBusy(true);
    try {
      await shareLink({ url: miniAppLink(param), text, title });
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" className={className} disabled={busy} onClick={onClick}>
      <Icon name="send" size={16} />
      {label ?? t('Поделиться')}
    </button>
  );
}

/** Share text for a cargo: "Груз: Ташкент → Самарканд, 5 т, 2 000 000 сум". */
export function adShareText(ad: Pick<Advertisement, 'departure_city' | 'destination_city' | 'weight' | 'proposed_cost' | 'currency'>) {
  const r = route(ad);
  return t('Груз: {from} → {to}, {weight}, {price}', {
    from: r.from,
    to: r.to,
    weight: weight(ad.weight),
    price: money(ad.proposed_cost, ad.currency),
  });
}

/** Share button for a cargo card/detail (deep link ad_<id>). */
export function ShareAdButton({ ad, className }: { ad: Advertisement; className?: string }) {
  return <ShareButton param={`ad_${ad.id}`} text={adShareText(ad)} title={t('Груз №{id}', { id: ad.id })} className={className} />;
}
