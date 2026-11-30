import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Complaints, Ratings } from '../api/endpoints';
import { BackHeader, Empty, ErrorBox, SkeletonList, useAsync } from '../components/ui';
import { Stars } from '../components/RateOrder';
import { date, fullName } from '../format';
import { useAuth } from '../auth';
import { t, tMap } from '../i18n';

const COMPLAINT_TONE: Record<string, string> = {
  pending: 'warning',
  in_review: 'warning',
  resolved: 'success',
  dismissed: 'muted',
};

const COMPLAINT_STATUS: Record<string, string> = tMap({
  pending: 'Ожидает',
  in_review: 'На рассмотрении',
  resolved: 'Решена',
  dismissed: 'Отклонена',
});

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
      <BackHeader title={t('Отзывы и жалобы')} />
      <div className="card row" style={{ gap: 16 }}>
        <div className="stat-value" style={{ fontSize: 36 }}>
          {avg ? avg.toFixed(1) : '—'}
        </div>
        <div>
          <Stars value={Math.round(avg)} size={18} />
          <div className="muted small">{t('{count} оценок', { count: user?.total_ratings ?? 0 })}</div>
        </div>
      </div>

      <div className="chips" style={{ marginTop: 16 }}>
        <button className={`chip ${tab === 'reviews' ? 'active' : ''}`} onClick={() => setTab('reviews')}>
          {t('Отзывы обо мне')}
        </button>
        <button className={`chip ${tab === 'filed' ? 'active' : ''}`} onClick={() => setTab('filed')}>
          {t('Мои жалобы')}
        </button>
        <button className={`chip ${tab === 'received' ? 'active' : ''}`} onClick={() => setTab('received')}>
          {t('Жалобы на меня')}
        </button>
      </div>

      {tab === 'reviews' ? (
        <>
          <ErrorBox error={ratings.error} />
          {ratings.loading ? (
            <SkeletonList count={2} />
          ) : received.length === 0 ? (
            <Empty icon="star">{t('Отзывов пока нет. Они появляются после завершённых заказов.')}</Empty>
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
            <SkeletonList count={2} />
          ) : (complaints.data ?? []).length === 0 ? (
            <Empty icon="flag">{tab === 'filed' ? t('Вы не подавали жалоб.') : t('Жалоб на вас нет.')}</Empty>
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
                  {tab === 'filed'
                    ? t('Заказ №{id} · на {name} · {date}', {
                        id: c.order_id,
                        name: fullName(c.to_user),
                        date: date(c.created_at),
                      })
                    : t('Заказ №{id} · от {name} · {date}', {
                        id: c.order_id,
                        name: fullName(c.from_user),
                        date: date(c.created_at),
                      })}
                </div>
                <p className="small" style={{ margin: '8px 0 0' }}>{c.description}</p>
              </Link>
            ))
          )}
        </>
      )}
    </div>
  );
}
