from django.apps import AppConfig
from django.utils.translation import gettext_lazy as _


class AdvertisementsConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.advertisements'
    verbose_name = _('Advertisements')

    def ready(self):
        import apps.advertisements.signals  # noqa: F401
