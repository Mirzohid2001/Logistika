import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { tg, insideTelegram } from '../telegram';
import { extractMessage, ApiError } from '../api/client';
import { t } from '../i18n';

export function Spinner() {
  return <div className="spinner" aria-label={t('Загрузка')} />;
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  const text =
    error instanceof ApiError ? error.message : error instanceof Error ? error.message : extractMessage(error);
  return <div className="error-box">{text || t('Что-то пошло не так')}</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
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
    <div className="row" style={{ marginBottom: 6 }}>
      {!insideTelegram && (
        <button className="btn ghost" onClick={() => navigate(-1)} aria-label={t('Назад')}>
          ←
        </button>
      )}
      <h1 className="page-title" style={{ margin: '4px 0' }}>
        {title}
      </h1>
    </div>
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
