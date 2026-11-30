import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BackHeader, Empty, ErrorBox, Spinner, toast } from '../../components/ui';
import { haptic, insideTelegram } from '../../telegram';
import { t, tMap } from '../../i18n';
import { Dispatcher, isoDaysAgo, type ExportRow } from './api';

const COLUMNS: (keyof ExportRow)[] = ['id', 'order_id', 'driver', 'driver_phone', 'status', 'assigned_at', 'notes'];
const STATUS = tMap({ assigned: 'Назначен', reassigned: 'Переназначен', cancelled: 'Отменён', completed: 'Выполнен' } as Record<string, string>);
const PRESETS = [
  { key: '7', days: 7, label: t('7 дней') },
  { key: '30', days: 30, label: t('30 дней') },
  { key: '90', days: 90, label: t('90 дней') },
  { key: 'all', days: null, label: t('Всё время') },
] as const;

/** Same columns as the backend's own CSV writer; UTF-8 BOM so Excel opens Cyrillic correctly. */
function toCsv(rows: ExportRow[]): string {
  const cell = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + [COLUMNS.join(','), ...rows.map((r) => COLUMNS.map((c) => cell(r[c])).join(','))].join('\r\n') + '\r\n';
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older WebViews: hidden textarea fallback.
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

/**
 * Export of this dispatcher's assignments (GET /dispatcher/export/).
 * The rows come as JSON and the CSV is built here: the backend's `?format=` switch collides with DRF
 * format negotiation (404), and Telegram WebViews can't save an authenticated download anyway.
 * Outside Telegram the file is saved via Blob + <a download>; inside Telegram it is copied/shared.
 */
export default function Export() {
  const [from, setFrom] = useState(isoDaysAgo(30));
  const [to, setTo] = useState(isoDaysAgo(0));
  const [rows, setRows] = useState<ExportRow[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const preset = (days: number | null) => {
    setFrom(days == null ? '' : isoDaysAgo(days));
    setTo(days == null ? '' : isoDaysAgo(0));
    setRows(null);
  };

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await Dispatcher.exportAssignments({ date_from: from || undefined, date_to: to || undefined });
      setRows(res.data ?? []);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  };

  const fileName = `dispatcher_assignments_${from || 'all'}_${to || isoDaysAgo(0)}.csv`;
  const csv = rows ? toCsv(rows) : '';
  const canShareFile = (() => {
    try {
      return typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File([''], 'x.csv', { type: 'text/csv' })] });
    } catch {
      return false;
    }
  })();

  const download = () => {
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    haptic('success');
  };
  const copy = async () => {
    const ok = await copyText(csv);
    haptic(ok ? 'success' : 'error');
    toast(ok ? t('CSV скопирован в буфер обмена') : t('Не удалось скопировать'));
  };
  const share = async () => {
    try {
      await navigator.share({ files: [new File([csv], fileName, { type: 'text/csv' })], title: fileName });
    } catch {
      /* cancelled */
    }
  };

  return (
    <div className="page">
      <BackHeader title={t('Экспорт назначений')} />

      <div className="card">
        <div className="chips">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              className={`chip ${(p.days == null ? !from && !to : from === isoDaysAgo(p.days) && to === isoDaysAgo(0)) ? 'active' : ''}`}
              onClick={() => preset(p.days)}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="two">
          <label className="field">
            <span>{t('С')}</span>
            <input className="input" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="field">
            <span>{t('По')}</span>
            <input className="input" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        <div className="muted small" style={{ marginBottom: 12 }}>
          {t('В выгрузку попадают ваши назначения за период: заказ, водитель, статус, время и комментарий.')}
        </div>
        <button className="btn block" disabled={loading} onClick={load}>
          {loading ? t('Загрузка') : t('Сформировать')}
        </button>
      </div>

      <ErrorBox error={error} />
      {loading && !rows && <Spinner />}

      {rows && (
        <>
          <div className="section-title row between">
            <span>{t('Строк: {n}', { n: rows.length })}</span>
          </div>
          {rows.length ? (
            <>
              <div className="btn-row wrap" style={{ marginTop: 0, marginBottom: 12 }}>
                {!insideTelegram && (
                  <button className="btn" onClick={download}>
                    {t('Скачать CSV')}
                  </button>
                )}
                <button className={`btn ${insideTelegram ? '' : 'secondary'}`} onClick={copy}>
                  {t('Копировать CSV')}
                </button>
                {canShareFile && (
                  <button className="btn secondary" onClick={share}>
                    {t('Поделиться файлом')}
                  </button>
                )}
              </div>
              {insideTelegram && (
                <div className="muted small" style={{ margin: '0 4px 12px' }}>
                  {t('Telegram не сохраняет файлы из мини-приложения: скопируйте CSV и вставьте в таблицу или отправьте файлом.')}
                </div>
              )}
              <div className="card dsp-scroll-x">
                <table className="dsp-table dsp-export">
                  <thead>
                    <tr>
                      <th>{t('Заказ')}</th>
                      <th>{t('Водитель')}</th>
                      <th>{t('Статус')}</th>
                      <th>{t('Назначен')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <Link to={`/orders/${r.order_id}`}>№{r.order_id}</Link>
                        </td>
                        <td>
                          {r.driver || '—'}
                          {r.driver_phone && <div className="muted small">{r.driver_phone}</div>}
                          {r.notes && <div className="muted small dsp-note">{r.notes}</div>}
                        </td>
                        <td>{STATUS[r.status] ?? r.status}</td>
                        <td>{r.assigned_at}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <Empty>{t('Нет назначений за период')}</Empty>
          )}
        </>
      )}
    </div>
  );
}
