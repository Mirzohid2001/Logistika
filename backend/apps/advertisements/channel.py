"""Post new cargo advertisements to the public Telegram cargo channel.

Only public lane data is published (route cities, weight, price, cargo
category). Addresses, contact/receiver names and phones are never included:
those stay hidden from non-participants in the API as well.
"""
from __future__ import annotations

import logging
import re
from decimal import Decimal
from html import escape as _html_escape
from urllib.parse import urlencode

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


def escape(text: str) -> str:
    return _html_escape(text, quote=False)


def _format_number(value: Decimal, decimals: int = 0) -> str:
    text = f'{value:,.{decimals}f}'.replace(',', ' ')
    if decimals and '.' in text:
        text = text.rstrip('0').rstrip('.')
    return text


def _city_name(city) -> str:
    if city is None:
        return '?'
    return city.name_uz or city.name_ru or city.name_en or '?'


def _flag(city) -> str:
    """Country flag emoji from the ISO code (UZ → 🇺🇿)."""
    code = (getattr(getattr(city, 'country', None), 'code', '') or '').upper()
    if len(code) != 2 or not code.isalpha():
        return '📍'
    return ''.join(chr(0x1F1E6 + ord(ch) - ord('A')) for ch in code)


def _hashtag(text: str) -> str:
    word = re.sub(r"[^\w]+", '', (text or '').replace("'", '').replace('ʻ', ''))
    return f'#{word}' if word else ''


BODY_TYPE_LABELS = {
    'tent': 'Tent', 'reefer': 'Refrijerator', 'tanker': 'Sisterna', 'open': 'Ochiq (bort)', 'van': 'Furgon',
}


def _weight_label(weight) -> str:
    kg = Decimal(str(weight or 0))
    if kg <= 0:
        return ''
    if kg >= 1000:
        return f'{_format_number(kg / 1000, 2).replace(".", ",")} t'
    return f'{_format_number(kg)} kg'


def _price_label(advertisement: Advertisement) -> str:
    if not advertisement.proposed_cost:
        return 'Kelishiladi'
    currency = (advertisement.currency or 'UZS').upper()
    amount = Decimal(str(advertisement.proposed_cost))
    if currency == 'USD':
        return f'{_format_number(amount, 2)} $'
    if currency == 'UZS':
        return f"{_format_number(amount)} so'm"
    return f'{_format_number(amount, 2)} {currency}'


def build_channel_message(advertisement: Advertisement) -> str:
    """Telegram HTML post. Only public lane data: never addresses, names or phones."""
    dep, dest = advertisement.departure_city, advertisement.destination_city
    dep_name, dest_name = _city_name(dep), _city_name(dest)
    lines = [
        '🔥 <b>YANGI YUK</b>' if not advertisement.source else '🆕 <b>YANGI YUK</b>',
        '',
        f'{_flag(dep)} <b>{escape(dep_name.upper())}</b>  ➜  {_flag(dest)} <b>{escape(dest_name.upper())}</b>',
        '',
    ]
    category = CARGO_CATEGORY_LABELS.get(advertisement.cargo_category or 'general', advertisement.cargo_category)
    if category:
        lines.append(f'📦 Yuk: {escape(category)}')
    weight = _weight_label(advertisement.weight)
    if weight:
        lines.append(f'⚖️ Vazni: <b>{weight}</b>')
    body = BODY_TYPE_LABELS.get(advertisement.required_body_type or '')
    if body:
        lines.append(f'🚛 Kuzov: {body}')
    extras = []
    if advertisement.requires_adr:
        extras.append('⚠️ ADR')
    if advertisement.is_heavy:
        extras.append("🏋️ Og'ir yuk")
    if extras:
        lines.append(' · '.join(extras))
    lines.append(f'💰 Narxi: <b>{escape(_price_label(advertisement))}</b>')
    lines.append('')
    if advertisement.source:
        lines.append("📞 Yuk egasining raqami — «Raqamni ko'rish» tugmasida 👇")
    else:
        lines.append("✍️ Narxingizni taklif qiling — «Taklif berish» tugmasida 👇")
    tags = ' '.join(t for t in (_hashtag(dep_name), _hashtag(dest_name), _hashtag(body or '')) if t)
    if tags:
        lines.append('')
        lines.append(tags)
    return '\n'.join(lines)


def advertisement_link(advertisement_id: int) -> str:
    from apps.notifications.telegram_bot import startapp_link

    return startapp_link(f'ad_{advertisement_id}')


def build_channel_keyboard(advertisement: Advertisement) -> dict:
    from apps.notifications.telegram_bot import startapp_link

    link = advertisement_link(advertisement.id)
    main = "📞 Raqamni ko'rish" if advertisement.source else '✍️ Taklif berish'
    share_text = f'🚚 {_city_name(advertisement.departure_city)} → {_city_name(advertisement.destination_city)} — yuk bor!'
    share_url = 'https://t.me/share/url?' + urlencode({'url': link, 'text': share_text})
    return {
        'inline_keyboard': [
            [{'text': main, 'url': link}],
            [
                {'text': '🔎 Barcha yuklar', 'url': startapp_link('ads')},
                {'text': '📤 Ulashish', 'url': share_url},
            ],
        ],
    }


def post_advertisement(advertisement_id: int) -> bool:
    """Send the channel post now. Raises TelegramSendError on transient failures."""
    from apps.notifications.telegram_bot import TelegramPermanentError, send_message

    if not channel_posting_enabled():
        return False
    advertisement = (
        Advertisement.objects.select_related('departure_city__country', 'destination_city__country')
        .filter(pk=advertisement_id, is_closed=False)
        .first()
    )
    if advertisement is None:
        return False
    try:
        send_message(
            cargo_channel_id(), build_channel_message(advertisement), build_channel_keyboard(advertisement),
            parse_mode='HTML',
        )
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
