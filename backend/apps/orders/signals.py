import logging

from django.db.models.signals import post_save
from django.dispatch import receiver

from .models import Order

logger = logging.getLogger(__name__)


@receiver(post_save, sender=Order, dispatch_uid='order_telegram_live_reminders')
def order_telegram_live_reminders(sender, instance: Order, raw=False, **kwargs):
    if raw or not instance.driver_id:
        return
    try:
        from .telegram_live import remind_on_status

        remind_on_status(instance)
    except Exception:
        logger.exception('Live location reminder failed', extra={'event': 'tg_live_remind_failed'})
