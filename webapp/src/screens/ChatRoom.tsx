import Icon from '../components/Icon';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Chats } from '../api/endpoints';
import type { Chat, Message } from '../api/types';
import { BackHeader, ErrorBox, Spinner, toast } from '../components/ui';
import { fullName } from '../format';
import { useAuth } from '../auth';
import { haptic } from '../telegram';
import { formatDate, formatTime, t } from '../i18n';
import { uploadVoice } from '../modules/commonExtras/api';
import {
  formatDuration,
  useVoiceRecorder,
  voiceSupported,
  type VoiceClip,
  type VoiceError,
} from '../modules/commonExtras/useVoiceRecorder';
import { emitChatActivity, openChatChannel, type ChatChannel } from '../realtime/socket';
import '../realtime/realtime.css';

/** REST polling interval, used only while the WebSocket is down. */
const POLL_MS = 5000;
const TYPING_IDLE_MS = 1000; // same as mobile: send is_typing=false after 1 s without input
const TYPING_SHOW_MS = 4000; // hide the peer's indicator if its "stopped" event is lost

/** Insert or replace by id, keeping chronological order. */
function upsert(list: Message[], m: Message): Message[] {
  const i = list.findIndex((x) => x.id === m.id);
  if (i >= 0) {
    const next = list.slice();
    next[i] = m;
    return next;
  }
  const next = [...list, m];
  if (list.length && list[list.length - 1].id > m.id) next.sort((a, b) => a.id - b.id);
  return next;
}

function time(iso: string) {
  return formatTime(new Date(iso));
}

function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return t('Сегодня');
  if (d.toDateString() === yesterday.toDateString()) return t('Вчера');
  return formatDate(d, { month: 'long' });
}

function Body({ m }: { m: Message }) {
  if (m.is_deleted) return <i className="muted">{t('Сообщение удалено')}</i>;
  switch (m.message_type) {
    case 'image':
      return m.image ? (
        <a href={m.image} target="_blank" rel="noreferrer">
          <img src={m.image} alt={t('Фото')} className="msg-image" />
        </a>
      ) : null;
    case 'file':
      return m.file ? (
        <a href={m.file} target="_blank" rel="noreferrer">
          📎 {m.file_name || t('Файл')}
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
          <Icon name="pin" size={16} /> {m.location_address || t('Геолокация')}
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
  const channel = useRef<ChatChannel | null>(null);
  const typingSent = useRef(false);
  const typingIdle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const peerTypingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [peerTyping, setPeerTyping] = useState<string | null>(null);
  const [peerOnline, setPeerOnline] = useState(false);
  const userId = user?.id;

  const load = useCallback(async () => {
    try {
      const data = await Chats.get(id!);
      // Keep messages that arrived over the socket after this snapshot was taken.
      setChat((prev) => {
        const fresh = data.messages ?? [];
        const maxId = fresh.reduce((mx, m) => Math.max(mx, m.id), 0);
        const newer = (prev?.id === data.id ? prev.messages ?? [] : []).filter((m) => m.id > maxId);
        return { ...data, messages: newer.reduce(upsert, fresh) };
      });
      setError(null);
      if (data.unread_count > 0) {
        Chats.markRead(data.id)
          .then(() => emitChatActivity({ chatId: data.id, kind: 'read' }))
          .catch(() => undefined);
      }
    } catch (e) {
      setError(e);
    }
  }, [id]);

  useEffect(() => {
    const chatId = Number(id);
    if (!Number.isFinite(chatId)) {
      void load();
      return;
    }
    setPeerTyping(null);
    setPeerOnline(false);
    void load();
    const ch = openChatChannel({
      chatId,
      pollIntervalMs: POLL_MS,
      onPoll: load,
      onConnectionChange: (connected) => {
        if (!connected) {
          setPeerTyping(null);
          setPeerOnline(false);
        }
      },
      onEvent: (ev) => {
        if (ev.type === 'new_message') {
          setChat((c) => (c ? { ...c, messages: upsert(c.messages ?? [], ev.message) } : c));
          if (ev.message.sender.id !== userId) {
            setPeerTyping(null);
            ch.sendReadReceipt(ev.message.id);
            emitChatActivity({ chatId, kind: 'read' });
          }
        } else if (ev.type === 'typing') {
          if (ev.user_id === userId) return;
          if (peerTypingTimer.current) clearTimeout(peerTypingTimer.current);
          if (ev.is_typing) {
            setPeerTyping(ev.user_name.trim() || '…');
            peerTypingTimer.current = setTimeout(() => setPeerTyping(null), TYPING_SHOW_MS);
          } else {
            setPeerTyping(null);
          }
        } else if (ev.type === 'user_status') {
          // Rejected (unauthenticated) sockets broadcast "offline" with user_id null: ignore those.
          if (ev.user_id == null || ev.user_id === userId) return;
          setPeerOnline(ev.status === 'online');
          if (ev.status === 'offline') setPeerTyping(null);
        }
      },
    });
    channel.current = ch;
    return () => {
      if (typingSent.current) ch.sendTyping(false);
      typingSent.current = false;
      ch.stop();
      channel.current = null;
      if (typingIdle.current) clearTimeout(typingIdle.current);
      if (peerTypingTimer.current) clearTimeout(peerTypingTimer.current);
    };
  }, [id, load, userId]);

  const stopTyping = () => {
    if (typingIdle.current) clearTimeout(typingIdle.current);
    typingIdle.current = null;
    if (typingSent.current) channel.current?.sendTyping(false);
    typingSent.current = false;
  };

  const onType = (value: string) => {
    setText(value);
    if (!value) return stopTyping();
    if (!typingSent.current && channel.current?.isConnected()) {
      typingSent.current = true;
      channel.current.sendTyping(true);
    }
    if (typingIdle.current) clearTimeout(typingIdle.current);
    typingIdle.current = setTimeout(stopTyping, TYPING_IDLE_MS);
  };

  // Client-side message search
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);

  const allMessages = chat?.messages ?? [];
  const messages =
    showSearch && searchQuery.trim()
      ? allMessages.filter(
          (m) =>
            m.text?.toLowerCase().includes(searchQuery.toLowerCase()) ||
            m.file_name?.toLowerCase().includes(searchQuery.toLowerCase()),
        )
      : allMessages;

  useEffect(() => {
    if (allMessages.length !== lastCount.current) {
      lastCount.current = allMessages.length;
      bottomRef.current?.scrollIntoView({ block: 'end' });
    }
  }, [allMessages.length]);

  // The REST response and the socket echo carry the same message: upsert by id, never duplicate.
  const append = (m: Message) => setChat((c) => (c ? { ...c, messages: upsert(c.messages ?? [], m) } : c));

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const value = text.trim();
    if (!value || !chat) return;
    stopTyping();
    setSending(true);
    try {
      append(await Chats.send(chat.id, value));
      setText('');
      haptic('light');
    } catch (err) {
      toast(err instanceof Error ? err.message : t('Не отправлено'));
    } finally {
      setSending(false);
    }
  };

  const sendAttachment = async (file?: File) => {
    if (!file || !chat) return;
    setSending(true);
    try {
      const isImage = file.type.startsWith('image/');
      append(isImage ? await Chats.sendImage(chat.id, file) : await Chats.sendFile(chat.id, file));
    } catch (err) {
      toast(err instanceof Error ? err.message : t('Файл не отправлен'));
    } finally {
      setSending(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const sendVoice = async (clip: VoiceClip) => {
    if (!chat) return;
    setSending(true);
    try {
      append(await uploadVoice(chat.id, clip.blob, clip.fileName));
      haptic('light');
    } catch (err) {
      toast(err instanceof Error ? err.message : t('Голосовое сообщение не отправлено'));
    } finally {
      setSending(false);
    }
  };

  const voice = useVoiceRecorder((clip) => void sendVoice(clip));

  const voiceErrorText = (e: VoiceError) =>
    e === 'denied'
      ? t('Нет доступа к микрофону')
      : e === 'unsupported'
        ? t('Запись голоса не поддерживается на этом устройстве')
        : e === 'too_short'
          ? t('Слишком короткое сообщение')
          : t('Не удалось записать голосовое сообщение');

  const startVoice = async () => {
    const err = await voice.start();
    if (err) toast(voiceErrorText(err));
    else haptic('light');
  };

  const finishVoice = async () => {
    const result = await voice.finish();
    if (typeof result === 'string') toast(voiceErrorText(result));
    else await sendVoice(result);
  };

  const sendLocation = () => {
    if (!chat || !navigator.geolocation) return toast(t('Геолокация недоступна'));
    setSending(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          append(await Chats.sendLocation(chat.id, pos.coords.latitude, pos.coords.longitude));
        } catch (err) {
          toast(err instanceof Error ? err.message : t('Не отправлено'));
        } finally {
          setSending(false);
        }
      },
      () => {
        setSending(false);
        toast(t('Нет доступа к геолокации'));
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  if (!chat) {
    return (
      <div className="page">
        <BackHeader title={t('Чат')} />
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
          <span className="row" style={{ gap: 8 }}>
            {chat.order && <Link to={`/orders/${chat.order.id}`}>{t('Заказ №{id}', { id: chat.order.id })}</Link>}
            {peerOnline && <span className="rt-online">{t('онлайн')}</span>}
          </span>
          <span className="row" style={{ gap: 10 }}>
            <button type="button" className="icon-btn" onClick={() => setShowSearch((v) => !v)} aria-label={t('Поиск')}>
              <Icon name="search" size={18} />
            </button>
            {other.phone && <a href={`tel:${other.phone}`}>{t('Позвонить')}</a>}
          </span>
        </div>
        {showSearch && (
          <input
            className="input"
            placeholder={t('Поиск по сообщениям')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            autoFocus
            style={{ marginTop: 4 }}
          />
        )}
      </div>

      <div className="messages">
        {messages.length === 0 && <div className="empty">{t('Напишите первое сообщение.')}</div>}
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
                  {m.is_edited ? `${t('изм.')} ` : ''}
                  {time(m.created_at)}
                  {mine ? (m.is_read ? ' ✓✓' : ' ✓') : ''}
                </span>
              </div>
            </div>
          );
        })}
        <div className="rt-typing" aria-live="polite">
          {peerTyping && (
            <>
              {t('{name} печатает', { name: peerTyping })}
              <span className="rt-dots" aria-hidden="true">
                <span>.</span>
                <span>.</span>
                <span>.</span>
              </span>
            </>
          )}
        </div>
        <div ref={bottomRef} />
      </div>

      <form className="composer" onSubmit={send}>
        <input ref={fileRef} type="file" accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.zip" hidden onChange={(e) => sendAttachment(e.target.files?.[0])} />
        <button type="button" className="icon-btn" aria-label={t('Прикрепить файл')} disabled={sending || voice.recording} onClick={() => fileRef.current?.click()}>
          <Icon name="file" size={22} />
        </button>
        <button type="button" className="icon-btn" aria-label={t('Отправить геолокацию')} disabled={sending || voice.recording} onClick={sendLocation}>
          <Icon name="pin" size={22} />
        </button>
        {voice.recording ? (
          <>
            <button type="button" className="icon-btn" aria-label={t('Отменить запись')} onClick={voice.cancel}>
              <Icon name="close" size={22} />
            </button>
            <div className="ce-recording" role="status" aria-live="polite">
              <span className="ce-rec-dot" />
              <span className="grow">{t('Запись')} {formatDuration(voice.elapsed)}</span>
            </div>
            <button type="button" className="btn" disabled={sending} onClick={finishVoice} aria-label={t('Отправить голосовое сообщение')}>
              <Icon name="send" size={20} />
            </button>
          </>
        ) : (
          <>
            <input
              className="input grow"
              placeholder={t('Сообщение')}
              value={text}
              onChange={(e) => onType(e.target.value)}
              maxLength={4000}
            />
            {voiceSupported && !text.trim() ? (
              <button
                type="button"
                className="btn"
                disabled={sending}
                onClick={startVoice}
                aria-label={t('Записать голосовое сообщение')}
              >
                <Icon name="mic" size={20} />
              </button>
            ) : (
              <button className="btn" disabled={sending || !text.trim()} aria-label={t('Отправить')}>
                <Icon name="send" size={20} />
              </button>
            )}
          </>
        )}
      </form>
    </div>
  );
}
