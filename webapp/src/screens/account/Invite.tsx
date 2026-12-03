import { ApiError } from '../../api/client';
import { Auth } from '../../api/endpoints';
import { BackHeader, Empty, ErrorBox, Skeleton, toast, useAsync } from '../../components/ui';
import Icon from '../../components/Icon';
import { formatDate, t } from '../../i18n';
import { haptic, insideTelegram, openTelegramLink } from '../../telegram';
import { telegramShareUrl } from './logic';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/** Referral screen: personal invite link (copy / share), invited friends. */
export default function Invite() {
  const { data, error, loading, reload } = useAsync(() => Auth.referral(), []);
  const notDeployed = error instanceof ApiError && error.status === 404;
  const shareText = t('Присоединяйтесь к Logivo — грузоперевозки по Узбекистану в Telegram');

  const copy = async () => {
    if (!data) return;
    const ok = await copyText(data.link);
    haptic(ok ? 'success' : 'error');
    toast(ok ? t('Ссылка скопирована') : t('Не удалось скопировать ссылку'));
  };

  const share = async () => {
    if (!data) return;
    // Inside Telegram: the native "share to chat" sheet.
    if (insideTelegram && openTelegramLink(telegramShareUrl(data.link, shareText))) return;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'Logivo', text: shareText, url: data.link });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
      }
    }
    await copy();
  };

  return (
    <div className="page">
      <BackHeader title={t('Пригласить друзей')} />
      {loading ? (
        <div className="card" role="status" aria-label={t('Загрузка')}>
          <Skeleton width="60%" height={16} />
          <Skeleton width="90%" height={14} className="skeleton-gap" />
          <Skeleton width="40%" height={36} className="skeleton-gap" />
        </div>
      ) : notDeployed ? (
        <Empty icon="users" hint={t('Приглашения друзей скоро появятся. Загляните сюда чуть позже.')}>
          {t('Скоро')}
        </Empty>
      ) : error ? (
        <>
          <ErrorBox error={error} />
          <button className="btn secondary block" onClick={reload}>
            {t('Повторить')}
          </button>
        </>
      ) : data ? (
        <>
          <p className="muted mt-0">
            {t('Отправьте ссылку коллегам и друзьям: они откроют Logivo в Telegram, а приглашение засчитается вам.')}
          </p>
          <div className="card">
            <div className="muted small">{t('Ваша ссылка')}</div>
            <div className="mono" style={{ wordBreak: 'break-all', margin: '6px 0 2px' }}>
              {data.link}
            </div>
            <div className="btn-row">
              <button className="btn secondary" onClick={copy}>
                <Icon name="file" size={18} />
                {t('Копировать')}
              </button>
              <button className="btn" onClick={share}>
                <Icon name="send" size={18} />
                {t('Поделиться')}
              </button>
            </div>
          </div>

          <div className="section-title">{t('Приглашено: {count}', { count: data.invited_count })}</div>
          {data.invited.length === 0 ? (
            <Empty icon="users">{t('Пока никто не присоединился по вашей ссылке')}</Empty>
          ) : (
            <div className="menu">
              {data.invited.map((f, i) => (
                <div key={`${f.first_name}-${f.joined_at}-${i}`} className="list-row row">
                  <span className="avatar">{(f.first_name || '?')[0]}</span>
                  <span className="grow">
                    <b>{f.first_name || t('Без имени')}</b>
                  </span>
                  <span className="muted small">
                    {f.joined_at ? formatDate(new Date(f.joined_at), { year: true }) : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
