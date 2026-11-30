import { notificationTitle } from '../notificationTypes';
import { useNavigate } from 'react-router-dom';
import { Notifications as NotificationsApi } from '../api/endpoints';
import type { AppNotification } from '../api/types';
import { BackHeader, Empty, ErrorBox, SkeletonList, useAsync } from '../components/ui';
import Icon from '../components/Icon';
import { date } from '../format';
import { useUnread } from '../unread';
import { t } from '../i18n';

function target(n: AppNotification): string | null {
  if (n.chat_id) return `/chats/${n.chat_id}`;
  if (n.order?.id) return `/orders/${n.order.id}`;
  const ad = n.advertisement;
  const adId = typeof ad === 'number' ? ad : ad?.id;
  if (adId) return `/ads/${adId}`;
  return null;
}

export default function Notifications() {
  const navigate = useNavigate();
  const { refresh } = useUnread();
  const { data, error, loading, setData } = useAsync(() => NotificationsApi.list());
  const items = data?.results ?? [];
  const unread = items.filter((n) => !n.is_read).length;

  const markLocal = (ids: number[] | 'all') =>
    setData((d) =>
      d
        ? { ...d, results: d.results.map((n) => (ids === 'all' || ids.includes(n.id) ? { ...n, is_read: true } : n)) }
        : d,
    );

  const open = async (n: AppNotification) => {
    if (!n.is_read) {
      markLocal([n.id]);
      NotificationsApi.markRead([n.id]).then(refresh, () => undefined);
    }
    const to = target(n);
    if (to) navigate(to);
  };

  const readAll = async () => {
    markLocal('all');
    await NotificationsApi.markAllRead().catch(() => undefined);
    refresh();
  };

  return (
    <div className="page">
      <BackHeader title={t('Уведомления')} />
      {unread > 0 && (
        <button className="btn ghost sm" style={{ margin: '-8px 0 8px -12px' }} onClick={readAll}>
          <Icon name="check" size={16} />
          {t('Прочитать все ({n})', { n: unread })}
        </button>
      )}
      <ErrorBox error={error} />
      {loading ? (
        <SkeletonList count={4} />
      ) : items.length === 0 ? (
        <Empty icon="bell">{t('Уведомлений пока нет.')}</Empty>
      ) : (
        items.map((n) => (
          <button key={n.id} className={`card link notif ${n.is_read ? '' : 'unread'}`} onClick={() => open(n)}>
            <div className="row between">
              <b className="grow">{notificationTitle(n.notification_type, n.title)}</b>
              <span className="muted small" style={{ flex: 'none' }}>{date(n.created_at, true)}</span>
            </div>
            <div className="small" style={{ marginTop: 4, color: 'var(--subtitle)' }}>
              {n.message}
            </div>
          </button>
        ))
      )}
    </div>
  );
}
