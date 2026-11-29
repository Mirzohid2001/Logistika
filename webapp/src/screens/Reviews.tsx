import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Complaints, Ratings } from '../api/endpoints';
import { BackHeader, Empty, ErrorBox, Spinner, useAsync } from '../components/ui';
import { Stars } from '../components/RateOrder';
import { date, fullName } from '../format';
import { useAuth } from '../auth';

const COMPLAINT_TONE: Record<string, string> = {
  pending: 'warning',
  in_review: 'warning',
  resolved: 'success',
  dismissed: 'muted',
};

const COMPLAINT_STATUS: Record<string, string> = {
  pending: 'Ожидает',
  in_review: 'На рассмотрении',
  resolved: 'Решена',
  dismissed: 'Отклонена',
};

export default function Reviews() {
  const { user } = useAuth();
  const [tab, setTab] = useState<'reviews' | 'filed' | 'received'>('reviews');
  const ratings = useAsync(() => Ratings.received(user!.id), [user?.id]);
  const complaints = useAsync(
    () => (tab === 'reviews' ? Promise.resolve([]) : Complaints.mine(tab)),
    [tab],
  );

  const received = (ratings.data ?? []).filter((r) => r.to_user.id === user?.id);
  const avg = Number(user?.average_rating ?? 0);

  return (
    <div className="page">
      <BackHeader title="Отзывы и жалобы" />
      <div className="card row">
        <div className="price" style={{ fontSize: 32 }}>
          {avg ? avg.toFixed(1) : '—'}
        </div>
        <div>
          <Stars value={Math.round(avg)} size={18} />
          <div className="muted small">{user?.total_ratings ?? 0} оценок</div>
        </div>
      </div>

      <div className="chips" style={{ marginTop: 14 }}>
        <button className={`chip ${tab === 'reviews' ? 'active' : ''}`} onClick={() => setTab('reviews')}>
          Отзывы обо мне
        </button>
        <button className={`chip ${tab === 'filed' ? 'active' : ''}`} onClick={() => setTab('filed')}>
          Мои жалобы
        </button>
        <button className={`chip ${tab === 'received' ? 'active' : ''}`} onClick={() => setTab('received')}>
          Жалобы на меня
        </button>
      </div>

      {tab === 'reviews' ? (
        <>
          <ErrorBox error={ratings.error} />
          {ratings.loading ? (
            <Spinner />
          ) : received.length === 0 ? (
            <Empty>Отзывов пока нет. Они появляются после завершённых заказов.</Empty>
          ) : (
            received.map((r) => (
              <div key={r.id} className="card">
                <div className="row between">
                  <b>{fullName(r.from_user)}</b>
                  <span className="muted small">{date(r.created_at)}</span>
                </div>
                <Stars value={r.rating} size={16} />
                {r.comment && <p className="small" style={{ marginBottom: 0 }}>{r.comment}</p>}
              </div>
            ))
          )}
        </>
      ) : (
        <>
          <ErrorBox error={complaints.error} />
          {complaints.loading ? (
            <Spinner />
          ) : (complaints.data ?? []).length === 0 ? (
            <Empty>{tab === 'filed' ? 'Вы не подавали жалоб.' : 'Жалоб на вас нет.'}</Empty>
          ) : (
            complaints.data!.map((c) => (
              <Link key={c.id} to={`/orders/${c.order_id}`} className="card link">
                <div className="row between">
                  <b>{c.category_display}</b>
                  <span className={`badge ${COMPLAINT_TONE[c.status] ?? 'muted'}`}>
                    {COMPLAINT_STATUS[c.status] ?? c.status_display}
                  </span>
                </div>
                <div className="muted small">
                  Заказ №{c.order_id} · {tab === 'filed' ? `на ${fullName(c.to_user)}` : `от ${fullName(c.from_user)}`} ·{' '}
                  {date(c.created_at)}
                </div>
                <p className="small" style={{ marginBottom: 0 }}>{c.description}</p>
              </Link>
            ))
          )}
        </>
      )}
    </div>
  );
}
