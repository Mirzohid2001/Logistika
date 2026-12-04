import logging

from celery import shared_task
from django.conf import settings
from django.core.cache import cache

logger = logging.getLogger(__name__)

LOCK_KEY = 'cargo_import:run_lock'
LOCK_SECONDS = 15 * 60


@shared_task(ignore_result=True)
def import_cargo_channels():
    if not getattr(settings, 'CARGO_IMPORT_ENABLED', False):
        return {'skipped': 'disabled'}
    if not cache.add(LOCK_KEY, 1, LOCK_SECONDS):
        return {'skipped': 'already_running'}
    try:
        from .importer import run_import

        result = run_import()
        logger.info('Cargo import run', extra={'event': 'cargo_import_run', **{k: v for k, v in result.items() if k != 'error'}})
        return result
    finally:
        cache.delete(LOCK_KEY)


@shared_task(ignore_result=True)
def close_expired_cargo_imports():
    from .importer import close_expired_imports

    return close_expired_imports()
