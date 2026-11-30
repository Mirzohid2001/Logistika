import { Link } from 'react-router-dom';
import { ErrorBox, Spinner, useAsync } from '../../components/ui';
import { useAuth } from '../../auth';
import { t } from '../../i18n';
import { Dispatcher, StaffComplaints } from './api';
import { OrderCard, Stat } from './common';

function MenuLink({ to, title, hint, count }: { to: string; title: string; hint?: string; count?: number }) {
  return (
    <Link to={to} className="menu-item">
      <span className="grow">
        <b>{title}</b>
        {hint && <div className="muted small">{hint}</div>}
      </span>
      {!!count && <span className="counter">{count}</span>}
      <span className="muted">›</span>
    </Link>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const dash = useAsync(() => Dispatcher.dashboard(), []);
  const pending = useAsync(() => Dispatcher.orders({ status: 'pending' }), []);
  const complaints = useAsync(() => StaffComplaints.list({ status: 'pending' }), []);
  const d = dash.data;

  return (
    <div className="page">
      <div className="row between">
        <div>
          <div className="muted small">{t('Диспетчер')}</div>
          <h1 className="page-title" style={{ marginTop: 0 }}>
            {t('Обзор')}
          </h1>
        </div>
        {user && <span className="muted small">{user.first_name}</span>}
      </div>

      <ErrorBox error={dash.error} />
      {dash.loading && !d ? (
        <Spinner />
      ) : d ? (
        <>
          <div className="dsp-grid">
            <Stat value={d.total_orders} label={t('Всего заказов')} to="/orders" />
            <Stat value={d.active_orders} label={t('Активные')} to="/orders?status=active" />
            <Stat
              value={d.pending_orders}
              label={t('Ждут водителя')}
              tone={d.pending_orders ? 'warning' : ''}
              to="/orders?status=pending"
            />
            <Stat
              value={d.problematic_orders}
              label={t('Проблемные')}
              tone={d.problematic_orders ? 'danger' : ''}
              to="/orders?status=problematic"
            />
          </div>
          <div className="card row" style={{ marginTop: 10 }}>
            <div className="grow">
              <div className="muted small">{t('Назначений сегодня')}</div>
              <b className="dsp-big">{d.today_assignments}</b>
            </div>
            <div className="grow">
              <div className="muted small">{t('Мои назначения')}</div>
              <b className="dsp-big">{d.my_assignments}</b>
            </div>
          </div>
        </>
      ) : null}

      <div className="section-title">{t('Разделы')}</div>
      <div className="menu">
        <MenuLink to="/monitoring" title={t('Мониторинг')} hint={t('Водители онлайн, исключения, рекомендации')} />
        <MenuLink to="/orders/map" title={t('Карта заказов')} hint={t('Где сейчас активные заказы')} />
        <MenuLink to="/orders/bulk" title={t('Массовые операции')} hint={t('Назначить или отменить сразу несколько')} />
        <MenuLink
          to="/complaints"
          title={t('Жалобы')}
          hint={t('Очередь жалоб на рассмотрение')}
          count={complaints.data?.length}
        />
        <MenuLink to="/statistics" title={t('Статистика')} hint={t('Назначения и аналитика')} />
        <MenuLink to="/export" title={t('Экспорт назначений')} hint={t('Таблица CSV за период')} />
        <MenuLink to="/drivers/documents" title={t('Документы водителей')} hint={t('Истекающие и просроченные')} />
        <MenuLink to="/orders?status=active" title={t('Активные заказы')} />
      </div>

      <div className="section-title row between">
        <span>{t('Ждут назначения')}</span>
        <Link to="/orders?status=pending" className="btn ghost">
          {t('Все')}
        </Link>
      </div>
      <ErrorBox error={pending.error} />
      {pending.loading && !pending.data ? (
        <Spinner />
      ) : pending.data?.length ? (
        pending.data.slice(0, 5).map((o) => <OrderCard key={o.id} order={o} />)
      ) : (
        <div className="card muted small">{t('Нет заказов, ожидающих водителя')}</div>
      )}
    </div>
  );
}
