"""Read new posts from the source channels and turn recognised loads into advertisements.

Reading (Telethon, async) and saving (Django ORM, sync) are separate steps:
``fetch_new_posts`` returns plain data, ``import_posts`` writes it.
"""
from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from datetime import datetime, timedelta

from django.conf import settings
from django.contrib.auth.hashers import make_password
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.advertisements.models import Advertisement
from apps.common.moderation import objectionable_text
from apps.locations.models import City

from .models import CargoImportAccount, CargoImportSource, ImportedCargoPost
from .parser import CityIndex, ParsedLoad, parse_post, text_fingerprint

logger = logging.getLogger(__name__)

FIRST_RUN_LIMIT = 30      # messages read from a channel the first time
RUN_LIMIT = 200           # messages per channel per run afterwards
MAX_POST_AGE = timedelta(hours=24)


@dataclass
class RawPost:
    source_id: int
    message_id: int
    posted_at: datetime
    text: str


def import_client():
    """The system 'client' that owns imported advertisements."""
    from apps.users.models import User

    phone = getattr(settings, 'CARGO_IMPORT_CLIENT_PHONE', '+998000000001')
    user, created = User.objects.get_or_create(
        phone=phone,
        defaults={'first_name': 'Telegram', 'last_name': 'yuklar', 'is_client': True, 'is_driver': False,
                  'password': make_password(None)},
    )
    return user


# --- reading --------------------------------------------------------------------------------

async def _fetch(account: CargoImportAccount, sources: list[CargoImportSource]) -> tuple[list[RawPost], dict]:
    from telethon import TelegramClient
    from telethon.errors import FloodWaitError
    from telethon.sessions import StringSession

    posts: list[RawPost] = []
    errors: dict[int, str] = {}
    client = TelegramClient(StringSession(account.session), account.api_id, account.api_hash)
    await client.connect()
    try:
        if not await client.is_user_authorized():
            raise RuntimeError('import account is not logged in (run cargo_import_login)')
        for source in sources:
            try:
                limit = RUN_LIMIT if source.last_message_id else FIRST_RUN_LIMIT
                async for message in client.iter_messages(
                    source.username, min_id=source.last_message_id, limit=limit,
                ):
                    # photo-only posts come with empty text: kept so the cursor moves past them
                    posts.append(RawPost(source.id, message.id, message.date, message.message or ''))
            except FloodWaitError as exc:
                errors[source.id] = f'flood_wait {exc.seconds}s'
                break
            except Exception as exc:  # channel renamed / private / banned
                errors[source.id] = f'{exc.__class__.__name__}: {exc}'[:500]
    finally:
        await client.disconnect()
    return posts, errors


def fetch_new_posts(account: CargoImportAccount, sources: list[CargoImportSource]) -> tuple[list[RawPost], dict]:
    return asyncio.run(_fetch(account, sources))


# --- saving ---------------------------------------------------------------------------------

def _city_label(city: City, lang: str) -> str:
    return getattr(city, f'name_{lang}', '') or city.name_ru or city.name_en


def _is_duplicate(fingerprint: str, load: ParsedLoad, since: datetime) -> bool:
    recent = ImportedCargoPost.objects.filter(status=ImportedCargoPost.STATUS_IMPORTED, created_at__gte=since)
    if recent.filter(fingerprint=fingerprint).exists():
        return True
    contact = load.contact_phone
    if not contact:
        return False
    return Advertisement.objects.filter(
        source=Advertisement.SOURCE_TELEGRAM,
        contact_phone=contact,
        departure_city_id=load.departure_city_id,
        destination_city_id=load.destination_city_id,
        created_at__gte=since,
    ).exists()


def create_advertisement(load: ParsedLoad, text: str, url: str, owner) -> Advertisement:
    cities = City.objects.in_bulk([load.departure_city_id, load.destination_city_id])
    dep, dest = cities[load.departure_city_id], cities[load.destination_city_id]
    titles = {lang: f'{_city_label(dep, lang)} → {_city_label(dest, lang)}' for lang in ('ru', 'uz', 'en')}
    description = text.strip()[:3000]
    contact_name = f'@{load.contact_username}' if load.contact_username else ''
    return Advertisement.objects.create(
        client=owner,
        title_ru=titles['ru'][:200], title_uz=titles['uz'][:200], title_en=titles['en'][:200],
        description_ru=description, description_uz=description, description_en=description,
        weight=load.weight_kg,
        departure_city=dep, departure_address=_city_label(dep, 'ru'),
        destination_city=dest, destination_address=_city_label(dest, 'ru'),
        cargo_category=load.category,
        required_body_type=load.body_type,
        requires_reefer=load.body_type == 'reefer',
        proposed_cost=load.price,
        currency=load.currency,
        contact_name=contact_name[:255],
        contact_phone=load.contact_phone,
        source=Advertisement.SOURCE_TELEGRAM,
        source_url=url,
    )


def import_posts(posts: list[RawPost], *, cities: CityIndex | None = None, now: datetime | None = None) -> dict:
    """Save posts (idempotent per source+message). Returns counters."""
    now = now or timezone.now()
    cities = cities or CityIndex.from_db()
    owner = import_client()
    sources = CargoImportSource.objects.in_bulk({p.source_id for p in posts})
    stats = {'imported': 0, 'skipped': 0, 'duplicate': 0}
    cursor: dict[int, int] = {}

    for post in sorted(posts, key=lambda p: (p.source_id, p.message_id)):
        source = sources.get(post.source_id)
        if source is None:
            continue
        cursor[source.id] = max(cursor.get(source.id, source.last_message_id), post.message_id)
        if not post.text:
            continue
        if ImportedCargoPost.objects.filter(source=source, message_id=post.message_id).exists():
            continue

        fingerprint = text_fingerprint(post.text)
        url = f'https://t.me/{source.username}/{post.message_id}'
        load, reason = parse_post(post.text, cities, ignore_usernames=(source.username,))
        if load is not None and objectionable_text(post.text):
            load, reason = None, 'objectionable_content'
        if load is not None and now - post.posted_at > MAX_POST_AGE:
            load, reason = None, 'too_old'
        status = ImportedCargoPost.STATUS_SKIPPED
        advertisement = None
        if load is not None:
            if _is_duplicate(fingerprint, load, now - timedelta(hours=24)):
                status, reason = ImportedCargoPost.STATUS_DUPLICATE, 'duplicate'
            else:
                status = ImportedCargoPost.STATUS_IMPORTED
        try:
            with transaction.atomic():
                if status == ImportedCargoPost.STATUS_IMPORTED:
                    advertisement = create_advertisement(load, post.text, url, owner)
                ImportedCargoPost.objects.create(
                    source=source, message_id=post.message_id, posted_at=post.posted_at,
                    text=post.text[:5000], fingerprint=fingerprint, status=status, reason=reason,
                    advertisement=advertisement,
                )
        except IntegrityError:
            continue  # imported by a concurrent run
        stats[status] += 1
        if status == ImportedCargoPost.STATUS_IMPORTED:
            source.imported_count += 1
        else:
            source.skipped_count += 1

    for source in sources.values():
        source.last_message_id = cursor.get(source.id, source.last_message_id)
        source.last_checked_at = now
        source.save(update_fields=['last_message_id', 'last_checked_at', 'imported_count', 'skipped_count'])
    return stats


def run_import() -> dict:
    """One polling round over all active sources."""
    account = CargoImportAccount.load()
    if not account.is_ready:
        return {'skipped': 'account_not_ready'}
    sources = list(CargoImportSource.objects.filter(is_active=True))
    if not sources:
        return {'skipped': 'no_sources'}
    try:
        posts, errors = fetch_new_posts(account, sources)
    except Exception as exc:
        account.last_error = f'{exc.__class__.__name__}: {exc}'[:2000]
        account.last_run_at = timezone.now()
        account.save(update_fields=['last_error', 'last_run_at'])
        logger.warning('Cargo import fetch failed', extra={'event': 'cargo_import_failed', 'error': str(exc)})
        return {'error': account.last_error}
    stats = import_posts(posts)
    now = timezone.now()
    for source in sources:
        CargoImportSource.objects.filter(pk=source.pk).update(
            last_error=errors.get(source.id, ''), last_checked_at=now,
        )
    account.last_error = '; '.join(f'#{k}: {v}' for k, v in errors.items())[:2000]
    account.last_run_at = timezone.now()
    account.save(update_fields=['last_error', 'last_run_at'])
    return {**stats, 'errors': len(errors)}


def close_expired_imports(now: datetime | None = None) -> int:
    hours = int(getattr(settings, 'CARGO_IMPORT_TTL_HOURS', 48))
    cutoff = (now or timezone.now()) - timedelta(hours=hours)
    return Advertisement.objects.filter(
        source=Advertisement.SOURCE_TELEGRAM, is_closed=False, created_at__lt=cutoff,
    ).update(is_closed=True, updated_at=timezone.now())
