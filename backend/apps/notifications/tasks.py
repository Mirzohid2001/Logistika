try:
    from celery import shared_task
    task_decorator = shared_task
except ImportError:
    def task_decorator(func):
        return func

from .push_queue import process_pending_push_queue


@task_decorator
def retry_failed_push_notifications():
    return process_pending_push_queue()


TELEGRAM_MAX_RETRIES = 3


def _telegram_task(func):
    try:
        from celery import shared_task
    except ImportError:  # pragma: no cover
        return func
    return shared_task(
        bind=True,
        max_retries=TELEGRAM_MAX_RETRIES,
        name=f'apps.notifications.tasks.{func.__name__}',
    )(func)


@_telegram_task
def send_telegram_notification(self, user_id: int, text: str, route: str = ''):
    """Mirror a notification to the user's Telegram chat (Mini App users have no FCM)."""
    import logging

    from .telegram_bot import TelegramSendError, deliver_user_notification

    try:
        return deliver_user_notification(user_id, text, route)
    except TelegramSendError as exc:
        retries = getattr(getattr(self, 'request', None), 'retries', 0) or 0
        if retries >= TELEGRAM_MAX_RETRIES:
            logging.getLogger(__name__).warning(
                'Telegram notification dropped after retries',
                extra={'event': 'telegram_notify_dropped', 'user_id': user_id, 'error': str(exc)},
            )
            return False
        countdown = int(exc.retry_after or 30 * (2 ** retries))
        raise self.retry(exc=exc, countdown=min(countdown, 600))
