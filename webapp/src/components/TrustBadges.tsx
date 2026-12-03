import { t, tMap } from '../i18n';
import Icon from './Icon';

const TIER_LABELS = tMap({ bronze: 'Бронза', silver: 'Серебро', gold: 'Золото', platinum: 'Платина' });
type Tier = keyof typeof TIER_LABELS;

const TIER_STYLE: Record<Tier, { background: string; color: string }> = {
  bronze: { background: 'rgba(205, 127, 50, 0.16)', color: '#9A5B1E' },
  silver: { background: 'rgba(140, 140, 150, 0.18)', color: '#5E6470' },
  gold: { background: 'rgba(230, 180, 0, 0.18)', color: '#8A6A00' },
  platinum: { background: 'rgba(90, 120, 160, 0.16)', color: '#3F5A7A' },
};

/**
 * Compact trust marks for a counterpart: "Проверен" when verified and the trust tier
 * (Бронза / Серебро / Золото / Платина) when the API sends one. Renders nothing otherwise.
 */
export default function TrustBadges({
  user,
  compact = false,
}: {
  user?: { is_verified?: boolean | null; trust_tier?: string | null } | null;
  /** Icon-only verified mark (for dense list cards). */
  compact?: boolean;
}) {
  if (!user) return null;
  const tierKey = user.trust_tier?.toLowerCase() as Tier | undefined;
  const tier = tierKey && tierKey in TIER_LABELS ? tierKey : null;
  if (!user.is_verified && !tier) return null;
  return (
    <span className="trust-badges" style={{ display: 'inline-flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
      {user.is_verified &&
        (compact ? (
          <span className="badge success plain" title={t('Проверен')} aria-label={t('Проверен')} style={{ padding: '3px 5px' }}>
            <Icon name="check" size={12} strokeWidth={2.6} />
          </span>
        ) : (
          <span className="badge success plain">
            <Icon name="check" size={12} strokeWidth={2.6} />
            {t('Проверен')}
          </span>
        ))}
      {tier && (
        <span className="badge plain" style={TIER_STYLE[tier]}>
          <Icon name="shield" size={12} />
          {TIER_LABELS[tier]}
        </span>
      )}
    </span>
  );
}
