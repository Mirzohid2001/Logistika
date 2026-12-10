from django.apps import AppConfig
from django.utils.translation import gettext_lazy as _


class DispatcherConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.dispatcher'
    verbose_name = _('Dispatcher')
