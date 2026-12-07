"""Driver tracking from a Telegram live location shared with the bot."""
import time

from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.advertisements.models import Advertisement
from apps.locations.models import City, Country
from apps.orders.models import Order, OrderLocationTrack, OrderStatus
from apps.users.models import User

SECRET = 'hook-secret'
URL = '/api/telegram/webhook/'
TG_ID = 777001


def location_update(lat, lng, *, edited=False, live_period=28800, telegram_id=TG_ID, heading=None):
    location = {'latitude': lat, 'longitude': lng}
    if live_period:
        location['live_period'] = live_period
    if heading:
        location['heading'] = heading
    message = {
        'message_id': 5,
        'date': int(time.time()),
        'chat': {'id': telegram_id, 'type': 'private'},
        'from': {'id': telegram_id, 'first_name': 'Mirzo', 'language_code': 'ru'},
        'location': location,
    }
    if edited:
        message['edit_date'] = int(time.time())
    return {'update_id': 1, 'edited_message' if edited else 'message': message}


@override_settings(TELEGRAM_WEBHOOK_SECRET=SECRET, TELEGRAM_WEBAPP_URL='https://app.logivo.uz/')
class TelegramLiveLocationTests(TestCase):
    def setUp(self):
        cache.clear()
        self.driver = User.objects.create_user(
            phone='998901400001', password='pass12345', is_driver=True, telegram_id=TG_ID,
        )
        client = User.objects.create_user(phone='998901400002', password='pass12345')
        country, _ = Country.objects.get_or_create(
            code='UZ', defaults={'name_ru': 'Узбекистан', 'name_en': 'Uzbekistan', 'name_uz': "O'zbekiston"},
        )
        city, _ = City.objects.get_or_create(
            country=country, name_en='Tashkent', defaults={'name_ru': 'Ташкент', 'name_uz': 'Toshkent'},
        )
        ad = Advertisement.objects.create(
            client=client, title_ru='Груз', title_en='Load', title_uz='Yuk', weight=100,
            departure_address='A', departure_city=city, destination_address='B', destination_city=city,
            proposed_cost=500000,
        )
        self.order = Order.objects.create(
            advertisement=ad, driver=self.driver, client=client,
            status=OrderStatus.objects.get(code='in_progress'),
        )

    def post(self, body):
        return APIClient().post(URL, body, format='json', HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=SECRET)

    def test_live_location_tracks_the_active_order(self):
        data = self.post(location_update(41.3111, 69.2797)).json()
        self.assertEqual(data['method'], 'sendMessage')
        self.assertIn(f'№{self.order.id}', data['text'])
        self.order.refresh_from_db()
        self.assertAlmostEqual(float(self.order.current_location_lat), 41.3111, places=4)
        self.assertEqual(self.order.driver_app_state, 'background')
        self.assertTrue(OrderLocationTrack.objects.filter(order=self.order).exists())

    def test_live_edits_keep_updating_silently(self):
        self.post(location_update(41.3111, 69.2797))
        data = self.post(location_update(41.40, 69.30, edited=True, heading=90)).json()
        self.assertEqual(data, {})
        self.order.refresh_from_db()
        self.assertAlmostEqual(float(self.order.current_location_lat), 41.40, places=4)

    def test_order_api_reports_live_sharing(self):
        self.post(location_update(41.3111, 69.2797))
        api = APIClient()
        api.force_authenticate(user=self.driver)
        live = api.get(f'/api/orders/{self.order.id}/').json()['telegram_live_location']
        self.assertTrue(live['active'])
        self.assertIsNotNone(live['until'])

        # Telegram drops live_period from the last edit when sharing stops.
        self.post(location_update(41.3111, 69.2797, edited=True, live_period=None))
        live = api.get(f'/api/orders/{self.order.id}/').json()['telegram_live_location']
        self.assertFalse(live['active'])

    def test_single_point_saved_with_hint_to_share_live(self):
        data = self.post(location_update(41.3111, 69.2797, live_period=None)).json()
        self.assertIn('Транслировать', data['text'])

    def test_no_active_order(self):
        self.order.status = OrderStatus.objects.get(code='completed')
        self.order.save()
        data = self.post(location_update(41.3111, 69.2797)).json()
        self.assertIn('Нет активного заказа', data['text'])

    def test_unknown_telegram_user_is_ignored(self):
        data = self.post(location_update(41.3111, 69.2797, telegram_id=999)).json()
        self.assertEqual(data, {})

    def test_location_never_gets_the_welcome_text(self):
        data = self.post(location_update(41.3111, 69.2797, telegram_id=999)).json()
        self.assertNotIn('text', data)


QUEUE = 'apps.notifications.telegram_bot.queue_user_notification'


@override_settings(TELEGRAM_WEBHOOK_SECRET=SECRET, TELEGRAM_WEBAPP_URL='https://app.logivo.uz/')
class TelegramLiveRemindersTests(TelegramLiveLocationTests):
    """Bot reminders to share live location (Telegram never lets a bot start it)."""

    def setUp(self):
        super().setUp()
        cache.clear()
        from unittest.mock import patch

        patcher = patch(QUEUE, return_value=True)
        self.queue = patcher.start()
        self.addCleanup(patcher.stop)

    def texts(self):
        return [call.args[2] for call in self.queue.call_args_list]

    def set_status(self, code):
        self.order.status = OrderStatus.objects.get(code=code)
        self.order.save()

    def test_assigned_order_reminds_once(self):
        self.set_status('approved_by_client')
        self.order.save()
        texts = self.texts()
        self.assertEqual(len(texts), 1)
        self.assertIn(f'Заказ №{self.order.id} ваш', texts[0])
        self.assertIn('Транслировать геопозицию', texts[0])

    def test_trip_start_reminds_unless_already_sharing(self):
        self.set_status('in_transit')
        self.assertEqual(len(self.texts()), 1)
        self.assertIn('трансляция геопозиции не включена', self.texts()[0])

        cache.clear()
        self.queue.reset_mock()
        self.post(location_update(41.3, 69.2))
        self.queue.reset_mock()
        self.set_status('in_progress')
        self.assertEqual(self.texts(), [])

    def test_stopping_the_share_mid_trip_reminds(self):
        self.post(location_update(41.3, 69.2))
        cache.delete(f'tg_live_nag:{self.order.id}')
        self.queue.reset_mock()
        self.post(location_update(41.3, 69.2, edited=True, live_period=None))
        self.assertEqual(len(self.texts()), 1)
        self.assertIn('остановилась', self.texts()[0])

    def test_periodic_reminder_skips_visible_drivers_and_throttles(self):
        from datetime import timedelta

        from django.utils import timezone

        from apps.orders.telegram_live import remind_trips_without_location

        Order.objects.filter(pk=self.order.pk).update(driver_last_seen_at=timezone.now())
        self.assertEqual(remind_trips_without_location(), 0)

        Order.objects.filter(pk=self.order.pk).update(driver_last_seen_at=timezone.now() - timedelta(hours=1))
        self.assertEqual(remind_trips_without_location(), 1)
        self.assertEqual(remind_trips_without_location(), 0)  # once an hour at most
