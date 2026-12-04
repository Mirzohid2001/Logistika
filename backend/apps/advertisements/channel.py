"""Post new cargo advertisements to the public Telegram cargo channel.

Only public lane data is published (route cities, weight, price, cargo
category). Addresses, contact/receiver names and phones are never included:
those stay hidden from non-participants in the API as well.
"""
from __future__ import annotations

import logging
from decimal import Decimal

from django.conf import settings
from django.db import transaction
from django.db.models.signals import post_save
from django.dispatch import receiver

from .models import Advertisement

logger = logging.getLogger(__name__)

CARGO_CATEGORY_LABELS = {
    'general': 'Umumiy yuk',
    'furniture': 'Mebel',
    'food': 'Oziq-ovqat',
    'electronics': 'Elektronika',
    'construction': 'Qurilish materiallari',
    'documents': 'Hujjatlar',
    'fragile': 'Mo\'rt yuk',
    'other': 'Boshqa',
}


def cargo_channel_id() -> str:
    return str(getattr(settings, 'TELEGRAM_CARGO_CHANNEL_ID', '') or '').strip()


def channel_posting_enabled() -> bool:
    from apps.notifications.telegram_bot import bot_token

    return bool(cargo_channel_id()) and bool(bot_token())


def _format_number(value: Decimal, decimals: int = 0) -> str:
    text = f'{value:,.{decimals}f}'.replace(',', ' ')
    if decimals and '.' in text:
        text = text.rstrip('0').rstrip('.')
    return text


def _city_name(city) -> str:
    if city is None:
        return '?'
    return city.name_uz or city.name_ru or city.name_en or '?'


def build_channel_message(advertisement: Advertisement) -> str:
    lines = [
        f'🚚 {_city_name(advertisement.departure_city)} → {_city_name(advertisement.destination_city)}',
    ]
    if advertisement.weight:
        lines.append(f'⚖️ {_format_number(Decimal(str(advertisement.weight)), 2)} kg')
    if advertisement.proposed_cost:
        currency = (advertisement.currency or 'UZS').upper()
        decimals = 2 if currency == 'USD' else 0
        lines.append(f'💰 {_format_number(Decimal(str(advertisement.proposed_cost)), decimals)} {currency}')
    else:
        lines.append('💰 Narx kelishiladi')
    category = CARGO_CATEGORY_LABELS.get(advertisement.cargo_category or 'general', advertisement.cargo_category)
    if category:
        lines.append(f'📦 {category}')
    lines.append('')
    if advertisement.source:
        lines.append("Yuk egasining telefoni — Logivo ilovasida 👇")
    else:
        lines.append('Batafsil va taklif berish — Logivo ilovasida 👇')
    return '\n'.join(lines)


def advertisement_link(advertisement_id: int) -> str:
    from apps.notifications.telegram_bot import startapp_link

    return startapp_link(f'ad_{advertisement_id}')


def post_advertisement(advertisement_id: int) -> bool:
    """Send the channel post now. Raises TelegramSendError on transient failures."""
    from apps.notifications.telegram_bot import TelegramPermanentError, send_message

    if not channel_posting_enabled():
        return False
    advertisement = (
        Advertisement.objects.select_related('departure_city', 'destination_city')
        .filter(pk=advertisement_id, is_closed=False)
        .first()
    )
    if advertisement is None:
        return False
    reply_markup = {
        'inline_keyboard': [[{'text': 'Ochish', 'url': advertisement_link(advertisement.id)}]],
    }
    try:
        send_message(cargo_channel_id(), build_channel_message(advertisement), reply_markup)
    except TelegramPermanentError as exc:
        logger.warning(
            'Cargo channel post rejected',
            extra={'event': 'cargo_channel_post_rejected', 'advertisement_id': advertisement_id, 'error': str(exc)},
        )
        return False
    return True


def schedule_channel_post(advertisement_id: int) -> None:
    from .tasks import post_advertisement_to_channel

    delay = getattr(post_advertisement_to_channel, 'delay', None)
    if callable(delay):
        delay(advertisement_id)
    else:  # pragma: no cover - celery missing
        post_advertisement_to_channel(advertisement_id)


@receiver(post_save, sender=Advertisement, dispatch_uid='advertisement_cargo_channel_post')
def advertisement_cargo_channel_post(sender, instance: Advertisement, created: bool, **kwargs):
    if not created or instance.is_closed or kwargs.get('raw'):
        return
    if instance.source and not instance.proposed_cost:
        return  # imported loads go to the channel only with a price
    try:
        if not channel_posting_enabled():
            return
    except Exception:
        return
    advertisement_id = instance.id

    def _after_commit():
        try:
            schedule_channel_post(advertisement_id)
        except Exception:
            logger.exception(
                'Cargo channel post enqueue failed',
                extra={'event': 'cargo_channel_post_enqueue_failed', 'advertisement_id': advertisement_id},
            )

    transaction.on_commit(_after_commit)
