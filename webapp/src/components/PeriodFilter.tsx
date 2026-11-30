import { useState } from 'react';
import { t } from '../i18n';

/** Order period, same presets as the mobile app (src/utils/orderPeriod.ts there). */
export interface Period {
  date_from?: string;
  date_to?: string;
}

type Preset = 'all' | '7' | '30' | '90' | 'custom';

export const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function daysAgo(days: number): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - days);
  return ymd(d);
}

export function rangeForPreset(preset: Exclude<Preset, 'custom'>): Period {
  if (preset === 'all') return {};
  return { date_from: daysAgo(Number(preset)), date_to: ymd(new Date()) };
}

/** Next calendar day — for APIs whose date_to is exclusive (compared with midnight). */
export function nextDay(value: string): string {
  const [y, m, d] = value.split('-').map(Number);
  return ymd(new Date(y, m - 1, d + 1));
}

const PRESETS: { id: Exclude<Preset, 'custom'>; label: () => string }[] = [
  { id: 'all', label: () => t('Всё время') },
  { id: '7', label: () => t('7 дней') },
  { id: '30', label: () => t('30 дней') },
  { id: '90', label: () => t('90 дней') },
];

export default function PeriodFilter({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  const [preset, setPreset] = useState<Preset>(() => {
    if (!value.date_from && !value.date_to) return 'all';
    const match = PRESETS.find((p) => p.id !== 'all' && value.date_from === daysAgo(Number(p.id)));
    return match?.id ?? 'custom';
  });

  const pick = (p: Preset) => {
    setPreset(p);
    if (p !== 'custom') onChange(rangeForPreset(p));
  };

  return (
    <div className="period-filter">
      <div className="chips">
        {PRESETS.map((p) => (
          <button key={p.id} className={`chip ${preset === p.id ? 'active' : ''}`} onClick={() => pick(p.id)}>
            {p.label()}
          </button>
        ))}
        <button className={`chip ${preset === 'custom' ? 'active' : ''}`} onClick={() => pick('custom')}>
          {t('Свой период')}
        </button>
      </div>
      {preset === 'custom' && (
        <div className="two">
          <label className="field">
            <span>{t('С даты')}</span>
            <input
              className="input"
              type="date"
              value={value.date_from ?? ''}
              max={value.date_to || undefined}
              onChange={(e) => onChange({ ...value, date_from: e.target.value || undefined })}
            />
          </label>
          <label className="field">
            <span>{t('По дату')}</span>
            <input
              className="input"
              type="date"
              value={value.date_to ?? ''}
              min={value.date_from || undefined}
              onChange={(e) => onChange({ ...value, date_to: e.target.value || undefined })}
            />
          </label>
        </div>
      )}
    </div>
  );
}
