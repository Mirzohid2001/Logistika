import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BackHeader, Empty, ErrorBox, Spinner, toast, useAsync } from '../../components/ui';
import { date, fullName } from '../../format';
import { confirmDialog, haptic } from '../../telegram';
import { t, tMap } from '../../i18n';
import { StaffComplaints, type ComplaintStatus, type ResolveAction, type StaffComplaint } from './api';

export const COMPLAINT_STATUS: Record<ComplaintStatus, { label: string; tone: string }> = {
  pending: { label: t('Новая'), tone: 'danger' },
  in_review: { label: t('На рассмотрении'), tone: 'warning' },
  resolved: { label: t('Решена'), tone: 'success' },
  dismissed: { label: t('Отклонена'), tone: 'muted' },
};

const CATEGORY: Record<string, string> = tMap({
  payment: 'Оплата',
  behavior: 'Поведение',
  cargo_damage: 'Повреждение груза',
  communication: 'Общение',
  other: 'Другое',
});

const ACTIONS: Record<ResolveAction, string> = tMap({
  none: 'Без санкций',
  warn: 'Предупреждение',
  suspend_7: 'Блокировка на 7 дней',
  suspend_30: 'Блокировка на 30 дней',
  block: 'Заблокировать аккаунт',
});

const FILTERS: ('' | ComplaintStatus)[] = ['', 'pending', 'in_review', 'resolved', 'dismissed'];

function StatusBadge({ c }: { c: StaffComplaint }) {
  const s = COMPLAINT_STATUS[c.status];
  return <span className={`badge ${s?.tone ?? ''}`}>{s?.label ?? c.status_display ?? c.status}</span>;
}

export function Complaints() {
  const [status, setStatus] = useState<'' | ComplaintStatus>('pending');
  const { data, error, loading } = useAsync(() => StaffComplaints.list({ status: status || undefined }), [status]);

  return (
    <div className="page">
      <h1 className="page-title">{t('Жалобы')}</h1>
      <div className="chips">
        {FILTERS.map((f) => (
          <button key={f || 'all'} className={`chip ${status === f ? 'active' : ''}`} onClick={() => setStatus(f)}>
            {f ? COMPLAINT_STATUS[f].label : t('Все')}
          </button>
        ))}
      </div>
      <ErrorBox error={error} />
      {loading ? (
        <Spinner />
      ) : data?.length ? (
        data.map((c) => (
          <Link key={c.id} to={`/complaints/${c.id}`} className="card link">
            <div className="row between">
              <b>{t('Заказ №{id}', { id: c.order_id })}</b>
              <StatusBadge c={c} />
            </div>
            <div style={{ marginTop: 6 }}>{CATEGORY[c.category] ?? c.category_display}</div>
            <div className="muted small op-clamp">{c.description}</div>
            <div className="meta">
              <span>
                {fullName(c.from_user)} → {fullName(c.to_user)}
              </span>
              <span>{date(c.created_at, true)}</span>
            </div>
          </Link>
        ))
      ) : (
        <Empty>{t('Жалоб нет')}</Empty>
      )}
    </div>
  );
}

/** There is no single-complaint endpoint: load the staff list and pick the item (as the mobile app passes it). */
async function loadComplaint(id: number): Promise<StaffComplaint | null> {
  const all = await StaffComplaints.list();
  return all.find((c) => c.id === id) ?? null;
}

export function ComplaintDetail() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { data: complaint, error, loading, setData } = useAsync(() => loadComplaint(Number(id)), [id]);
  const [notes, setNotes] = useState<string | null>(null);
  const [action, setAction] = useState<ResolveAction>('none');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);

  if (loading && !complaint) return <Spinner />;
  if (!complaint) {
    return (
      <div className="page">
        <BackHeader title={t('Жалоба')} />
        <ErrorBox error={error} />
        {!error && <Empty>{t('Жалоба не найдена')}</Empty>}
      </div>
    );
  }

  const closed = complaint.status === 'resolved' || complaint.status === 'dismissed';
  const noteValue = notes ?? complaint.admin_notes ?? '';

  const submit = async (next: Exclude<ComplaintStatus, 'pending'>) => {
    const question =
      next === 'resolved'
        ? t('Решить жалобу? Санкция: {action}.', { action: ACTIONS[action] })
        : next === 'dismissed'
          ? t('Отклонить жалобу?')
          : t('Взять жалобу на рассмотрение?');
    if (!(await confirmDialog(question))) return;
    setBusy(true);
    setActionError(null);
    try {
      const updated = await StaffComplaints.resolve(complaint.id, {
        status: next,
        admin_notes: noteValue.trim() || undefined,
        action: next === 'resolved' ? action : 'none',
      });
      haptic('success');
      toast(t('Жалоба обновлена'));
      setData(updated);
      setNotes(null);
      if (next !== 'in_review') navigate('/complaints');
    } catch (e) {
      haptic('error');
      setActionError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <BackHeader title={t('Жалоба №{id}', { id: complaint.id })} />
      <div className="card">
        <div className="row between">
          <Link to={`/orders/${complaint.order_id}`}>
            <b>{t('Заказ №{id}', { id: complaint.order_id })}</b>
          </Link>
          <StatusBadge c={complaint} />
        </div>
        <dl className="kv" style={{ marginTop: 10 }}>
          <dt>{t('От кого')}</dt>
          <dd>
            {fullName(complaint.from_user)}
            {complaint.from_user?.phone && <div className="small"><a href={`tel:${complaint.from_user.phone}`}>{complaint.from_user.phone}</a></div>}
          </dd>
          <dt>{t('На кого')}</dt>
          <dd>
            {fullName(complaint.to_user)}
            {complaint.to_user?.phone && <div className="small"><a href={`tel:${complaint.to_user.phone}`}>{complaint.to_user.phone}</a></div>}
          </dd>
          <dt>{t('Категория')}</dt>
          <dd>{CATEGORY[complaint.category] ?? complaint.category_display}</dd>
          <dt>{t('Дата')}</dt>
          <dd>{date(complaint.created_at, true)}</dd>
        </dl>
        <p style={{ whiteSpace: 'pre-wrap', marginBottom: 0 }}>{complaint.description}</p>
      </div>

      <div className="section-title">{t('Заметки модератора')}</div>
      {closed ? (
        <div className="card">{complaint.admin_notes?.trim() || <span className="muted">{t('Заметок нет')}</span>}</div>
      ) : (
        <>
          <div className="card">
            <label className="field">
              <span>{t('Заметка (видна только персоналу)')}</span>
              <textarea className="input" value={noteValue} onChange={(e) => setNotes(e.target.value)} />
            </label>
            <label className="field" style={{ marginBottom: 0 }}>
              <span>{t('Санкция при решении')}</span>
              <select className="input" value={action} onChange={(e) => setAction(e.target.value as ResolveAction)}>
                {(Object.keys(ACTIONS) as ResolveAction[]).map((a) => (
                  <option key={a} value={a}>
                    {ACTIONS[a]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <ErrorBox error={actionError} />
          <div className="btn-row">
            <button className="btn" disabled={busy} onClick={() => submit('resolved')}>
              {t('Решить')}
            </button>
            <button className="btn danger" disabled={busy} onClick={() => submit('dismissed')}>
              {t('Отклонить')}
            </button>
          </div>
          {complaint.status === 'pending' && (
            <button className="btn secondary block" style={{ marginTop: 8 }} disabled={busy} onClick={() => submit('in_review')}>
              {t('Взять на рассмотрение')}
            </button>
          )}
        </>
      )}
    </div>
  );
}
