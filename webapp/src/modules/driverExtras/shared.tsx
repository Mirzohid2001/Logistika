import type { ReactNode } from 'react';
import { lang, t } from '../../i18n';

/** "3,8 млн" / "450 тыс" — short labels above chart bars. */
export function compact(value: number): string {
  const abs = Math.abs(value);
  const fmt = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
  if (abs >= 1_000_000) return t('{n} млн', { n: fmt(value / 1_000_000) });
  if (abs >= 1_000) return t('{n} тыс', { n: fmt(Math.round(value / 1_000)) });
  return fmt(value);
}

export interface Bar {
  key: string;
  label: string;
  value: number;
  /** Text above the bar; omit to hide. */
  caption?: string;
}

/** Simple CSS bar chart (no dependencies); the tallest bar is highlighted. */
export function BarChart({ bars, dense = false, title }: { bars: Bar[]; dense?: boolean; title: string }) {
  const max = Math.max(...bars.map((b) => b.value), 0);
  return (
    <div className={`dx-chart${dense ? ' dense' : ''}`} role="img" aria-label={title}>
      {bars.map((b) => {
        const pct = max > 0 ? (b.value / max) * 100 : 0;
        const cls = b.value <= 0 ? 'zero' : b.value === max ? 'peak' : '';
        return (
          <div key={b.key} className="dx-col" title={`${b.label}: ${b.caption ?? b.value}`}>
            {b.caption !== undefined && <span className="dx-val">{b.value > 0 ? b.caption : ''}</span>}
            <div className={`dx-bar ${cls}`} style={{ height: `${Math.max(pct * 0.78, 2)}%` }} />
            <span className="dx-label">{b.label}</span>
          </div>
        );
      })}
    </div>
  );
}

export function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: 'success' | 'warning' | 'accent' }) {
  return (
    <div className="dx-stat">
      <div className="muted">{label}</div>
      <b className={tone}>{value}</b>
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <label className="dx-switch">
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span />
    </label>
  );
}

/** ISO weekday 1..7 → short label. */
export const WEEKDAYS: Record<number, string> = {
  1: t('Пн'),
  2: t('Вт'),
  3: t('Ср'),
  4: t('Чт'),
  5: t('Пт'),
  6: t('Сб'),
  7: t('Вс'),
};

export const hourLabel = (h: number | null | undefined) =>
  h === null || h === undefined ? null : `${String(h).padStart(2, '0')}:00`;

const UZ_MONTHS_SHORT = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek'];
const UZ_WEEKDAYS_SHORT = ['Ya', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh'];

/** "2026-11" → "нояб." / "noy" */
export function monthShort(ym: string): string {
  const m = Number(ym.split('-')[1]) - 1;
  if (!(m >= 0 && m < 12)) return ym;
  if (lang === 'uz') return UZ_MONTHS_SHORT[m];
  return new Date(2024, m, 1).toLocaleDateString('ru-RU', { month: 'short' });
}

/** "2026-11-26" → "чт" / "Pa" (parsed as a local date, not UTC). */
export function weekdayShort(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  if (Number.isNaN(date.getTime())) return ymd;
  if (lang === 'uz') return UZ_WEEKDAYS_SHORT[date.getDay()];
  return date.toLocaleDateString('ru-RU', { weekday: 'short' });
}

export const dayOfMonth = (ymd: string) => String(Number(ymd.split('-')[2]) || ymd);

/** Local "YYYY-MM-DD" for `daysAgo` days back. */
export function isoDate(daysAgo = 0): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Parse a user-typed number ("1 500 000", "1,5") or return null when empty/invalid. */
export function parseAmount(raw: string): number | null {
  const s = raw.replace(/\s+/g, '').replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
