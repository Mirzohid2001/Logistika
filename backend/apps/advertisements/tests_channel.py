from decimal import Decimal
from unittest.mock import MagicMock, patch

import requests
from django.test import TestCase, override_settings

from apps.advertisements.models import Advertisement
from apps.locations.models import City, Country
from apps.users.models import User

CHANNEL_SETTINGS = {
    'TELEGRAM_BOT_TOKEN': '123:test-token',
    'TELEGRAM_CARGO_CHANNEL_ID': '@logivo_cargo_test',
    'TELEGRAM_BOT_USERNAME': 'logivo_bot',
    'TELEGRAM_WEBAPP_SHORT_NAME': 'app',
    # Keep the notification mirror out of these tests.
    'TELEGRAM_NOTIFICATIONS_ENABLED': False,
}
POST = 'apps.notifications.telegram_bot.requests.post'


def ok_response():
    response = MagicMock()
    response.status_code = 200
    response.json.return_value = {'ok': True, 'result': {'message_id': 10}}
    return response


@override_settings(**CHANNEL_SETTINGS)
class CargoChannelPostTest(TestCase):
    def setUp(self):
        country, _ = Country.objects.get_or_create(
            code='UZ', defaults={'name_ru': 'UZ', 'name_en': 'UZ', 'name_uz': 'UZ'},
        )
        self.city_a = City.objects.create(country=country, name_ru='Ташкент-CT', name_en='Tashkent-CT', name_uz='Toshkent')
        self.city_b = City.objects.create(country=country, name_ru='Самарканд-CT', name_en='Samarkand-CT', name_uz='Samarqand')
        self.client_user = User.objects.create_user(phone='+998901118001', password='x', is_client=True)

    def create_ad(self, **extra):
        defaults = dict(
            client=self.client_user, title_ru='T', title_en='T', title_uz='T',
            weight=Decimal('1500'), departure_city=self.city_a, departure_address='Chilonzor 5, uy 12',
            destination_city=self.city_b, destination_address='Registon 1', proposed_cost=Decimal('2500000'),
            cargo_category='furniture', contact_name='Jamshid', contact_phone='+998901234567',
            receiver_name='Olim', receiver_phone='+998907654321',
        )
        defaults.update(extra)
        with self.captureOnCommitCallbacks(execute=True):
            return Advertisement.objects.create(**defaults)

    def channel_calls(self, post):
        return [c for c in post.call_args_list if c.kwargs.get('json', {}).get('chat_id') == '@logivo_cargo_test']

    @patch(POST, return_value=ok_response())
    def test_posts_public_summary(self, post):
        ad = self.create_ad()
        calls = self.channel_calls(post)
        self.assertEqual(len(calls), 1)
        payload = calls[0].kwargs['json']
        text = payload['text']
        self.assertIn('🇺🇿 <b>TOSHKENT</b>  ➜  🇺🇿 <b>SAMARQAND</b>', text)
        self.assertIn('<b>1,5 t</b>', text)
        self.assertIn("<b>2 500 000 so'm</b>", text)
        self.assertIn('Mebel', text)
        self.assertIn('#Toshkent #Samarqand', text)
        self.assertEqual(payload['parse_mode'], 'HTML')
        for private in ('+998901234567', '+998907654321', 'Jamshid', 'Olim', 'Chilonzor', 'Registon'):
            self.assertNotIn(private, text)
        keyboard = payload['reply_markup']['inline_keyboard']
        self.assertEqual(keyboard[0][0]['text'], '✍️ Taklif berish')
        self.assertEqual(keyboard[0][0]['url'], f'https://t.me/logivo_bot/app?startapp=ad_{ad.id}')
        self.assertTrue(keyboard[1][1]['url'].startswith('https://t.me/share/url?url=https%3A%2F%2Ft.me%2Flogivo_bot'))

    @patch(POST, return_value=ok_response())
    def test_imported_load_and_html_escaping(self, post):
        self.city_b.name_uz = 'A<b>'
        self.city_b.save()
        self.create_ad(source='telegram', proposed_cost=Decimal('4500'), currency='USD', required_body_type='reefer',
                       weight=Decimal('0'))
        payload = self.channel_calls(post)[0].kwargs['json']
        text = payload['text']
        self.assertIn('A&lt;B&gt;', text)
        self.assertIn('<b>4 500 $</b>', text)
        self.assertIn('Refrijerator', text)
        self.assertNotIn('Vazni', text)
        self.assertEqual(payload['reply_markup']['inline_keyboard'][0][0]['text'], "📞 Raqamni ko'rish")

    @override_settings(TELEGRAM_WEBAPP_SHORT_NAME='')
    @patch(POST, return_value=ok_response())
    def test_bot_only_link_without_short_name(self, post):
        ad = self.create_ad(proposed_cost=None)
        payload = self.channel_calls(post)[0].kwargs['json']
        self.assertIn('Kelishiladi', payload['text'])
        self.assertEqual(
            payload['reply_markup']['inline_keyboard'][0][0]['url'],
            f'https://t.me/logivo_bot?startapp=ad_{ad.id}',
        )

    @patch(POST, return_value=ok_response())
    def test_closed_ad_not_posted(self, post):
        self.create_ad(is_closed=True)
        self.assertEqual(self.channel_calls(post), [])

    @patch(POST, return_value=ok_response())
    def test_updates_not_posted(self, post):
        ad = self.create_ad()
        post.reset_mock()
        with self.captureOnCommitCallbacks(execute=True):
            ad.proposed_cost = Decimal('3000000')
            ad.save()
        self.assertEqual(self.channel_calls(post), [])

    @override_settings(TELEGRAM_CARGO_CHANNEL_ID='')
    @patch(POST, return_value=ok_response())
    def test_disabled_without_channel(self, post):
        self.create_ad()
        self.assertEqual(self.channel_calls(post), [])

    @patch(POST, side_effect=requests.ConnectionError('down'))
    def test_telegram_failure_does_not_break_ad_creation(self, post):
        ad = self.create_ad()
        self.assertTrue(Advertisement.objects.filter(pk=ad.pk).exists())

    @patch(POST)
    def test_channel_rejection_is_swallowed(self, post):
        response = MagicMock()
        response.status_code = 400
        response.json.return_value = {'ok': False, 'description': 'Bad Request: chat not found'}
        post.return_value = response
        ad = self.create_ad()
        self.assertTrue(Advertisement.objects.filter(pk=ad.pk).exists())
        self.assertEqual(len(self.channel_calls(post)), 1)
