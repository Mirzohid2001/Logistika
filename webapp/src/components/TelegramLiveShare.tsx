import type { Order } from '../api/types';
import { formatTime, t } from '../i18n';
import { TELEGRAM_BOT } from '../share';
import { haptic, openOwnBotChat } from '../telegram';

const TRACKED = new Set(['approved_by_client', 'in_progress', 'in_transit']);

/**
 * The Mini App stops sending GPS once Telegram is in the background (e.g. in
 * Yandex Navigator). Telegram's own live location keeps going there, and the
 * bot feeds it into the order (backend apps/orders/telegram_live.py).
 */
export default function TelegramLiveShare({ order }: { order: Order }) {
  if (!TRACKED.has(order.status.code)) return null;
  const live = order.telegram_live_location;

  if (live?.active) {
    return (
      <div className="card mt-2">
        <span className="badge success">{t('Трансляция в Telegram включена')}</span>
        <p className="small muted mt-2 mb-0">
          {live.until
            ? t('Клиент видит вас, даже когда открыт навигатор. До {time}.', { time: formatTime(new Date(live.until)) })
            : t('Клиент видит вас, даже когда открыт навигатор.')}
        </p>
      </div>
    );
  }

  const openBot = () => {
    haptic('light');
    openOwnBotChat(`https://t.me/${TELEGRAM_BOT}`);
  };

  return (
    <div className="card mt-2">
      <b>{t('Включите трансляцию геопозиции')}</b>
      <p className="small mt-2 mb-2">
        {t('В навигаторе Mini App не передаёт, где вы. Отправьте боту трансляцию — и клиент будет видеть вас всю дорогу:')}
      </p>
      <ol className="small mt-0 mb-2" style={{ paddingLeft: 18 }}>
        <li>{t('Откройте чат с ботом')}</li>
        <li>{t('Нажмите 📎 → Геопозиция')}</li>
        <li>{t('Выберите «Транслировать геопозицию» на 8 часов')}</li>
      </ol>
      <button type="button" className="btn block" onClick={openBot}>
        {t('Открыть чат с ботом')}
      </button>
      <p className="small muted mt-2 mb-0">{t('Mini App закроется и откроется чат. Заказ можно снова открыть кнопкой в чате.')}</p>
    </div>
  );
}
