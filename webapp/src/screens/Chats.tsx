import { Link } from 'react-router-dom';
import { Chats as ChatsApi } from '../api/endpoints';
import { Empty, ErrorBox, PageHeader, SkeletonList, useAsync } from '../components/ui';
import { date, fullName } from '../format';
import { useAuth } from '../auth';
import { t, tMap } from '../i18n';

const PREVIEW: Record<string, string> = tMap({
  image: '📷 Фото',
  file: '📎 Файл',
  voice: '🎤 Голосовое',
  location: '📍 Геолокация',
  contact: '👤 Контакт',
});

export default function Chats() {
  const { user } = useAuth();
  const { data, error, loading } = useAsync(() => ChatsApi.list());
  const chats = data?.results ?? [];

  return (
    <div className="page">
      <PageHeader title={t('Чаты')} />
      <ErrorBox error={error} />
      {loading ? (
        <SkeletonList avatar count={4} />
      ) : chats.length === 0 ? (
        <Empty icon="chat">{t('Чаты появляются после создания заказа. Откройте заказ и нажмите «Написать».')}</Empty>
      ) : (
        chats.map((chat) => {
          const other = user?.id === chat.driver.id ? chat.client : chat.driver;
          const last = chat.last_message;
          const preview = last ? (last.text || PREVIEW[last.message_type] || '') : t('Нет сообщений');
          return (
            <Link key={chat.id} to={`/chats/${chat.id}`} className="card link row">
              <div className="avatar">{(other.first_name || '?')[0]}</div>
              <div className="grow">
                <div className="row between">
                  <b className="ellipsis">{fullName(other)}</b>
                  {last && <span className="muted small" style={{ flex: 'none' }}>{date(last.created_at, true)}</span>}
                </div>
                {chat.order && <div className="muted small ellipsis">{t('Заказ №{id} · {title}', { id: chat.order.id, title: chat.order.title })}</div>}
                <div className="row between" style={{ marginTop: 2 }}>
                  <span className="small ellipsis grow" style={{ color: 'var(--subtitle)' }}>
                    {last && last.sender_id === user?.id ? t('Вы: {text}', { text: preview }) : preview}
                  </span>
                  {chat.unread_count > 0 && <span className="counter">{chat.unread_count}</span>}
                </div>
              </div>
            </Link>
          );
        })
      )}
    </div>
  );
}
