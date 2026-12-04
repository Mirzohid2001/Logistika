"""Telegram Bot API delivery.

Mini App users have no FCM push, so every notification that is allowed on the
``push`` channel is mirrored as a bot message to ``user.telegram_id``. Sending
always happens in a Celery task after the surrounding transaction commits, so
a slow or failing Telegram API never blocks or breaks the request.
"""
from __future__ import annotations

import logging

import requests
from django.conf import settings
from django.db import transaction

logger = logging.getLogger(__name__)

MAX_MESSAGE_LENGTH = 4096
REQUEST_TIMEOUT = (5, 10)


class TelegramSendError(Exception):
    """Transient Telegram API failure that is worth retrying."""

    def __init__(self, message: str, retry_after: int | None = None):
        super().__init__(message)
        self.retry_after = retry_after


class TelegramPermanentError(Exception):
    """Failure that will not go away by retrying (blocked bot, bad chat id, ...)."""


def bot_token() -> str:
    return str(getattr(settings, 'TELEGRAM_BOT_TOKEN', '') or '')


def telegram_notifications_enabled() -> bool:
    return bool(bot_token()) and bool(getattr(settings, 'TELEGRAM_NOTIFICATIONS_ENABLED', True))


def webapp_url(route: str = '') -> str:
    """Mini App URL with an optional hash route; '' when TELEGRAM_WEBAPP_URL is unset."""
    base = str(getattr(settings, 'TELEGRAM_WEBAPP_URL', '') or '').strip()
    if not base:
        return ''
    base = base.split('#', 1)[0]
    if not route:
        return base
    return f'{base}#{route}' if route.startswith('/') else f'{base}#/{route}'


def startapp_link(start_param: str = '') -> str:
    """``https://t.me/<bot>/<short>?startapp=<param>`` (bot-only form when short name empty)."""
    bot = str(getattr(settings, 'TELEGRAM_BOT_USERNAME', '') or 'logivo_bot').lstrip('@').strip()
    short_name = str(getattr(settings, 'TELEGRAM_WEBAPP_SHORT_NAME', '') or '').strip().strip('/')
    base = f'https://t.me/{bot}/{short_name}' if short_name else f'https://t.me/{bot}'
    return f'{base}?startapp={start_param}' if start_param else base


def notification_route(order_id=None, chat_id=None, advertisement_id=None) -> str:
    if chat_id:
        return f'/chats/{chat_id}'
    if order_id:
        return f'/orders/{order_id}'
    if advertisement_id:
        return f'/ads/{advertisement_id}'
    return ''


def build_message_text(title: str, message: str) -> str:
    title = str(title or '').strip()
    message = str(message or '').strip()
    text = f'{title}\n\n{message}' if title and message else (title or message)
    return text[:MAX_MESSAGE_LENGTH]


def send_message(chat_id, text: str, reply_markup: dict | None = None, parse_mode: str | None = None) -> dict:
    """POST sendMessage. Raises TelegramPermanentError / TelegramSendError on failure."""
    token = bot_token()
    if not token:
        raise TelegramPermanentError('bot_token_missing')
    base = getattr(settings, 'TELEGRAM_API_BASE_URL', 'https://api.telegram.org')
    payload: dict = {
        'chat_id': chat_id,
        'text': text[:MAX_MESSAGE_LENGTH],
        'disable_web_page_preview': True,
    }
    if reply_markup:
        payload['reply_markup'] = reply_markup
    if parse_mode:
        payload['parse_mode'] = parse_mode
    try:
        response = requests.post(f'{base}/bot{token}/sendMessage', json=payload, timeout=REQUEST_TIMEOUT)
    except requests.RequestException as exc:
        raise TelegramSendError(f'network_error: {exc.__class__.__name__}') from exc

    try:
        body = response.json()
    except ValueError:
        body = {}
    if response.status_code == 200 and body.get('ok'):
        return body.get('result') or {}

    description = str(body.get('description') or response.status_code)
    if response.status_code == 429:
        retry_after = (body.get('parameters') or {}).get('retry_after')
        raise TelegramSendError(f'rate_limited: {description}', retry_after=retry_after)
    if response.status_code >= 500:
        raise TelegramSendError(f'server_error: {description}')
    # 400 (chat not found, bad markup), 401 (bad token), 403 (bot blocked / kicked).
    raise TelegramPermanentError(f'{response.status_code}: {description}')


def deliver_user_notification(user_id: int, text: str, route: str = '') -> bool:
    """Send one notification to a user's Telegram chat. Returns True when sent."""
    from apps.users.models import User

    if not telegram_notifications_enabled():
        return False
    telegram_id = User.objects.filter(pk=user_id).values_list('telegram_id', flat=True).first()
    if not telegram_id:
        return False

    reply_markup = None
    url = webapp_url(route)
    if url:
        reply_markup = {'inline_keyboard': [[{'text': 'Ochish', 'web_app': {'url': url}}]]}
    try:
        send_message(telegram_id, text, reply_markup)
    except TelegramPermanentError as exc:
        logger.warning(
            'Telegram notification not delivered',
            extra={'event': 'telegram_notify_rejected', 'user_id': user_id, 'error': str(exc)},
        )
        return False
    return True


def queue_user_notification(
    user,
    title: str,
    message: str,
    order_id=None,
    chat_id=None,
    advertisement_id=None,
) -> bool:
    """Schedule a Telegram copy of a notification (after commit). Never raises."""
    try:
        if not telegram_notifications_enabled() or not getattr(user, 'telegram_id', None):
            return False
        from .tasks import send_telegram_notification

        text = build_message_text(title, message)
        if not text:
            return False
        route = notification_route(order_id=order_id, chat_id=chat_id, advertisement_id=advertisement_id)
        user_id = user.id

        def _enqueue():
            try:
                delay = getattr(send_telegram_notification, 'delay', None)
                if callable(delay):
                    delay(user_id, text, route)
                else:
                    send_telegram_notification(user_id, text, route)
            except Exception:
                logger.exception(
                    'Telegram notification enqueue failed',
                    extra={'event': 'telegram_notify_enqueue_failed', 'user_id': user_id},
                )

        transaction.on_commit(_enqueue)
        return True
    except Exception:
        logger.exception('Telegram notification scheduling failed', extra={'event': 'telegram_notify_failed'})
        return False
