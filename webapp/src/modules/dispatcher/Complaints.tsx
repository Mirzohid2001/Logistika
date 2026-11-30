import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { BackHeader, Empty, ErrorBox, Spinner, toast, useAsync } from '../../components/ui';
import { date, fullName } from '../../format';
import { confirmDialog, haptic } from '../../telegram';
import { t, tMap } from '../../i18n';
import { StaffComplaints, type ComplaintAction, type ComplaintStatus, type StaffComplaint } from './api';

const STATUS = tMap<ComplaintStatus>({
  pending: 'Новая',
  in_review: 'На рассмотрении',
  resolved: 'Решена',
  dismissed: 'Отклонена',
});
const TONE: Record<ComplaintStatus, string> = { pending: 'warning', in_review: '', resolved: 'success', dismissed: 'muted' };
const CATEGORY = tMap({
  payment: 'Оплата',
  behavior: 'Поведение',
  cargo_damage: 'Повреждение груза',
  communication: 'Связь',
  other: 'Другое',
});
const ACTIONS = tMap<ComplaintAction>({
  none: 'Без санкций',
  warn: 'Предупреждение',
  suspend_7: 'Блокировка на 7 дней',
  suspend_30: 'Блокировка на 30 дней',
  block: 'Заблокировать аккаунт',
});
const FILTERS: ('' | ComplaintStatus)[] = ['', 'pending', 'in_review', 'resolved', 'dismissed'];

const category = (c: StaffComplaint) => CATEGORY[c.category as keyof typeof CATEGORY] ?? c.category_display;

export function ComplaintsList() {
  const [status, setStatus] = useState<'' | ComplaintStatus>('pending');
  const { data, error, loading } = useAsync(() => StaffComplaints.list({ status: status || undefined }), [status]);
  return (
    <div className="page">
      <BackHeader title={t('Жалобы')} />
      <div className="chips">
        {FILTERS.map((k) => (
          <button key={k || 'all'} className={`chip ${status === k ? 'active' : ''}`} onClick={() => setStatus(k)}>
            {k ? STATUS[k] : t('Все')}
          </button>
        ))}
      </div>
      <ErrorBox error={error} />
      {loading && !data ? (
        <Spinner />
      ) : data?.length ? (
        data.map((c) => (
          <Link key={c.id} to={`/complaints/${c.id}`} state={c} className="card link">
            <div className="row between">
              <b>{category(c)}</b>
              <span className={`badge ${TONE[c.status]}`}>{STATUS[c.status] ?? c.status_display}</span>
            </div>
            <div className="small" style={{ marginTop: 4 }}>
              {fullName(c.from_user)} → {fullName(c.to_user)}
            </div>
            <div className="muted small ellipsis" style={{ marginTop: 2 }}>
              {c.description}
            </div>
            <div className="meta">
              <span>{t('Заказ №{id}', { id: c.order_id })}</span>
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

/** There is no single-complaint endpoint: take it from navigation state or the staff list. */
export function ComplaintDetail() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const fromList = useLocation().state as StaffComplaint | null;
  const { data, error, loading, setData } = useAsync<StaffComplaint | null>(
    async () =>
      fromList && String(fromList.id) === id
        ? fromList
        : ((await StaffComplaints.list()).find((c) => String(c.id) === id) ?? null),
    [id],
  );
  const [notes, setNotes] = useState('');
  const [action, setAction] = useState<ComplaintAction>('none');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);

  useEffect(() => setNotes(data?.admin_notes ?? ''), [data?.id, data?.admin_notes]);

  if (loading && !data) return <Spinner />;
  if (!data)
    return (
      <div className="page">
        <BackHeader title={t('Жалоба')} />
        <ErrorBox error={error} />
        {!error && <Empty>{t('Жалоба не найдена')}</Empty>}
      </div>
    );

  const c = data;
  const closed = c.status === 'resolved' || c.status === 'dismissed';

  const submit = async (status: 'in_review' | 'resolved' | 'dismissed') => {
    const question =
      status === 'resolved'
        ? t('Отметить жалобу решённой? Мера: {action}.', { action: ACTIONS[action] })
        : status === 'dismissed'
          ? t('Отклонить жалобу?')
          : t('Взять жалобу в работу?');
    if (!(await confirmDialog(question))) return;
    setBusy(true);
    setActionError(null);
    try {
      const updated = await StaffComplaints.resolve(c.id, {
        status,
        admin_notes: notes.trim() || undefined,
        action: status === 'resolved' ? action : 'none',
      });
      haptic('success');
      toast(t('Статус жалобы обновлён'));
      if (status === 'in_review') setData(updated);
      else navigate(-1);
    } catch (e) {
      haptic('error');
      setActionError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <BackHeader title={t('Жалоба №{id}', { id: c.id })} />
      <div className="card">
        <div className="row between">
          <b>{category(c)}</b>
          <span className={`badge ${TONE[c.status]}`}>{STATUS[c.status] ?? c.status_display}</span>
        </div>
        <p style={{ whiteSpace: 'pre-wrap', margin: '10px 0' }}>{c.description}</p>
        <dl className="kv">
          <dt>{t('От кого')}</dt>
          <dd>
            {fullName(c.from_user)}
            {c.from_user.phone && (
              <div>
                <a href={`tel:${c.from_user.phone}`}>{c.from_user.phone}</a>
              </div>
            )}
          </dd>
          <dt>{t('На кого')}</dt>
          <dd>
            {fullName(c.to_user)}
            {c.to_user.phone && (
              <div>
                <a href={`tel:${c.to_user.phone}`}>{c.to_user.phone}</a>
              </div>
            )}
          </dd>
          <dt>{t('Заказ')}</dt>
          <dd>
            <Link to={`/orders/${c.order_id}`}>{t('Заказ №{id}', { id: c.order_id })}</Link>
          </dd>
          <dt>{t('Создана')}</dt>
          <dd>{date(c.created_at, true)}</dd>
        </dl>
      </div>

      <div className="section-title">{t('Решение')}</div>
      <div className="card">
        {closed ? (
          <>
            <div className="muted small">{t('Жалоба закрыта.')}</div>
            {c.admin_notes && <p style={{ whiteSpace: 'pre-wrap', marginBottom: 0 }}>{c.admin_notes}</p>}
          </>
        ) : (
          <>
            <label className="field">
              <span>{t('Комментарий модератора')}</span>
              <textarea className="input" value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
            </label>
            <label className="field">
              <span>{t('Мера к пользователю «{name}» (при решении)', { name: fullName(c.to_user) })}</span>
              <select className="input" value={action} onChange={(e) => setAction(e.target.value as ComplaintAction)}>
                {(Object.keys(ACTIONS) as ComplaintAction[]).map((k) => (
                  <option key={k} value={k}>
                    {ACTIONS[k]}
                  </option>
                ))}
              </select>
            </label>
            <ErrorBox error={actionError} />
            {c.status === 'pending' && (
              <button className="btn secondary block" disabled={busy} onClick={() => submit('in_review')}>
                {t('Взять в работу')}
              </button>
            )}
            <div className="btn-row">
              <button className="btn" disabled={busy} onClick={() => submit('resolved')}>
                {t('Решить')}
              </button>
              <button className="btn danger" disabled={busy} onClick={() => submit('dismissed')}>
                {t('Отклонить')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
