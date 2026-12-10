from django.apps import AppConfig
from django.utils.translation import gettext_lazy as _


class BidsConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.bids'
    verbose_name = _('Bids')

    def ready(self):
        # Register bid signals
        from . import signals  # noqa: F401
