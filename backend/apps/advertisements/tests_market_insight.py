from decimal import Decimal

from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.advertisements.market_insight import get_lane_price_insight
from apps.advertisements.models import Advertisement
from apps.locations.models import City, Country
from apps.users.models import User


class MarketInsightTest(TestCase):
    def setUp(self):
        cache.clear()
        uz, _ = Country.objects.get_or_create(code='UZ', defaults={'name_ru': 'UZ', 'name_en': 'UZ', 'name_uz': 'UZ'})
        ru, _ = Country.objects.get_or_create(code='RU', defaults={'name_ru': 'RU', 'name_en': 'RU', 'name_uz': 'RU'})
        self.owner = User.objects.create_user(phone='+998901119101', password='x', is_client=True)
        self.tashkent = self.city(uz, 'T1', 41.31, 69.24)
        self.bukhara = self.city(uz, 'B1', 39.77, 64.42)
        self.navoi = self.city(uz, 'N1', 40.10, 65.37)
        self.moscow = self.city(ru, 'M1', 55.75, 37.62)
        self.phone = 0

    def city(self, country, name, lat, lon):
        return City.objects.create(
            country=country, name_ru=name, name_en=name, name_uz=name, latitude=lat, longitude=lon,
        )

    def ad(self, cost, departure=None, destination=None, weight=22000, currency='UZS', phone=None):
        self.phone += 1
        return Advertisement.objects.create(
            client=self.owner, title_ru='T', title_en='T', title_uz='T', weight=Decimal(weight),
            departure_city=departure or self.tashkent, departure_address='a',
            destination_city=destination or self.bukhara, destination_address='b',
            proposed_cost=Decimal(cost), currency=currency, contact_phone=phone or f'+99890{self.phone:07d}',
        )

    def insight(self, weight=22000, currency='', departure=None, destination=None):
        cache.clear()
        return get_lane_price_insight(
            (departure or self.tashkent).id, (destination or self.bukhara).id, Decimal(weight), currency,
        )

    def test_route_prices(self):
        for cost in (7_000_000, 8_000_000, 9_000_000):
            self.ad(cost)
        data = self.insight()
        self.assertEqual((data['basis'], data['currency'], data['sample_count']), ('route', 'UZS', 3))
        self.assertEqual(data['suggested_amount'], 8_000_000)
        self.assertEqual((data['min_amount'], data['max_amount']), (7_500_000, 8_500_000))

    def test_repeated_post_counts_once_and_outlier_is_dropped(self):
        for _ in range(5):
            self.ad(6_000_000, phone='+998901112233')
        for cost in (8_000_000, 9_000_000, 50_000_000):
            self.ad(cost)
        data = self.insight()
        self.assertEqual(data['sample_count'], 3)
        self.assertEqual(data['suggested_amount'], 8_000_000)

    def test_unknown_weight_is_a_whole_truck_and_small_loads_are_apart(self):
        for cost in (7_000_000, 8_000_000, 9_000_000):
            self.ad(cost, weight=0)
        self.assertTrue(self.insight(weight=20000)['available'])
        self.assertFalse(self.insight(weight=500)['available'])

    def test_new_route_is_estimated_by_distance(self):
        for cost in (7_000_000, 7_500_000, 8_000_000, 8_500_000, 9_000_000):
            self.ad(cost)
        data = self.insight(destination=self.navoi)
        self.assertEqual((data['basis'], data['confidence']), ('distance', 'low'))
        self.assertTrue(5_500_000 < data['suggested_amount'] < 8_000_000)

    def test_currency_is_chosen_by_route(self):
        for cost in (3000, 3500, 4000):
            self.ad(cost, destination=self.moscow, currency='USD')
        data = self.insight(destination=self.moscow)
        self.assertEqual((data['currency'], data['suggested_amount']), ('USD', 3500))
        self.assertFalse(self.insight(destination=self.moscow, currency='UZS')['available'])

    def test_endpoint_without_currency(self):
        for cost in (3000, 3500, 4000):
            self.ad(cost, destination=self.moscow, currency='USD')
        api = APIClient()
        api.credentials(HTTP_AUTHORIZATION=f'Bearer {RefreshToken.for_user(self.owner).access_token}')
        response = api.get('/api/advertisements/price-insight/', {
            'from_city': self.tashkent.id, 'to_city': self.moscow.id, 'weight': '22000',
        })
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['currency'], 'USD')
