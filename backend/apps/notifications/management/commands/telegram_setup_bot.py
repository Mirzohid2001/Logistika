"""Point the bot's webhook at this server and set its profile descriptions (ru / uz / en).

    python manage.py telegram_setup_bot --base-url https://api.logivo.uz

Needs TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET. Safe to run again.
Note: while a webhook is set, getUpdates polling of the same bot stops working.
"""
import requests
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from apps.notifications.bot_webhook import DESCRIPTION, SHORT_DESCRIPTION


class Command(BaseCommand):
    help = 'Register the Telegram webhook and the bot descriptions.'

    def add_arguments(self, parser):
        parser.add_argument('--base-url', required=True, help='Public API origin, e.g. https://api.logivo.uz')
        parser.add_argument('--skip-descriptions', action='store_true')

    def call(self, method: str, **payload):
        token = settings.TELEGRAM_BOT_TOKEN
        base = getattr(settings, 'TELEGRAM_API_BASE_URL', 'https://api.telegram.org')
        response = requests.post(f'{base}/bot{token}/{method}', json=payload, timeout=(5, 15))
        body = response.json() if response.content else {}
        if not body.get('ok'):
            raise CommandError(f'{method} failed: {body.get("description") or response.status_code}')
        self.stdout.write(f'{method}: ok')

    def handle(self, *args, base_url, skip_descriptions, **options):
        if not settings.TELEGRAM_BOT_TOKEN:
            raise CommandError('TELEGRAM_BOT_TOKEN is not set')
        secret = getattr(settings, 'TELEGRAM_WEBHOOK_SECRET', '')
        if not secret:
            raise CommandError('TELEGRAM_WEBHOOK_SECRET is not set')
        if not base_url.startswith('https://'):
            raise CommandError('--base-url must be https://')

        self.call(
            'setWebhook',
            url=f'{base_url.rstrip("/")}/api/telegram/webhook/',
            secret_token=secret,
            # edited_message carries every later point of a driver's live location.
            allowed_updates=['message', 'edited_message'],
            drop_pending_updates=False,
        )
        if skip_descriptions:
            return
        for lang in ('ru', 'uz', 'en'):
            code = {} if lang == 'ru' else {'language_code': lang}
            self.call('setMyDescription', description=DESCRIPTION[lang], **code)
            self.call('setMyShortDescription', short_description=SHORT_DESCRIPTION[lang], **code)
