import { Link } from 'react-router-dom';
import { ErrorBox, Spinner, useAsync } from '../../components/ui';
import { useAuth } from '../../auth';
import { fullName } from '../../format';
import { t } from '../../i18n';
import { Updater } from './api';
import { Tile, usePoll } from './shared';

function MenuLink({ to, title, hint }: { to: string; title: string; hint?: string }) {
  return (
    <Link to={to} className="menu-item">
      <span className="grow">
        <b>{title}</b>
        {hint && <div className="muted small">{hint}</div>}
      </span>
      <span className="muted">›</span>
    </Link>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const { data, error, loading, setData } = useAsync(() => Updater.dashboard(), []);

  usePoll(() => {
    Updater.dashboard().then(setData).catch(() => undefined);
  }, 30_000);

  return (
    <div className="page">
      <h1 className="page-title">{t('Оператор')}</h1>
      {user && <p className="muted" style={{ marginTop: -8 }}>{fullName(user)}</p>}
      <ErrorBox error={error} />
      {loading && !data ? (
        <Spinner />
      ) : data ? (
        <div className="op-grid">
          <Tile value={data.pending_updates} label={t('Ожидают обновления')} tone="warning" to="/orders?tab=pending" />
          <Tile value={data.active_tracking} label={t('Активное отслеживание')} to="/orders" />
          <Tile value={data.today_updates} label={t('Обновлений сегодня')} tone="success" to="/logs" />
          <Tile value={data.week_updates} label={t('Обновлений за неделю')} to="/stats" />
        </div>
      ) : null}

      <div className="section-title">{t('Заказы')}</div>
      <div className="menu">
        <MenuLink to="/orders" title={t('Активное отслеживание')} hint={t('Заказы в пути с геолокацией')} />
        <MenuLink to="/orders?tab=pending" title={t('Ожидают обновления')} hint={t('Все незавершённые заказы')} />
        <MenuLink to="/problems" title={t('Проблемные заказы')} hint={t('Остановлены, отклонены или без геолокации')} />
        <MenuLink to="/history" title={t('История заказов')} hint={t('Поиск по номеру и датам')} />
      </div>

      <div className="section-title">{t('Контроль')}</div>
      <div className="menu">
        <MenuLink to="/complaints" title={t('Жалобы')} hint={t('Разбор жалоб участников')} />
        <MenuLink to="/drivers/documents" title={t('Документы водителей')} hint={t('Просроченные и истекающие')} />
        <MenuLink to="/payments" title={t('Платежи')} hint={t('Мониторинг последних платежей')} />
        <MenuLink to="/logs" title={t('Журнал')} hint={t('Мои обновления заказов')} />
        <MenuLink to="/stats" title={t('Статистика')} hint={t('Активность и аналитика')} />
      </div>

      <div className="section-title">{t('Инструменты')}</div>
      <div className="menu">
        <MenuLink to="/bulk" title={t('Массовые операции')} hint={t('Статус или местоположение сразу для нескольких заказов')} />
        <MenuLink to="/export" title={t('Экспорт журнала')} hint={t('Мои обновления в CSV для Excel')} />
      </div>
    </div>
  );
}
