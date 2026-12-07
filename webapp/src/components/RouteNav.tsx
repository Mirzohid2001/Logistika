import type { Order } from '../api/types';
import { t } from '../i18n';
import { navigationTarget, yandexNavigatorUrl } from '../realtime/routeGeometry';
import { haptic, openExternal } from '../telegram';
import Icon from './Icon';

/**
 * Mobile "Навигация" button (RouteStopsPanel / openActiveNavigation): opens
 * Yandex to the current stop. The mobile app first tries yandexnavi://, but
 * Telegram's WebView cannot follow app schemes, so we use the same https
 * fallback the mobile app ends up on.
 */
export default function RouteNav({ order }: { order: Order }) {
  const target = navigationTarget(order);
  if (!target) return null;
  return (
    <button
      type="button"
      className="btn secondary block mt-2"
      onClick={() => {
        haptic('light');
        openExternal(yandexNavigatorUrl(target.point));
      }}
    >
      <Icon name="pin" size={16} /> {t('Навигация')}
    </button>
  );
}
