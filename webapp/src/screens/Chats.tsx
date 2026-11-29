import { Link } from 'react-router-dom';
import { Chats as ChatsApi } from '../api/endpoints';
import { Empty, ErrorBox, Spinner, useAsync } from '../components/ui';
import { date, fullName } from '../format';
import { useAuth } from '../auth';

const PREVIEW: Record<string, string> = {
  image: '📷 Фото',
  file: '📎 Файл',
  voice: '🎤 Голосовое',
  location: '📍 Геолокация',
  contact: '👤 Контакт',
};

export default function Chats() {
  const { user } = useAuth();
  const { data, error, loading } = useAsync(() => ChatsApi.list());
  const chats = data?.results ?? [];

  return (
    <div className="page">
      <h1 className="page-title">Чаты</h1>
      <ErrorBox error={error} />
      {loading ? (
        <Spinner />
      ) : chats.length === 0 ? (
        <Empty>Чаты появляются после создания заказа. Откройте заказ и нажмите «Написать».</Empty>
      ) : (
        chats.map((chat) => {
          const other = user?.id === chat.driver.id ? chat.client : chat.driver;
          const last = chat.last_message;
          const preview = last ? (last.text || PREVIEW[last.message_type] || '') : 'Нет сообщений';
          return (
            <Link key={chat.id} to={`/chats/${chat.id}`} className="card link row">
              <div className="avatar">{(other.first_name || '?')[0]}</div>
              <div className="grow">
                <div className="row between">
                  <b className="ellipsis">{fullName(other)}</b>
                  {last && <span className="muted small">{date(last.created_at, true)}</span>}
                </div>
                {chat.order && <div className="muted small ellipsis">Заказ №{chat.order.id} · {chat.order.title}</div>}
                <div className="row between">
                  <span className="small ellipsis grow">
                    {last && last.sender_id === user?.id ? 'Вы: ' : ''}
                    {preview}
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
