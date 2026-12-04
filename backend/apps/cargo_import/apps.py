from django.apps import AppConfig


class CargoImportConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.cargo_import'
    verbose_name = 'Cargo import (Telegram channels)'
