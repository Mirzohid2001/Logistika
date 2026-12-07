"""Incoming Telegram bot updates: a welcome message with a button that opens the Mini App.

Telegram POSTs every update to ``/api/telegram/webhook/`` and signs it with the
``X-Telegram-Bot-Api-Secret-Token`` header (``TELEGRAM_WEBHOOK_SECRET``). The reply
is returned in the webhook response itself (``{"method": "sendMessage", ...}``),
so answering a user makes no outgoing request. Register the webhook and the bot
descriptions with ``manage.py telegram_setup_bot``.
"""
from __future__ import annotations

import hmac
import logging
import re
from urllib.parse import urlencode

from django.conf import settings
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .telegram_bot import webapp_url

logger = logging.getLogger(__name__)

REFERRAL_RE = re.compile(r'^ref[_-]([A-Za-z0-9_-]{3,64})$', re.IGNORECASE)

WELCOME = {
    'ru': (
        'Здравствуйте{name}! 👋\n\n'
        'Logivo — грузоперевозки по Узбекистану в одном приложении:\n'
        '📦 разместите груз и получите предложения от перевозчиков;\n'
        '🚚 найдите заказы для своей машины;\n'
        '💬 договаривайтесь в чате и следите за доставкой.\n\n'
        'Нажмите кнопку ниже, чтобы открыть приложение.'
    ),
    'uz': (
        'Assalomu alaykum{name}! 👋\n\n'
        "Logivo — O'zbekiston bo'ylab yuk tashish bitta ilovada:\n"
        "📦 yukingizni joylang va tashuvchilardan takliflar oling;\n"
        '🚚 mashinangiz uchun buyurtmalar toping;\n'
        "💬 chatda kelishing va yetkazib berishni kuzating.\n\n"
        'Ilovani ochish uchun quyidagi tugmani bosing.'
    ),
    'en': (
        'Hello{name}! 👋\n\n'
        'Logivo is freight transport across Uzbekistan in one app:\n'
        '📦 post a load and get offers from carriers;\n'
        '🚚 find orders for your truck;\n'
        '💬 agree in chat and track the delivery.\n\n'
        'Tap the button below to open the app.'
    ),
}

BUTTON = {'ru': '🚚 Открыть Logivo', 'uz': '🚚 Logivo’ni ochish', 'en': '🚚 Open Logivo'}

# Shown on the bot's profile before the user presses Start (set by telegram_setup_bot).
DESCRIPTION = {
    'ru': 'Logivo — грузоперевозки по Узбекистану. Размещайте грузы, находите заказы для своей машины '
          'и договаривайтесь с перевозчиками прямо в Telegram. Нажмите «Старт».',
    'uz': "Logivo — O'zbekiston bo'ylab yuk tashish. Yuk joylang, mashinangiz uchun buyurtma toping "
          "va tashuvchilar bilan to'g'ridan-to'g'ri Telegramda kelishing. «Start» tugmasini bosing.",
    'en': 'Logivo is freight transport across Uzbekistan. Post loads, find orders for your truck '
          'and deal with carriers right in Telegram. Press Start.',
}
SHORT_DESCRIPTION = {
    'ru': 'Грузоперевозки по Узбекистану: грузы, заказы и перевозчики в Telegram.',
    'uz': "O'zbekiston bo'ylab yuk tashish: yuklar, buyurtmalar va tashuvchilar Telegramda.",
    'en': 'Freight across Uzbekistan: loads, orders and carriers in Telegram.',
}


def language_of(user: dict | None) -> str:
    code = str((user or {}).get('language_code') or '').lower()
    if code.startswith('uz'):
        return 'uz'
    if code.startswith('en'):
        return 'en'
    return 'ru'


def referral_from_start(text: str) -> str | None:
    """``/start ref_<code>`` → ``<code>``."""
    parts = (text or '').split(maxsplit=1)
    if len(parts) < 2 or not parts[0].split('@', 1)[0] == '/start':
        return None
    match = REFERRAL_RE.match(parts[1].strip())
    return match.group(1) if match else None


def button_url(referral: str | None) -> str:
    """Mini App URL; a referral travels as ``?ref=`` (the Mini App reads it on launch)."""
    url = webapp_url()
    if url and referral:
        url = f'{url}{"&" if "?" in url else "?"}{urlencode({"ref": referral})}'
    return url


def welcome_reply(message: dict) -> dict | None:
    """sendMessage call answering a private message, or None when there is nothing to say."""
    chat = message.get('chat') or {}
    if chat.get('type') != 'private' or not chat.get('id'):
        return None
    sender = message.get('from') or {}
    lang = language_of(sender)
    first_name = str(sender.get('first_name') or '').strip()[:64]
    reply = {
        'method': 'sendMessage',
        'chat_id': chat['id'],
        'text': WELCOME[lang].format(name=f', {first_name}' if first_name else ''),
        'disable_web_page_preview': True,
    }
    url = button_url(referral_from_start(str(message.get('text') or '')))
    if url:
        reply['reply_markup'] = {'inline_keyboard': [[{'text': BUTTON[lang], 'web_app': {'url': url}}]]}
    return reply


class TelegramWebhookView(APIView):
    authentication_classes: list = []
    permission_classes = [AllowAny]
    throttle_classes: list = []

    def post(self, request):
        secret = str(getattr(settings, 'TELEGRAM_WEBHOOK_SECRET', '') or '')
        given = request.headers.get('X-Telegram-Bot-Api-Secret-Token', '')
        if not secret or not hmac.compare_digest(given.encode(), secret.encode()):
            return Response(status=403)
        update = request.data if isinstance(request.data, dict) else {}
        message = update.get('message') if isinstance(update.get('message'), dict) else None
        edited = update.get('edited_message') if isinstance(update.get('edited_message'), dict) else None
        if (message and message.get('location')) or (edited and edited.get('location')):
            # A driver sharing (live) location: tracking, never the welcome text.
            from apps.orders.telegram_live import handle_location_update

            try:
                reply = handle_location_update(update, language_of((message or edited).get('from')))
            except Exception:
                logger.exception('Telegram location update failed', extra={'event': 'tg_live_location_failed'})
                reply = None
            return Response(reply or {})
        reply = welcome_reply(message) if message else None
        return Response(reply or {})
