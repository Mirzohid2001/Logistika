from datetime import timedelta
from decimal import Decimal

from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.advertisements.models import Advertisement
from apps.locations.models import City, Country
from apps.users.models import User

from .importer import RawPost, close_expired_imports, import_posts
from .models import CargoImportSource, ImportedCargoPost
from .parser import CityIndex, find_phone, find_price, find_weight_kg, normalize, parse_post

T, M, S, A, B = 1, 2, 3, 4, 5
INDEX = CityIndex([
    (T, ['Ташкент', 'Tashkent', 'Toshkent', 'тошкент']),
    (M, ['Москва', 'Moscow', 'Moskva']),
    (S, ['Самарканд', 'Samarkand', 'Samarqand']),
    (A, ['Андижан', 'Andijan', 'Andijon']),
    (B, ["Farg'ona", 'Fargona', 'Фергана']),
])


class ParserTests(SimpleTestCase):
    def test_uzbek_latin_post(self):
        load, reason = parse_post(
            "Toshkentdan Moskvaga yuk bor\n20 tonna, tent kerak\nNarxi 2500$\nTel: +998 90 123 45 67", INDEX,
        )
        self.assertEqual(reason, '')
        self.assertEqual((load.departure_city_id, load.destination_city_id), (T, M))
        self.assertEqual(load.weight_kg, Decimal('20000'))
        self.assertEqual((load.price, load.currency), (Decimal('2500'), 'USD'))
        self.assertEqual(load.body_type, 'tent')
        self.assertEqual(load.contact_phone, '+998901234567')

    def test_russian_post_with_case_endings(self):
        load, _ = parse_post('Груз из Самарканда в Москву, 15т, реф. Цена 18 млн сум. 93-555-11-22', INDEX)
        self.assertEqual((load.departure_city_id, load.destination_city_id), (S, M))
        self.assertEqual(load.weight_kg, Decimal('15000'))
        self.assertEqual((load.price, load.currency), (Decimal('18000000'), 'UZS'))
        self.assertEqual(load.body_type, 'reefer')
        self.assertEqual(load.contact_phone, '+998935551122')

    def test_uzbek_cyrillic_and_apostrophes(self):
        load, _ = parse_post('Тошкент - Фарғона\nFargona 5 t meva\n@yuk_egasi', INDEX)
        self.assertEqual(load.departure_city_id, T)
        self.assertEqual(load.contact_username, 'yuk_egasi')
        self.assertEqual(load.category, 'food')

    def test_route_comes_from_one_line_not_from_other_loads(self):
        text = 'Киров 🇺🇿 Тошкент\nГруз тахта\nТашкент - Москва 20т\n+998901234567'
        self.assertEqual(parse_post(text, INDEX)[1], 'no_route')
        load, _ = parse_post('Toshkent (Samarqand yoli) 👉\nMoskva\n20 ton\n+998901234567', INDEX)
        self.assertEqual((load.departure_city_id, load.destination_city_id), (T, M))
        self.assertEqual(load.weight_kg, Decimal('20000'))

    def test_turkish_spelling_and_channel_tag(self):
        load, reason = parse_post('Taşkent - Moskva 0-22 ton @YukBorDoim', INDEX, ignore_usernames=('YukBorDoim',))
        self.assertEqual(reason, 'no_contact')
        load, _ = parse_post('Taşkent - Moskva @YukBorDoim @shipper_uz', INDEX, ignore_usernames=('yukbordoim',))
        self.assertEqual((load.departure_city_id, load.contact_username), (T, 'shipper_uz'))

    def test_rejections(self):
        self.assertEqual(parse_post('Toshkentda yuk bor, tel 901234567', INDEX)[1], 'no_route')
        self.assertEqual(parse_post('Toshkent - Moskva 20 tonna, yozing', INDEX)[1], 'no_contact')
        self.assertEqual(parse_post('ok', INDEX)[1], 'too_short')

    def test_field_helpers(self):
        self.assertEqual(find_phone('+7 (916) 123-45-67'), '+79161234567')
        self.assertEqual(find_phone('id 12345678901234'), '')
        self.assertEqual(find_weight_kg(normalize('20-22 тонн')), Decimal('22000'))
        self.assertEqual(find_weight_kg(normalize('500 kg')), Decimal('500'))
        self.assertEqual(find_weight_kg(normalize('3 ta mashina')), Decimal('0'))
        self.assertEqual(find_price(normalize('$1 200')), (Decimal('1200'), 'USD'))
        self.assertEqual(find_price(normalize('kelishamiz')), (None, 'UZS'))
        self.assertEqual(find_price(normalize('Avans 4.500$')), (Decimal('4500'), 'USD'))
        self.assertEqual(find_price(normalize('4100 дол пломба')), (Decimal('4100'), 'USD'))
        self.assertEqual(find_price(normalize("narxi 13 800 000 som")), (Decimal('13800000'), 'UZS'))
        self.assertEqual(find_price(normalize('2500.50 usd')), (Decimal('2500.50'), 'USD'))


class ImportTests(TestCase):
    def setUp(self):
        uz, _ = Country.objects.get_or_create(code='UZ', defaults={'name_ru': 'Узбекистан', 'name_en': 'Uzbekistan', 'name_uz': "O'zbekiston"})
        ru, _ = Country.objects.get_or_create(code='RU', defaults={'name_ru': 'Россия', 'name_en': 'Russia', 'name_uz': 'Rossiya'})
        City.objects.all().delete()
        self.tashkent = City.objects.create(country=uz, name_ru='Ташкент', name_en='Tashkent', name_uz='Toshkent')
        self.moscow = City.objects.create(country=ru, name_ru='Москва', name_en='Moscow', name_uz='Moskva')
        self.source = CargoImportSource.objects.create(username='@yuk_kanal')
        self.now = timezone.now()

    def post(self, message_id, text, age=timedelta(minutes=5), source=None):
        return RawPost((source or self.source).id, message_id, self.now - age, text)

    TEXT = 'Toshkent - Moskva, 20 t, tent. 2000$. +998901112233'

    def test_creates_advertisement_owned_by_system_client(self):
        stats = import_posts([self.post(10, self.TEXT), self.post(11, 'reklama'), self.post(12, '')], now=self.now)
        self.assertEqual(stats, {'imported': 1, 'skipped': 1, 'duplicate': 0})
        ad = Advertisement.objects.get()
        self.assertEqual(ad.source, 'telegram')
        self.assertEqual(ad.source_url, 'https://t.me/yuk_kanal/10')
        self.assertEqual((ad.departure_city, ad.destination_city), (self.tashkent, self.moscow))
        self.assertEqual(ad.title_ru, 'Ташкент → Москва')
        self.assertEqual(ad.contact_phone, '+998901112233')
        self.assertEqual(ad.client.phone, '+998000000001')
        self.assertFalse(ad.client.has_usable_password())
        self.source.refresh_from_db()
        self.assertEqual(self.source.last_message_id, 12)
        self.assertEqual(self.source.username, 'yuk_kanal')

    def test_same_message_and_cross_posts_are_not_imported_twice(self):
        other = CargoImportSource.objects.create(username='boshqa_kanal')
        import_posts([self.post(10, self.TEXT)], now=self.now)
        stats = import_posts([self.post(10, self.TEXT), self.post(77, self.TEXT + '!', source=other)], now=self.now)
        self.assertEqual(stats['imported'], 0)
        self.assertEqual(stats['duplicate'], 1)
        self.assertEqual(Advertisement.objects.count(), 1)

    def test_old_posts_are_skipped(self):
        import_posts([self.post(10, self.TEXT, age=timedelta(days=3))], now=self.now)
        self.assertEqual(ImportedCargoPost.objects.get().reason, 'too_old')
        self.assertFalse(Advertisement.objects.exists())

    @override_settings(CARGO_IMPORT_TTL_HOURS=48)
    def test_imported_ads_close_after_ttl(self):
        import_posts([self.post(10, self.TEXT)], now=self.now)
        self.assertEqual(close_expired_imports(now=self.now + timedelta(hours=47)), 0)
        self.assertEqual(close_expired_imports(now=self.now + timedelta(hours=49)), 1)

    @override_settings(TELEGRAM_CARGO_CHANNEL_ID='-100123', TELEGRAM_BOT_TOKEN='x')
    def test_only_priced_imports_go_to_the_channel(self):
        from unittest import mock

        with mock.patch('apps.advertisements.channel.schedule_channel_post') as post,                 self.captureOnCommitCallbacks(execute=True):
            import_posts([
                self.post(10, self.TEXT),
                self.post(11, 'Toshkent - Moskva, tent, narx kelishiladi. +998901114455'),
            ], now=self.now)
        priced = Advertisement.objects.get(proposed_cost__isnull=False)
        post.assert_called_once_with(priced.id)

    def test_drivers_see_contact_but_cannot_bid(self):
        import_posts([self.post(10, self.TEXT)], now=self.now)
        ad = Advertisement.objects.get()
        driver = User.objects.create(phone='+998901000777', first_name='D', is_driver=True, is_client=False)
        api = APIClient()
        api.force_authenticate(driver)
        detail = api.get(f'/api/advertisements/{ad.id}/').json()
        self.assertEqual(detail['contact_phone'], '+998901112233')
        self.assertEqual(detail['source_url'], 'https://t.me/yuk_kanal/10')
        bid = api.post('/api/bids/', {'advertisement': ad.id, 'proposed_amount': '100'}, format='json')
        self.assertEqual(bid.status_code, 400)
        self.assertEqual(bid.json()['code'], 'imported_advertisement')
        self.assertFalse(APIClient().get(f'/api/advertisements/{ad.id}/').json().get('contact_phone'))
