"""Log the import account in to Telegram (interactive; run it yourself in a terminal).

    docker exec -it logivo-web-1 python manage.py cargo_import_login

Asks for api_id / api_hash (from https://my.telegram.org → API development tools),
the phone number, the login code Telegram sends, and the 2FA password if set.
The resulting session is stored in the database, never printed.
"""
import getpass

from django.core.management.base import BaseCommand, CommandError

from apps.cargo_import.models import CargoImportAccount


class Command(BaseCommand):
    help = 'Interactive Telegram login for the cargo import account.'

    def handle(self, *args, **options):
        from telethon.errors import SessionPasswordNeededError
        from telethon.sessions import StringSession
        from telethon.sync import TelegramClient

        account = CargoImportAccount.load()
        api_id = input(f'api_id [{account.api_id or ""}]: ').strip() or account.api_id
        api_hash = getpass.getpass('api_hash (hidden, Enter = keep): ').strip() or account.api_hash
        phone = input(f'phone [{account.phone}]: ').strip() or account.phone
        if not (api_id and api_hash and phone):
            raise CommandError('api_id, api_hash and phone are required')

        client = TelegramClient(StringSession(), int(api_id), api_hash)
        client.connect()
        try:
            client.send_code_request(phone)
            code = input('Code from Telegram: ').strip()
            try:
                client.sign_in(phone=phone, code=code)
            except SessionPasswordNeededError:
                client.sign_in(password=getpass.getpass('2FA password (hidden): '))
            me = client.get_me()
            account.api_id = int(api_id)
            account.api_hash = api_hash
            account.phone = phone
            account.session = client.session.save()
            account.last_error = ''
            account.save()
        finally:
            client.disconnect()
        self.stdout.write(self.style.SUCCESS(f'Logged in as {me.first_name} (id {me.id}). Session saved.'))
