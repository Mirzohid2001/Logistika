import { Link } from 'react-router-dom';
import { Orders } from '../../api/endpoints';
import Icon from '../../components/Icon';
import { Empty, ErrorBox, PageHeader, SkeletonDashboard, useAsync } from '../../components/ui';
import { ORDER_STATUS, money } from '../../format';
import { useAuth } from '../../auth';
import { t } from '../../i18n';
import { EarningsApi, MatchingApi } from '../../modules/driverExtras/api';
import type { Order } from '../../api/types';

function rangeDays(days: number) {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - (days - 1));
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  return { date_from: fmt(start), date_to: fmt(end) };
}

export default function DriverDashboard() {
  const { user } = useAuth();
  const period = rangeDays(30);
  const stats = useAsync(() => EarningsApi.statistics(period.date_from, period.date_to), []);
  const active = useAsync(() => Orders.list('active'), []);
  const availability = useAsync(() => MatchingApi.availability(), []);

  const loading = (stats.loading && !stats.data) || (active.loading && !active.data);
  const activeOrders = active.data?.results ?? [];
  const s = stats.data;
  const avail = availability.data;

  return (
    <div className="page">
      <PageHeader
        title={t('Главная')}
        action={
          <Link to="/find" className="btn">
            <Icon name="search" size={18} />
            {t('Грузы')}
          </Link>
        }
      />
      <p className="page-lead">{t('Здравствуйте, {name}', { name: user?.first_name || t('Водитель') })}</p>

      {stats.error || active.error ? <ErrorBox error={stats.error || active.error} /> : null}

      {loading ? (
        <SkeletonDashboard />
      ) : (
        <>
          <div className="stat-grid">
            <div className="card stat primary">
              <div className="stat-label">{t('За 30 дней')}</div>
              <div className="stat-value">{money(s?.earnings_month ?? s?.total_earnings ?? 0)}</div>
              <div className="stat-sub">{t('Заработок')}</div>
            </div>
            <div className="card stat">
              <div className="stat-label">{t('Заказы')}</div>
              <div className="stat-value">{s?.completed_orders ?? 0}</div>
              <div className="stat-sub">{t('Завершено')}</div>
            </div>
          </div>

          {avail && (
            <div className="card block-gap">
              <div className="row between">
                <b>{t('Статус')}</b>
                <span className={`badge ${avail.effective === 'available' ? 'success' : 'muted'}`}>
                  {avail.effective === 'available' ? t('Свободен') : t('Занят')}
                </span>
              </div>
              {avail.current_city && <div className="muted small mt-2">{avail.current_city}</div>}
              <div className="btn-row">
                <Link to="/lanes" className="btn secondary">
                  {t('Направления')}
                </Link>
                <Link to="/matches" className="btn secondary">
                  {t('Подходящие')}
                </Link>
              </div>
            </div>
          )}

          <div className="section-title row between">
            <span>{t('Активные заказы')}</span>
            <Link to="/orders" className="muted small">
              {t('Все')}
            </Link>
          </div>
          {activeOrders.length === 0 ? (
            <Empty
              icon="truck"
              hint={t('Найдите груз на бирже или дождитесь назначения.')}
              action={
                <Link to="/find" className="btn secondary">
                  {t('Найти груз')}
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
        </>
      )}
    </div>
  );
}
