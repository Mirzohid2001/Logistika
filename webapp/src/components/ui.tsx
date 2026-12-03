import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { tg, insideTelegram } from '../telegram';
import { extractMessage, ApiError } from '../api/client';
import { t } from '../i18n';
import Icon, { type IconName } from './Icon';

export function Spinner() {
  return <div className="spinner" role="status" aria-label={t('Загрузка')} />;
}

/** Shimmer placeholder block; size it with width/height or a className. */
export function Skeleton({
  width,
  height = 14,
  radius,
  className = '',
}: {
  width?: number | string;
  height?: number | string;
  radius?: number | string;
  className?: string;
}) {
  return <span className={`skeleton ${className}`} style={{ width, height, borderRadius: radius }} aria-hidden="true" />;
}

/** Placeholder list of cards shaped like the real list rows (route + price, meta line, badge). */
export function SkeletonList({ count = 3, avatar = false }: { count?: number; avatar?: boolean }) {
  return (
    <div role="status" aria-label={t('Загрузка')} aria-busy="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="card skeleton-card">
          <div className="row">
            {avatar && <Skeleton width={44} height={44} radius="50%" />}
            <div className="grow">
              <div className="row between">
                <Skeleton width="55%" height={16} />
                <Skeleton width={72} height={16} />
              </div>
              <Skeleton width="38%" height={12} className="skeleton-gap" />
            </div>
          </div>
          {!avatar && (
            <div className="row between skeleton-gap">
              <Skeleton width={84} height={22} radius={999} />
              <Skeleton width={64} height={12} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** Home dashboard loading: KPI tiles + a couple of list cards. */
export function SkeletonDashboard() {
  return (
    <div className="skeleton-panel" role="status" aria-label={t('Загрузка')} aria-busy="true">
      <div className="stat-grid">
        <div className="card skeleton-card">
          <Skeleton width="40%" height={12} />
          <Skeleton width="70%" height={22} className="skeleton-gap" />
          <Skeleton width="35%" height={10} className="skeleton-gap" />
        </div>
        <div className="card skeleton-card">
          <Skeleton width="40%" height={12} />
          <Skeleton width="50%" height={22} className="skeleton-gap" />
          <Skeleton width="35%" height={10} className="skeleton-gap" />
        </div>
      </div>
      <SkeletonList count={2} />
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  const text =
    error instanceof ApiError ? error.message : error instanceof Error ? error.message : extractMessage(error);
  return (
    <div className="error-box" role="alert">
      <Icon name="alert" size={18} className="box-icon" />
      <span>{text || t('Что-то пошло не так')}</span>
    </div>
  );
}

export function Empty({
  children,
  icon = 'inbox',
  hint,
  action,
}: {
  children: ReactNode;
  icon?: IconName;
  hint?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon name={icon} size={28} />
      </span>
      <div className="empty-text">{children}</div>
      {hint ? <div className="empty-hint">{hint}</div> : null}
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}

/** Top-level screen header: large title with an optional trailing action. */
export function PageHeader({ title, action }: { title: ReactNode; action?: ReactNode }) {
  return (
    <header className="page-header">
      <h1 className="page-title">{title}</h1>
      {action}
    </header>
  );
}

/** Load async data with loading/error state and a reload function. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await fnRef.current());
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void reload(), deps);
  return { data, error, loading, reload, setData };
}

/** Show the native Telegram back button on nested screens (falls back to an in-page link). */
export function BackHeader({ title }: { title: string }) {
  const navigate = useNavigate();
  useEffect(() => {
    const webApp = tg;
    if (!insideTelegram || !webApp) return;
    const back = () => navigate(-1);
    webApp.BackButton.show();
    webApp.BackButton.onClick(back);
    return () => {
      webApp.BackButton.offClick(back);
      webApp.BackButton.hide();
    };
  }, [navigate]);
  return (
    <header className="page-header back">
      {!insideTelegram && (
        <button className="btn icon ghost back-btn" onClick={() => navigate(-1)} aria-label={t('Назад')}>
          <Icon name="chevronLeft" size={24} />
        </button>
      )}
      <h1 className="page-title">{title}</h1>
    </header>
  );
}

let toastSetter: ((text: string | null) => void) | null = null;
export function toast(text: string) {
  toastSetter?.(text);
}
export function ToastHost() {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    toastSetter = setText;
    return () => {
      toastSetter = null;
    };
  }, []);
  useEffect(() => {
    if (!text) return;
    const id = setTimeout(() => setText(null), 2600);
    return () => clearTimeout(id);
  }, [text]);
  return text ? <div className="toast" role="status">{text}</div> : null;
}
