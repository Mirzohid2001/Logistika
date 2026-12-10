"""Manage sources and run one import round by hand.

    python manage.py cargo_import_run --add yuk_markazi gruz_uz
    python manage.py cargo_import_run            # one polling round, prints counters
    python manage.py cargo_import_run --dry-run  # parse the latest posts, save nothing
"""
from django.core.management.base import BaseCommand, CommandError

from apps.cargo_import.models import CargoImportAccount, CargoImportSource


class Command(BaseCommand):
    help = 'Add cargo import sources and/or run one import round.'

    def add_arguments(self, parser):
        parser.add_argument('--add', nargs='+', default=[], metavar='USERNAME')
        parser.add_argument('--dry-run', action='store_true', help='Fetch and parse only; print the results.')

    def handle(self, *args, add, dry_run, **options):
        for username in add:
            source, created = CargoImportSource.objects.get_or_create(username=username.strip().lstrip('@'))
            self.stdout.write(f'{"added" if created else "exists"}: @{source.username}')
        if add and not dry_run:
            return

        if dry_run:
            from apps.cargo_import.importer import fetch_new_posts
            from apps.cargo_import.parser import CityIndex, parse_post

            account = CargoImportAccount.load()
            if not account.is_ready:
                raise CommandError('Account is not logged in (cargo_import_login)')
            sources = list(CargoImportSource.objects.filter(is_active=True))
            for source in sources:
                source.last_message_id = 0  # read the latest posts without moving the cursor
            posts, errors = fetch_new_posts(account, sources)
            cities = CityIndex.from_db()
            names = {s.id: s.username for s in sources}
            ok = 0
            for post in posts:
                load, reason = parse_post(post.text, cities, ignore_usernames=(names[post.source_id],))
                ok += load is not None
                summary = (
                    f'{load.departure_city_id}->{load.destination_city_id} {load.weight_kg}kg '
                    f'{load.price or "-"} {load.currency} {load.body_type} {load.contact_phone or load.contact_username}'
                    if load else reason
                )
                self.stdout.write(f'@{names[post.source_id]}/{post.message_id}: {summary}')
            self.stdout.write(f'parsed {ok}/{len(posts)}; errors: {errors}')
            return

        from apps.cargo_import.importer import run_import

        self.stdout.write(str(run_import()))
