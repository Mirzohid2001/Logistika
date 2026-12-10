"""Driver tracking through Telegram live location.

A Mini App stops sending GPS once Telegram is in the background (for example
while the driver follows Yandex Navigator). Telegram's own "share live
location" keeps running there, so a driver can share it with the bot: the
first fix arrives as a ``message`` and every later one as an
``edited_message`` of that message.

Each fix goes through ``OrderUpdateLocationView`` itself, so map matching,
geofences, ETA, alerts and the realtime broadcast behave exactly as for fixes
from the Mini App or the mobile app.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone as dt_timezone

from django.core.cache import cache

from apps.orders.models import Order
from apps.orders.services import TRACKING_ELIGIBLE_STATUS_CODES

logger = logging.getLogger(__name__)

# Telegram's "until I turn it off" live period.
LIVE_PERIOD_FOREVER = 0x7FFFFFFF
STATUS_CACHE_TTL = 24 * 60 * 60


@dataclass
class LocationFix:
    telegram_user_id: int
    lat: float
    lng: float
    heading: float | None
    is_live: bool
    live_until: datetime | None
    edited: bool


def parse_location_update(update: dict) -> LocationFix | None:
    """The location carried by a private message or its live-location edit."""
    edited = isinstance(update.get('edited_message'), dict)
    message = update.get('edited_message') if edited else update.get('message')
    if not isinstance(message, dict):
        return None
    if (message.get('chat') or {}).get('type') != 'private':
        return None
    location = message.get('location')
    sender = message.get('from') or {}
    if not isinstance(location, dict) or not sender.get('id'):
        return None
    try:
        lat = float(location['latitude'])
        lng = float(location['longitude'])
    except (KeyError, TypeError, ValueError):
        return None
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        return None

    live_period = location.get('live_period')
    live_until = None
    if live_period and int(live_period) < LIVE_PERIOD_FOREVER:
        started = datetime.fromtimestamp(int(message.get('date') or 0), tz=dt_timezone.utc)
        live_until = started + timedelta(seconds=int(live_period))
    heading = location.get('heading')
    return LocationFix(
        telegram_user_id=int(sender['id']),
        lat=lat,
        lng=lng,
        heading=float(heading) if heading else None,
        # Telegram drops live_period from the final edit when sharing stops.
        is_live=bool(live_period),
        live_until=live_until,
        edited=edited,
    )


def active_order_for(driver) -> Order | None:
    return (
        Order.objects.filter(driver=driver, status__code__in=TRACKING_ELIGIBLE_STATUS_CODES)
        .select_related('status')
        .order_by('-id')
        .first()
    )


def _status_key(order_id: int) -> str:
    return f'tg_live_location:{order_id}'


def live_status(order_id: int) -> dict | None:
    """``{active, until, last_at}`` for the order map, or None if never shared."""
    data = cache.get(_status_key(order_id))
    if not isinstance(data, dict):
        return None
    until = data.get('until')
    active = bool(data.get('active'))
    if active and until:
        active = datetime.fromisoformat(until) > datetime.now(dt_timezone.utc)
    return {**data, 'active': active}


def _remember(order: Order, fix: LocationFix) -> None:
    cache.set(
        _status_key(order.id),
        {
            'active': fix.is_live,
            'until': fix.live_until.isoformat() if fix.live_until else None,
            'last_at': datetime.now(dt_timezone.utc).isoformat(),
        },
        STATUS_CACHE_TTL,
    )


def _push_fix(order: Order, driver, fix: LocationFix) -> bool:
    from rest_framework.test import APIRequestFactory, force_authenticate

    from apps.orders.views import OrderUpdateLocationView

    payload = {'lat': f'{fix.lat:.8f}', 'lng': f'{fix.lng:.8f}', 'app_state': 'background'}
    if fix.heading is not None:
        payload['heading'] = fix.heading
    request = APIRequestFactory().post(f'/api/orders/{order.id}/update-location/', payload, format='json')
    force_authenticate(request, user=driver)
    response = OrderUpdateLocationView.as_view()(request, pk=order.id)
    if response.status_code >= 400:
        logger.warning(
            'Telegram live location rejected',
            extra={'event': 'tg_live_location_rejected', 'order_id': order.id, 'status': response.status_code},
        )
        return False
    return True


# Replies for the first shared location; edits are taken silently.
REPLIES = {
    'live': {
        'ru': '📍 Геопозиция подключена к заказу №{order}. Можно открывать навигатор — клиент видит, где вы.',
        'uz': "📍 Joylashuv №{order} buyurtmaga ulandi. Navigatorni ochishingiz mumkin — mijoz qayerdaligingizni ko'radi.",
        'en': '📍 Location linked to order #{order}. You can open the navigator — the client sees where you are.',
    },
    'single': {
        'ru': (
            '📍 Точка сохранена в заказе №{order}. Чтобы клиент видел вас всю дорогу, '
            'отправьте «Транслировать геопозицию»: 📎 → Геопозиция → Транслировать.'
        ),
        'uz': (
            "📍 Nuqta №{order} buyurtmada saqlandi. Mijoz sizni butun yo'l davomida ko'rishi uchun "
            "«Jonli joylashuv»ni yuboring: 📎 → Joylashuv → Jonli joylashuvni ulashish."
        ),
        'en': (
            '📍 Point saved to order #{order}. To let the client follow you the whole way, '
            'share a live location: 📎 → Location → Share live location.'
        ),
    },
    'no_order': {
        'ru': 'Нет активного заказа, к которому можно подключить геопозицию.',
        'uz': "Joylashuvni ulash uchun faol buyurtma yo'q.",
        'en': 'There is no active order to link your location to.',
    },
}


def handle_location_update(update: dict, lang: str = 'ru') -> dict | None:
    """Apply a shared location. Returns a sendMessage reply for new messages, else None."""
    fix = parse_location_update(update)
    if fix is None:
        return None
    from apps.users.models import User

    driver = User.objects.filter(telegram_id=fix.telegram_user_id, is_driver=True, is_active=True).first()
    if driver is None:
        return None
    chat_id = fix.telegram_user_id
    order = active_order_for(driver)
    if order is None:
        if fix.edited:
            return None
        return {'method': 'sendMessage', 'chat_id': chat_id, 'text': REPLIES['no_order'][lang]}

    was_sharing = _sharing_now(order)
    _remember(order, fix)
    if was_sharing and not fix.is_live:
        remind_sharing_stopped(order)
    if not _push_fix(order, driver, fix) or fix.edited:
        return None
    kind = 'live' if fix.is_live else 'single'
    return {'method': 'sendMessage', 'chat_id': chat_id, 'text': REPLIES[kind][lang].format(order=order.id)}


# --- Reminders -------------------------------------------------------------
# Telegram never lets a bot start live location for the user, so the bot
# reminds the driver at the moments it matters. Users have no language field
# yet, so reminders are bilingual like other bot texts for drivers.

HOW_TO = (
    "📎 → Joylashuv → «Jonli joylashuvni ulashish» → 8 soat\n"
    "📎 → Геопозиция → «Транслировать геопозицию» → 8 часов"
)
REMINDERS = {
    'assigned': (
        "🚚 №{order} buyurtma sizniki! Yo'lga chiqishdan oldin shu chatda jonli joylashuvni yoqing — "
        "navigatorda ham mijoz sizni ko'radi.\n"
        "🚚 Заказ №{order} ваш! Перед выездом включите в этом чате трансляцию геопозиции — "
        "клиент будет видеть вас и в навигаторе."
    ),
    'trip': (
        "📍 №{order} reys boshlandi, lekin jonli joylashuv yoqilmagan. Mijoz sizni ko'rmayapti.\n"
        "📍 Рейс №{order} начался, но трансляция геопозиции не включена. Клиент вас не видит."
    ),
    'stopped': (
        "⚠️ №{order} reys davom etmoqda, jonli joylashuv to'xtadi. Iltimos, qayta yoqing.\n"
        "⚠️ Рейс №{order} ещё идёт, а трансляция геопозиции остановилась. Включите её снова."
    ),
}
# One trip reminder per hour at most, whatever triggered it.
NAG_TTL = 60 * 60
ASSIGNED_TTL = 7 * 24 * 60 * 60
# GPS from any source (Mini App in front, mobile app) this recent means the
# client already sees the driver: no need to ask for live location.
FRESH_FIX_SECONDS = 10 * 60


def _send_reminder(order: Order, kind: str) -> bool:
    from apps.notifications.telegram_bot import queue_user_notification

    driver = order.driver
    if driver is None or not getattr(driver, 'telegram_id', None):
        return False
    text = f'{REMINDERS[kind].format(order=order.id)}\n\n{HOW_TO}'
    return queue_user_notification(driver, '', text, order_id=order.id)


def _sharing_now(order: Order) -> bool:
    status = live_status(order.id)
    return bool(status and status.get('active'))


def remind_on_status(order: Order) -> None:
    """Called on every Order save; sends at most once per order and status."""
    if not order.driver_id:
        return
    code = getattr(order.status, 'code', '')
    if code == 'approved_by_client':
        if cache.add(f'tg_live_remind:{order.id}:assigned', 1, ASSIGNED_TTL):
            _send_reminder(order, 'assigned')
    elif code in ('in_progress', 'in_transit'):
        if _sharing_now(order) or not cache.add(f'tg_live_remind:{order.id}:trip', 1, ASSIGNED_TTL):
            return
        if cache.add(f'tg_live_nag:{order.id}', 1, NAG_TTL):
            _send_reminder(order, 'trip')


def remind_sharing_stopped(order: Order) -> None:
    if getattr(order.status, 'code', '') not in ('in_progress', 'in_transit'):
        return
    if cache.add(f'tg_live_nag:{order.id}', 1, NAG_TTL):
        _send_reminder(order, 'stopped')


def remind_trips_without_location(now: datetime | None = None) -> int:
    """Periodic: active trips whose driver is invisible and not sharing."""
    from django.utils import timezone

    now = now or timezone.now()
    fresh_since = now - timedelta(seconds=FRESH_FIX_SECONDS)
    sent = 0
    orders = (
        Order.objects.filter(status__code__in=('in_progress', 'in_transit'), driver__telegram_id__isnull=False)
        .select_related('status', 'driver')
    )
    for order in orders:
        if order.driver_last_seen_at and order.driver_last_seen_at >= fresh_since:
            continue
        if _sharing_now(order):
            continue
        if cache.add(f'tg_live_nag:{order.id}', 1, NAG_TTL):
            kind = 'stopped' if live_status(order.id) else 'trip'
            sent += int(_send_reminder(order, kind))
    return sent
