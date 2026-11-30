"""GET /api/orders/?date_from=&date_to= — the period filter used by the mobile and web order lists."""
from datetime import timedelta

from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.advertisements.models import Advertisement
from apps.locations.models import City, Country
from apps.orders.models import Order, OrderStatus
from apps.users.models import User


class OrderListPeriodTests(TestCase):
    def setUp(self):
        cache.clear()
        self.api = APIClient()
        self.client_user = User.objects.create_user(
            phone='998901260001', password='testpass123', first_name='C', last_name='U', is_driver=False,
        )
        driver = User.objects.create_user(
            phone='998901260002', password='testpass123', first_name='D', last_name='U', is_driver=True,
        )
        country, _ = Country.objects.get_or_create(
            code='UZ', defaults={'name_ru': 'Узбекистан', 'name_en': 'Uzbekistan', 'name_uz': "O'zbekiston"},
        )
        city, _ = City.objects.get_or_create(
            country=country, name_en='Tashkent', defaults={'name_ru': 'Ташкент', 'name_uz': 'Toshkent'},
        )
        status = OrderStatus.objects.get(code='new')
        now = timezone.now()
        self.orders = {}
        for label, days_ago in (('today', 0), ('week', 6), ('old', 40)):
            ad = Advertisement.objects.create(
                client=self.client_user, title_ru=label, title_en=label, title_uz=label,
                description_ru='', description_en='', description_uz='', weight=100,
                departure_address='A', departure_city=city, destination_address='B', destination_city=city,
                proposed_cost=500000,
            )
            order = Order.objects.create(advertisement=ad, driver=driver, client=self.client_user, status=status)
            Order.objects.filter(pk=order.pk).update(created_at=now - timedelta(days=days_ago))
            self.orders[label] = order.pk
        self.today = timezone.localdate()
        self.api.force_authenticate(self.client_user)

    def ids(self, **params):
        response = self.api.get('/api/orders/', params)
        self.assertEqual(response.status_code, 200, response.data)
        return {row['id'] for row in response.data['results']}

    def test_without_dates_returns_everything(self):
        self.assertEqual(self.ids(), set(self.orders.values()))

    def test_date_from_limits_to_recent_orders(self):
        since = (self.today - timedelta(days=7)).isoformat()
        self.assertEqual(self.ids(date_from=since), {self.orders['today'], self.orders['week']})

    def test_date_to_is_inclusive(self):
        day = (timezone.localtime(Order.objects.get(pk=self.orders['week']).created_at)).date().isoformat()
        self.assertEqual(self.ids(date_from=day, date_to=day), {self.orders['week']})

    def test_cached_pages_respect_the_period(self):
        self.assertEqual(len(self.ids()), 3)
        since = (self.today - timedelta(days=1)).isoformat()
        self.assertEqual(self.ids(date_from=since), {self.orders['today']})

    def test_invalid_date_is_rejected(self):
        response = self.api.get('/api/orders/', {'date_from': '30.11.2026'})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['code'], 'invalid_date')
