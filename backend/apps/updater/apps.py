from django.apps import AppConfig
from django.utils.translation import gettext_lazy as _


class UpdaterConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.updater'
    verbose_name = _('Updater')
