import { Empty, ErrorBox, Spinner, useAsync } from '../../components/ui';
import { t } from '../../i18n';
import { Updater, type OpOrder } from './api';
import { OrderCard } from './shared';

/** Why the backend flagged the order (stopped/rejected, or on the road without GPS). */
function reason(order: OpOrder): string {
  const code = order.status?.code;
  if (code === 'stopped') return t('Заказ остановлен');
  if (code === 'rejected') return t('Заказ отклонён');
  if (order.current_location_lat == null) return t('Нет геолокации у заказа в пути');
  return t('Требует внимания');
}

export default function Problems() {
  const { data, error, loading, reload } = useAsync(() => Updater.problematic(), []);

  return (
    <div className="page">
      <div className="row between">
        <h1 className="page-title">{t('Проблемные заказы')}</h1>
        <button className="btn ghost" onClick={reload} disabled={loading}>
          {t('Обновить')}
        </button>
      </div>
      <ErrorBox error={error} />
      {loading && !data ? (
        <Spinner />
      ) : data?.length ? (
        data.map((o) => (
          <OrderCard
            key={o.id}
            order={o}
            extra={<div className="op-alert">{reason(o)}</div>}
          />
        ))
      ) : (
        <Empty>{t('Проблемных заказов нет')}</Empty>
      )}
    </div>
  );
}
