import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BackHeader, Empty, ErrorBox, Spinner, toast } from '../../components/ui';
import { date } from '../../format';
import { t } from '../../i18n';
import { haptic, insideTelegram } from '../../telegram';
import { Updater, type ExportRow } from './api';
import { Bars, UPDATE_TYPE } from './shared';

/** Same columns, in the same order, as the backend's CSV writer. */
const COLUMNS: (keyof ExportRow)[] = ['id', 'order_id', 'update_type', 'old_value', 'new_value', 'description', 'created_at'];
const PREVIEW = 50;

function csvCell(value: unknown): string {
  const s = value == null ? '' : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(rows: ExportRow[]): string {
  return [COLUMNS.join(','), ...rows.map((r) => COLUMNS.map((c) => csvCell(r[c])).join(','))].join('\r\n') + '\r\n';
}

const today = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** UTF-8 BOM so Excel opens Cyrillic/Uzbek text correctly. */
const csvBlob = (csv: string) => new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' });

function saveFile(csv: string, name: string) {
  const url = URL.createObjectURL(csvBlob(csv));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Some Telegram WebViews block the async clipboard API — fall back to a hidden textarea.
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

/** Python repr "{'lat': 40.1, 'lng': 67.8}" → "lat: 40.1, lng: 67.8" for the on-screen preview only. */
const pretty = (v: string) => (v ? v.replace(/^\{|\}$/g, '').replace(/'/g, '') : '—');

/**
 * Export of the operator's own update log (mobile UpdaterExportScreen).
 * Data comes from GET /updater/export/; the file is assembled in the browser.
 */
export default function Export() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [rows, setRows] = useState<ExportRow[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [showRaw, setShowRaw] = useState(false);

  const csv = useMemo(() => (rows ? toCsv(rows) : ''), [rows]);
  const fileName = `updater_logs_${today()}.csv`;
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const byType = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rows ?? []) counts.set(r.update_type, (counts.get(r.update_type) ?? 0) + 1);
    return [...counts.entries()].map(([k, v]) => ({ label: UPDATE_TYPE[k] ?? k, value: v }));
  }, [rows]);
  const orderCount = useMemo(() => new Set((rows ?? []).map((r) => r.order_id)).size, [rows]);

  const load = async () => {
    if (from && to && from > to) {
      setError(new Error(t('Дата «с» позже даты «по»')));
      return;
    }
    setLoading(true);
    setError(null);
    setShowRaw(false);
    try {
      const res = await Updater.exportLogs({ date_from: from || undefined, date_to: to || undefined });
      setRows(Array.isArray(res?.data) ? res.data : []);
      haptic('success');
    } catch (e) {
      haptic('error');
      setError(e);
    } finally {
      setLoading(false);
    }
  };

  const download = () => {
    saveFile(csv, fileName);
    haptic('success');
  };

  const copy = async () => {
    if (await copyText(csv)) {
      haptic('success');
      toast(t('CSV скопирован в буфер обмена'));
    } else {
      haptic('error');
      setShowRaw(true);
      toast(t('Не удалось скопировать — выделите текст вручную'));
    }
  };

  const share = async () => {
    try {
      const file = new File([csvBlob(csv)], fileName, { type: 'text/csv' });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: fileName });
      } else {
        await navigator.share({ title: fileName, text: csv });
      }
    } catch (e) {
      if ((e as { name?: string })?.name !== 'AbortError') setError(e);
    }
  };

  return (
    <div className="page">
      <BackHeader title={t('Экспорт журнала')} />

      <div className="card">
        <p className="muted small" style={{ margin: '0 4px 12px' }}>
          {t('Выгрузка ваших обновлений заказов (статус, местоположение) в CSV — открывается в Excel и Google Таблицах.')}
        </p>
        <div className="two">
          <label className="field">
            <span>{t('С даты')}</span>
            <input className="input" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="field">
            <span>{t('По дату')}</span>
            <input className="input" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        <p className="muted small" style={{ margin: '0 4px 12px' }}>
          {t('Без дат выгружается весь журнал.')}
        </p>
        <ErrorBox error={error} />
        <button className="btn block" disabled={loading} onClick={load}>
          {loading ? t('Загружаем…') : rows ? t('Обновить данные') : t('Сформировать выгрузку')}
        </button>
      </div>

      {loading && !rows ? (
        <Spinner />
      ) : rows ? (
        rows.length ? (
          <>
            <div className="section-title">{t('Итого')}</div>
            <div className="card">
              <div className="op-grid">
                <div className="op-tile">
                  <div className="op-tile-value">{rows.length}</div>
                  <div className="op-tile-label">{t('Записей')}</div>
                </div>
                <div className="op-tile">
                  <div className="op-tile-value">{orderCount}</div>
                  <div className="op-tile-label">{t('Заказов')}</div>
                </div>
              </div>
              {byType.length > 0 && (
                <div style={{ marginTop: 12 }}>
                  <Bars items={byType} />
                </div>
              )}
              <div className="btn-row op-wrap-row">
                {!insideTelegram && (
                  <button className="btn" onClick={download}>
                    {t('Скачать CSV')}
                  </button>
                )}
                <button className={`btn ${insideTelegram ? '' : 'secondary'}`} onClick={copy}>
                  {t('Копировать CSV')}
                </button>
                {canShare && (
                  <button className="btn secondary" onClick={share}>
                    {t('Поделиться')}
                  </button>
                )}
              </div>
              {insideTelegram && (
                <p className="muted small" style={{ margin: '10px 4px 0' }}>
                  {t('Telegram не сохраняет файлы из мини-приложения: скопируйте CSV или поделитесь им, затем вставьте в Excel или Google Таблицы.')}
                </p>
              )}
              <button className="btn ghost" style={{ marginTop: 8 }} onClick={() => setShowRaw((v) => !v)}>
                {showRaw ? t('Скрыть текст CSV') : t('Показать текст CSV')}
              </button>
              {showRaw && (
                <textarea
                  className="input op-csv"
                  readOnly
                  value={csv}
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label={t('Текст CSV')}
                />
              )}
            </div>

            <div className="section-title">
              {rows.length > PREVIEW
                ? t('Первые {n} из {total}', { n: PREVIEW, total: rows.length })
                : t('Записи ({n})', { n: rows.length })}
            </div>
            {rows.slice(0, PREVIEW).map((r) => (
              <div key={r.id} className="card">
                <div className="row between">
                  <Link to={`/orders/${r.order_id}`}>
                    <b>{t('Заказ №{id}', { id: r.order_id })}</b>
                  </Link>
                  <span className="badge">{UPDATE_TYPE[r.update_type] ?? r.update_type}</span>
                </div>
                <div className="small" style={{ marginTop: 6, wordBreak: 'break-word' }}>
                  {pretty(r.old_value)} → {pretty(r.new_value)}
                </div>
                {r.description && <div className="muted small" style={{ marginTop: 4 }}>{r.description}</div>}
                <div className="meta">
                  <span>{date(r.created_at.replace(' ', 'T'), true)}</span>
                </div>
              </div>
            ))}
          </>
        ) : (
          <Empty>{t('За выбранный период записей нет')}</Empty>
        )
      ) : null}
    </div>
  );
}
