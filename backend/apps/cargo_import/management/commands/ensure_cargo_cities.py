"""Cities the cargo channels talk about: all of Uzbekistan plus the main CIS freight hubs.

Idempotent: existing cities (matched by country + name_en) are left as they are.
"""
from django.core.management import call_command
from django.core.management.base import BaseCommand

from apps.locations.models import City, Country

COUNTRIES = {
    'RU': ('Россия', 'Russia', 'Rossiya'),
    'KZ': ('Казахстан', 'Kazakhstan', "Qozog'iston"),
    'KG': ('Кыргызстан', 'Kyrgyzstan', "Qirg'iziston"),
    'TJ': ('Таджикистан', 'Tajikistan', 'Tojikiston'),
    'TM': ('Туркменистан', 'Turkmenistan', 'Turkmaniston'),
    'BY': ('Беларусь', 'Belarus', 'Belarus'),
    'TR': ('Турция', 'Turkey', 'Turkiya'),
    'AF': ('Афганистан', 'Afghanistan', "Afg'oniston"),
}

# (country, name_ru, name_en, name_uz, lat, lng)
CITIES = [
    ('RU', 'Москва', 'Moscow', 'Moskva', 55.7558, 37.6173),
    ('RU', 'Санкт-Петербург', 'Saint Petersburg', 'Sankt-Peterburg', 59.9343, 30.3351),
    ('RU', 'Казань', 'Kazan', 'Qozon', 55.7961, 49.1064),
    ('RU', 'Екатеринбург', 'Yekaterinburg', 'Yekaterinburg', 56.8389, 60.6057),
    ('RU', 'Новосибирск', 'Novosibirsk', 'Novosibirsk', 55.0084, 82.9357),
    ('RU', 'Самара', 'Samara', 'Samara', 53.1959, 50.1002),
    ('RU', 'Уфа', 'Ufa', 'Ufa', 54.7388, 55.9721),
    ('RU', 'Челябинск', 'Chelyabinsk', 'Chelyabinsk', 55.1644, 61.4368),
    ('RU', 'Омск', 'Omsk', 'Omsk', 54.9885, 73.3242),
    ('RU', 'Краснодар', 'Krasnodar', 'Krasnodar', 45.0355, 38.9753),
    ('RU', 'Ростов-на-Дону', 'Rostov-on-Don', 'Rostov-na-Donu', 47.2357, 39.7015),
    ('RU', 'Волгоград', 'Volgograd', 'Volgograd', 48.7080, 44.5133),
    ('RU', 'Нижний Новгород', 'Nizhny Novgorod', 'Nijniy Novgorod', 56.2965, 43.9361),
    ('RU', 'Оренбург', 'Orenburg', 'Orenburg', 51.7682, 55.0969),
    ('RU', 'Тюмень', 'Tyumen', 'Tyumen', 57.1522, 65.5272),
    ('RU', 'Красноярск', 'Krasnoyarsk', 'Krasnoyarsk', 56.0153, 92.8932),
    ('RU', 'Астрахань', 'Astrakhan', 'Astraxan', 46.3497, 48.0408),
    ('KZ', 'Алматы', 'Almaty', 'Almati', 43.2220, 76.8512),
    ('KZ', 'Астана', 'Astana', 'Astana', 51.1694, 71.4491),
    ('KZ', 'Шымкент', 'Shymkent', 'Chimkent', 42.3417, 69.5901),
    ('KZ', 'Караганда', 'Karaganda', 'Qarag\'anda', 49.8047, 73.1094),
    ('KZ', 'Актобе', 'Aktobe', 'Aqto\'be', 50.2839, 57.1670),
    ('KZ', 'Тараз', 'Taraz', 'Taroz', 42.9000, 71.3667),
    ('KZ', 'Кызылорда', 'Kyzylorda', 'Qizilo\'rda', 44.8488, 65.4823),
    ('KZ', 'Атырау', 'Atyrau', 'Atirau', 47.0945, 51.9238),
    ('KG', 'Бишкек', 'Bishkek', 'Bishkek', 42.8746, 74.5698),
    ('KG', 'Ош', 'Osh', 'O\'sh', 40.5283, 72.7985),
    ('TJ', 'Душанбе', 'Dushanbe', 'Dushanbe', 38.5598, 68.7870),
    ('TJ', 'Худжанд', 'Khujand', 'Xo\'jand', 40.2826, 69.6222),
    ('TM', 'Ашхабад', 'Ashgabat', 'Ashxobod', 37.9601, 58.3261),
    ('TM', 'Туркменабад', 'Turkmenabat', 'Turkmanobod', 39.0733, 63.5786),
    ('BY', 'Минск', 'Minsk', 'Minsk', 53.9006, 27.5590),
    ('TR', 'Стамбул', 'Istanbul', 'Istanbul', 41.0082, 28.9784),
    ('AF', 'Мазари-Шариф', 'Mazar-i-Sharif', 'Mozori Sharif', 36.7090, 67.1109),
]


class Command(BaseCommand):
    help = 'Add all Uzbekistan cities and the main CIS freight cities to the catalog.'

    def handle(self, *args, **options):
        call_command('populate_uzbekistan', stdout=self.stdout)
        countries = {}
        for code, (ru, en, uz) in COUNTRIES.items():
            countries[code], _ = Country.objects.get_or_create(
                code=code, defaults={'name_ru': ru, 'name_en': en, 'name_uz': uz},
            )
        added = 0
        for code, ru, en, uz, lat, lng in CITIES:
            _, created = City.objects.get_or_create(
                country=countries[code], name_en=en,
                defaults={'name_ru': ru, 'name_uz': uz, 'latitude': lat, 'longitude': lng},
            )
            added += created
        self.stdout.write(self.style.SUCCESS(f'CIS cities added: {added}'))
