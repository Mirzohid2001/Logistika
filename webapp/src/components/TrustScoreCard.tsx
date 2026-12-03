import { t } from '../i18n';

const TIER_COLORS: Record<string, string> = {
  bronze: '#CD7F32',
  silver: '#C0C0C0',
  gold: '#FFD700',
  platinum: '#E5E4E2',
};

const TIER_LABELS: Record<string, string> = {
  bronze: 'Bronze',
  silver: 'Silver',
  gold: 'Gold',
  platinum: 'Platinum',
};

interface Props {
  trust_score?: number | string | null;
  trust_tier?: string | null;
}

export default function TrustScoreCard({ trust_score, trust_tier }: Props) {
  const score = trust_score != null ? Number(trust_score) : null;
  if (score == null && !trust_tier) return null;

  const tier = trust_tier?.toLowerCase() ?? '';
  const color = TIER_COLORS[tier] ?? 'var(--accent)';
  const label = TIER_LABELS[tier] ?? trust_tier ?? '';

  return (
    <div className="card" style={{ marginTop: 10 }}>
      <div className="row between">
        <b>{t('Уровень доверия')}</b>
        {label && (
          <span className="badge" style={{ background: color, color: tier === 'gold' ? '#333' : '#fff' }}>
            {label}
          </span>
        )}
      </div>
      {score != null && (
        <div style={{ marginTop: 8 }}>
          <div className="row between small">
            <span className="muted">{t('Рейтинг доверия')}</span>
            <b>{score}/100</b>
          </div>
          <div
            style={{
              marginTop: 6,
              height: 6,
              borderRadius: 3,
              background: 'var(--hairline)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                height: '100%',
                width: `${Math.min(100, Math.max(0, score))}%`,
                background: color,
                borderRadius: 3,
                transition: 'width 0.3s',
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
