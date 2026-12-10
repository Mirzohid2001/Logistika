import { Link } from 'react-router-dom';
import { Ads, Orders } from '../../api/endpoints';
import AdCard from '../../components/AdCard';
import { Empty, ErrorBox, PageHeader, SkeletonDashboard, useAsync } from '../../components/ui';
import { ORDER_STATUS, money } from '../../format';
import { useAuth } from '../../auth';
import { t } from '../../i18n';
import type { Order } from '../../api/types';

function rangeDays(days: number) {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - (days - 1));
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  return { date_from: fmt(start), date_to: fmt(end) };
}

export default function ClientDashboard() {
  const { user } = useAuth();
  const period = rangeDays(30);
  const stats = useAsync(() => Orders.clientStatistics(period.date_from, period.date_to), []);
  const active = useAsync(() => Orders.list('active'), []);
  const ads = useAsync(() => Ads.mine(), []);

  const loading = (stats.loading && !stats.data) || (active.loading && !active.data) || (ads.loading && !ads.data);
  const activeOrders = active.data?.results ?? [];
  const myAds = (ads.data ?? []).slice(0, 5);
  const s = stats.data;

  return (
    <div className="page">
      <PageHeader
        title={t('Главная')}
        action={
          <Link to="/ads/new" className="btn">
            {t('Создать')}
          </Link>
        }
      />
      <p className="page-lead">{t('Здравствуйте, {name}', { name: user?.first_name || t('Клиент') })}</p>

      {stats.error || active.error || ads.error ? (
        <ErrorBox error={stats.error || active.error || ads.error} />
      ) : null}

      {loading ? (
        <SkeletonDashboard />
      ) : (
        <>
          <div className="section-title row between">
            <span>{t('Активные заказы')}</span>
            <Link to="/orders" className="muted small">
              {t('Все')}
            </Link>
          </div>
          {activeOrders.length === 0 ? (
            <Empty
              icon="truck"
              hint={t('Создайте груз или дождитесь назначения водителя.')}
              action={
                <Link to="/ads/new" className="btn secondary">
                  {t('Новый груз')}
                </Link>
              }
            >
              {t('Нет активных заказов')}
            </Empty>
          ) : (
            activeOrders.slice(0, 3).map((o: Order) => {
              const st = ORDER_STATUS[o.status.code] ?? { label: o.status.name, tone: '' };
              return (
                <Link key={o.id} to={`/orders/${o.id}`} className="card link">
                  <div className="card-head">
                    <b>{t('Заказ №{id}', { id: o.id })}</b>
                    <span className={`badge ${st.tone}`}>{st.label}</span>
                  </div>
                  {o.advertisement && (
                    <div className="muted small ellipsis mt-1">
                      {o.advertisement.departure_city?.name} → {o.advertisement.destination_city?.name}
                    </div>
                  )}
                </Link>
              );
            })
          )}

          <div className="section-title row between">
            <span>{t('Мои грузы')}</span>
            <Link to="/ads" className="muted small">
              {t('Все')}
            </Link>
          </div>
          {myAds.length === 0 ? (
            <Empty
              icon="box"
              action={
                <Link to="/ads/new" className="btn secondary">
                  {t('Создать')}
                </Link>
              }
            >
              {t('Пока нет объявлений')}
            </Empty>
          ) : (
            myAds.map((ad) => <AdCard key={ad.id} ad={ad} />)
          )}

          <div className="section-title">{t('Статистика')}</div>
          <div className="stat-grid">
            <div className="card stat">
              <div className="stat-label">{t('За 30 дней')}</div>
              <div className="stat-value">{money(s?.spent_month ?? s?.total_spent ?? 0)}</div>
              <div className="stat-sub">{t('Потрачено')}</div>
            </div>
            <div className="card stat">
              <div className="stat-label">{t('Заказы')}</div>
              <div className="stat-value">{s?.completed_orders ?? 0}</div>
              <div className="stat-sub">{t('Завершено')}</div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
