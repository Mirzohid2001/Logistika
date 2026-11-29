import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Chats } from '../api/endpoints';
import type { Chat, Message } from '../api/types';
import { BackHeader, ErrorBox, Spinner, toast } from '../components/ui';
import { fullName } from '../format';
import { useAuth } from '../auth';
import { haptic } from '../telegram';

const POLL_MS = 5000;

function time(iso: string) {
  return new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return 'Сегодня';
  if (d.toDateString() === yesterday.toDateString()) return 'Вчера';
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}

function Body({ m }: { m: Message }) {
  if (m.is_deleted) return <i className="muted">Сообщение удалено</i>;
  switch (m.message_type) {
    case 'image':
      return m.image ? (
        <a href={m.image} target="_blank" rel="noreferrer">
          <img src={m.image} alt="Фото" className="msg-image" />
        </a>
      ) : null;
    case 'file':
      return m.file ? (
        <a href={m.file} target="_blank" rel="noreferrer">
          📎 {m.file_name || 'Файл'}
        </a>
      ) : null;
    case 'voice':
      return m.voice ? <audio controls src={m.voice} style={{ maxWidth: 220 }} /> : null;
    case 'location':
      return (
        <a
          href={`https://www.openstreetmap.org/?mlat=${m.location_lat}&mlon=${m.location_lng}#map=15/${m.location_lat}/${m.location_lng}`}
          target="_blank"
          rel="noreferrer"
        >
          📍 {m.location_address || 'Геолокация'}
        </a>
      );
    case 'contact':
      return (
        <span>
          👤 {m.contact_name} <a href={`tel:${m.contact_phone}`}>{m.contact_phone}</a>
        </span>
      );
    default:
      return <span style={{ whiteSpace: 'pre-wrap' }}>{m.text}</span>;
  }
}

export default function ChatRoom() {
  const { id } = useParams();
  const { user } = useAuth();
  const [chat, setChat] = useState<Chat | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastCount = useRef(0);

  const load = useCallback(async () => {
    try {
      const data = await Chats.get(id!);
      setChat(data);
      setError(null);
      if (data.unread_count > 0) Chats.markRead(data.id).catch(() => undefined);
    } catch (e) {
      setError(e);
    }
  }, [id]);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  const messages = chat?.messages ?? [];
  useEffect(() => {
    if (messages.length !== lastCount.current) {
      lastCount.current = messages.length;
      bottomRef.current?.scrollIntoView({ block: 'end' });
    }
  }, [messages.length]);

  const append = (m: Message) => setChat((c) => (c ? { ...c, messages: [...(c.messages ?? []), m] } : c));

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const value = text.trim();
    if (!value || !chat) return;
    setSending(true);
    try {
      append(await Chats.send(chat.id, value));
      setText('');
      haptic('light');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Не отправлено');
    } finally {
      setSending(false);
    }
  };

  const sendImage = async (file?: File) => {
    if (!file || !chat) return;
    setSending(true);
    try {
      append(await Chats.sendImage(chat.id, file));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Фото не отправлено');
    } finally {
      setSending(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const sendLocation = () => {
    if (!chat || !navigator.geolocation) return toast('Геолокация недоступна');
    setSending(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          append(await Chats.sendLocation(chat.id, pos.coords.latitude, pos.coords.longitude));
        } catch (err) {
          toast(err instanceof Error ? err.message : 'Не отправлено');
        } finally {
          setSending(false);
        }
      },
      () => {
        setSending(false);
        toast('Нет доступа к геолокации');
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  if (!chat) {
    return (
      <div className="page">
        <BackHeader title="Чат" />
        {error ? <ErrorBox error={error} /> : <Spinner />}
      </div>
    );
  }

  const other = user?.id === chat.driver.id ? chat.client : chat.driver;
  let lastDay = '';

  return (
    <div className="chat-page">
      <div className="page" style={{ paddingBottom: 0 }}>
        <BackHeader title={fullName(other)} />
        <div className="muted small row between" style={{ marginTop: -4 }}>
          {chat.order ? <Link to={`/orders/${chat.order.id}`}>Заказ №{chat.order.id}</Link> : <span />}
          {other.phone && <a href={`tel:${other.phone}`}>Позвонить</a>}
        </div>
      </div>

      <div className="messages">
        {messages.length === 0 && <div className="empty">Напишите первое сообщение.</div>}
        {messages.map((m) => {
          const mine = m.sender.id === user?.id;
          const day = dayLabel(m.created_at);
          const showDay = day !== lastDay;
          lastDay = day;
          return (
            <div key={m.id}>
              {showDay && <div className="day-sep">{day}</div>}
              <div className={`bubble ${mine ? 'mine' : ''} ${m.message_type === 'system' ? 'system' : ''}`}>
                <Body m={m} />
                <span className="msg-time">
                  {m.is_edited ? 'изм. ' : ''}
                  {time(m.created_at)}
                  {mine ? (m.is_read ? ' ✓✓' : ' ✓') : ''}
                </span>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      <form className="composer" onSubmit={send}>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => sendImage(e.target.files?.[0])} />
        <button type="button" className="icon-btn" aria-label="Отправить фото" disabled={sending} onClick={() => fileRef.current?.click()}>
          📷
        </button>
        <button type="button" className="icon-btn" aria-label="Отправить геолокацию" disabled={sending} onClick={sendLocation}>
          📍
        </button>
        <input
          className="input grow"
          placeholder="Сообщение"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={4000}
        />
        <button className="btn" disabled={sending || !text.trim()} aria-label="Отправить">
          ➤
        </button>
      </form>
    </div>
  );
}
