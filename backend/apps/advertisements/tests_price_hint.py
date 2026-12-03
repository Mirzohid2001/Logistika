from decimal import Decimal

from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.advertisements.models import Advertisement
from apps.locations.models import City, Country
from apps.orders.models import Order, OrderStatus
from apps.users.models import User

URL = '/api/advertisements/price-hint/'
EXPECTED_KEYS = {'count', 'currency', 'median', 'p25', 'p75', 'basis', 'weight_from', 'weight_to'}


@override_settings(SUBSCRIPTIONS_ENFORCED=False)
class PriceHintTest(TestCase):
    def setUp(self):
        cache.clear()
        country, _ = Country.objects.get_or_create(
            code='UZ', defaults={'name_ru': 'UZ', 'name_en': 'UZ', 'name_uz': 'UZ'},
        )
        self.city_a = City.objects.create(country=country, name_ru='PA', name_en='PA', name_uz='PA')
        self.city_b = City.objects.create(country=country, name_ru='PB', name_en='PB', name_uz='PB')
        self.client_user = User.objects.create_user(phone='+998901119001', password='x', is_client=True)
        self.driver = User.objects.create_user(
            phone='+998901119002', password='x', is_driver=True, is_client=False,
        )
        self.api = APIClient()
        token = RefreshToken.for_user(self.driver).access_token
        self.api.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')
        self.completed = OrderStatus.objects.get(code='completed')

    def ad(self, cost, weight=1000, currency='UZS', **extra):
        return Advertisement.objects.create(
            client=self.client_user, title_ru='T', title_en='T', title_uz='T',
            weight=Decimal(str(weight)), departure_city=extra.pop('departure', self.city_a),
            departure_address='a', destination_city=extra.pop('destination', self.city_b),
            destination_address='b', proposed_cost=Decimal(str(cost)) if cost is not None else None,
            currency=currency, **extra,
        )

    def completed_order(self, amount, weight=1000, currency='UZS', ad_cost=1):
        ad = self.ad(ad_cost, weight=weight, currency=currency, is_closed=True)
        return Order.objects.create(
            advertisement=ad, driver=self.driver, client=self.client_user,
            status=self.completed, agreed_amount=Decimal(str(amount)),
        )

    def get(self, **params):
        query = {'departure_city': self.city_a.id, 'destination_city': self.city_b.id, **params}
        return self.api.get(URL, query)

    def test_requires_auth(self):
        response = APIClient().get(URL, {'departure_city': self.city_a.id, 'destination_city': self.city_b.id})
        self.assertEqual(response.status_code, 401)

    def test_no_data(self):
        response = self.get()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, {
            'count': 0, 'currency': 'UZS', 'median': None, 'p25': None, 'p75': None,
            'basis': 'none', 'weight_from': None, 'weight_to': None,
        })

    def test_prefers_completed_orders(self):
        for amount in (1_000_000, 2_000_000, 3_000_000, 4_000_000):
            self.completed_order(amount)
        self.ad(9_000_000)
        response = self.get()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(set(response.data), EXPECTED_KEYS)
        self.assertEqual(response.data['basis'], 'orders')
        self.assertEqual(response.data['count'], 4)
        self.assertEqual(response.data['median'], 2_500_000)
        self.assertEqual(response.data['p25'], 1_750_000)
        self.assertEqual(response.data['p75'], 3_250_000)
        self.assertIsInstance(response.data['median'], int)

    def test_falls_back_to_ads_when_few_orders(self):
        self.completed_order(1_000_000, ad_cost=700_000)  # its ad counts as an ads sample too
        for cost in (500_000, 700_000, 900_000):
            self.ad(cost)
        response = self.get()
        self.assertEqual(response.data['basis'], 'ads')
        self.assertEqual(response.data['median'], 700_000)

    def test_weight_band_applied_when_enough_samples(self):
        for cost in (100, 200, 300):
            self.ad(cost, weight=1000)
        for cost in (900, 1000, 1100):
            self.ad(cost, weight=20000)
        response = self.get(weight='1500')
        self.assertEqual(response.data['count'], 3)
        self.assertEqual(response.data['median'], 200)
        self.assertEqual(response.data['weight_from'], 750.0)
        self.assertEqual(response.data['weight_to'], 3000.0)

    def test_weight_band_skipped_when_too_narrow(self):
        for cost in (100, 200):
            self.ad(cost, weight=1000)
        self.ad(1000, weight=20000)
        response = self.get(weight='1000')
        self.assertEqual(response.data['count'], 3)
        self.assertIsNone(response.data['weight_from'])
        self.assertIsNone(response.data['weight_to'])

    def test_usd_rounding_and_currency_filter(self):
        for cost in ('100.10', '200.25', '200.30', '300.30'):
            self.ad(cost, currency='USD')
        self.ad(5_000_000)  # UZS, ignored
        response = self.get(currency='usd')
        self.assertEqual(response.data['currency'], 'USD')
        self.assertEqual(response.data['count'], 4)
        self.assertEqual(response.data['median'], 200.28)

    def test_other_lane_ignored(self):
        self.ad(100, departure=self.city_b, destination=self.city_a)
        response = self.get()
        self.assertEqual(response.data['count'], 0)

    def test_validation(self):
        self.assertEqual(self.api.get(URL).status_code, 400)
        self.assertEqual(self.get(weight='abc').status_code, 400)
        self.assertEqual(self.get(weight='-5').status_code, 400)
        self.assertEqual(self.get(currency='EUR').status_code, 400)

    def test_detail_routes_still_work(self):
        ad = self.ad(100)
        response = self.api.get(f'/api/advertisements/{ad.id}/')
        self.assertEqual(response.status_code, 200)
