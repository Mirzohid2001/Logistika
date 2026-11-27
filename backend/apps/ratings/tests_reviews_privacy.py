"""P0-04: Reviews list must not expose foreign order PII / contacts / coordinates."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.advertisements.models import Advertisement
from apps.locations.models import City, Country
from apps.orders.models import Order, OrderStatus
from apps.ratings.models import Rating

User = get_user_model()

FORBIDDEN_USER_FIELDS = {
    'phone',
    'email',
    'telegram_id',
    'telegram_username',
    'telegram_photo_url',
    'company_inn',
    'account',
    'subscription',
}
FORBIDDEN_ORDER_FIELDS = {
    'current_location_lat',
    'current_location_lng',
    'planned_route_points',
    'optimized_route_polyline',
    'proof_of_delivery',
    'documents',
    'custody_events',
    'advertisement',
    'driver',
    'client',
    'route_stops',
    'tracking_share',
}


class ReviewsPrivacyTests(TestCase):
    def setUp(self):
        self.api = APIClient()
        self.client_user = User.objects.create_user(
            phone='998901240001',
            password='testpass123',
            first_name='Client',
            last_name='Alpha',
            email='client@example.com',
            telegram_id=111001,
            telegram_username='client_alpha',
            is_client=True,
        )
        self.driver_user = User.objects.create_user(
            phone='998901240002',
            password='testpass123',
            first_name='Driver',
            last_name='Beta',
            email='driver@example.com',
            telegram_id=222002,
            telegram_username='driver_beta',
            is_driver=True,
        )
        self.outsider = User.objects.create_user(
            phone='998901240003',
            password='testpass123',
            first_name='Outsider',
            last_name='Gamma',
            is_client=True,
        )
        self.staff = User.objects.create_user(
            phone='998901240004',
            password='testpass123',
            first_name='Staff',
            last_name='Delta',
            is_dispatcher=True,
        )

        country, _ = Country.objects.get_or_create(
            code='UZ',
            defaults={
                'name_ru': 'Узбекистан',
                'name_en': 'Uzbekistan',
                'name_uz': "O'zbekiston",
            },
        )
        city, _ = City.objects.get_or_create(
            country=country,
            name_en='Tashkent',
            defaults={'name_ru': 'Ташкент', 'name_uz': 'Toshkent'},
        )
        self.advertisement = Advertisement.objects.create(
            client=self.client_user,
            title_ru='Privacy cargo',
            title_en='Privacy cargo',
            title_uz='Privacy cargo',
            description_ru='',
            description_en='',
            description_uz='',
            weight=100,
            departure_address='Secret warehouse 12',
            departure_city=city,
            destination_address='Secret drop 34',
            destination_city=city,
            proposed_cost=2_000_000,
            contact_name='Hidden Contact',
            contact_phone='+998901111111',
            receiver_name='Hidden Receiver',
            receiver_phone='+998902222222',
        )
        completed = OrderStatus.objects.get(code='completed')
        self.order = Order.objects.create(
            advertisement=self.advertisement,
            driver=self.driver_user,
            client=self.client_user,
            status=completed,
            current_location_lat=41.311151,
            current_location_lng=69.279737,
        )
        self.rating = Rating.objects.create(
            order=self.order,
            from_user=self.client_user,
            to_user=self.driver_user,
            rating=5,
            comment='Great trip',
        )

    def _assert_public_rating_payload(self, item):
        self.assertEqual(set(item.keys()), {
            'id', 'order', 'from_user', 'to_user', 'rating', 'comment', 'created_at', 'updated_at',
        })
        for role_key in ('from_user', 'to_user'):
            user_payload = item[role_key]
            for field in FORBIDDEN_USER_FIELDS:
                self.assertNotIn(field, user_payload, msg=f'{role_key}.{field} leaked')
            self.assertIn('id', user_payload)
            self.assertIn('first_name', user_payload)
            self.assertNotEqual(user_payload.get('phone', None), self.client_user.phone)

        order_payload = item['order']
        self.assertIsInstance(order_payload, dict)
        self.assertEqual(order_payload['id'], self.order.id)
        for field in FORBIDDEN_ORDER_FIELDS:
            self.assertNotIn(field, order_payload, msg=f'order.{field} leaked')
        self.assertNotIn('current_location_lat', order_payload)
        self.assertNotIn('current_location_lng', order_payload)

    def test_outsider_cannot_list_by_foreign_order_id(self):
        self.api.force_authenticate(user=self.outsider)
        response = self.api.get('/api/ratings/', {'order_id': self.order.id})
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_participant_can_list_by_order_id_without_pii(self):
        self.api.force_authenticate(user=self.client_user)
        response = self.api.get('/api/ratings/', {'order_id': self.order.id})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)
        self._assert_public_rating_payload(response.data[0])
        self.assertEqual(response.data[0]['from_user']['id'], self.client_user.id)

    def test_staff_can_list_by_order_id(self):
        self.api.force_authenticate(user=self.staff)
        response = self.api.get('/api/ratings/', {'order_id': self.order.id})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)
        self._assert_public_rating_payload(response.data[0])

    def test_user_id_filter_returns_received_only_without_pii(self):
        Rating.objects.create(
            order=self.order,
            from_user=self.driver_user,
            to_user=self.client_user,
            rating=4,
            comment='Good client',
        )
        self.api.force_authenticate(user=self.outsider)
        response = self.api.get('/api/ratings/', {'user_id': self.driver_user.id})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]['to_user']['id'], self.driver_user.id)
        self._assert_public_rating_payload(response.data[0])
        body = str(response.data)
        self.assertNotIn(self.client_user.phone, body)
        self.assertNotIn(self.driver_user.phone, body)
        self.assertNotIn('41.311151', body)
        self.assertNotIn('+998901111111', body)
        self.assertNotIn('Secret warehouse', body)

    def test_outsider_cannot_read_foreign_history(self):
        self.api.force_authenticate(user=self.outsider)
        response = self.api.get('/api/ratings/history/', {'user_id': self.driver_user.id})
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_owner_history_has_no_pii(self):
        self.api.force_authenticate(user=self.driver_user)
        response = self.api.get('/api/ratings/history/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertGreaterEqual(len(response.data), 1)
        self._assert_public_rating_payload(response.data[0])

    def test_outsider_cannot_read_foreign_statistics(self):
        self.api.force_authenticate(user=self.outsider)
        response = self.api.get('/api/ratings/statistics/', {'user_id': self.driver_user.id})
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_detail_still_blocks_outsider_and_strips_pii_for_party(self):
        self.api.force_authenticate(user=self.outsider)
        denied = self.api.get(f'/api/ratings/{self.rating.id}/')
        self.assertEqual(denied.status_code, status.HTTP_403_FORBIDDEN)

        self.api.force_authenticate(user=self.driver_user)
        allowed = self.api.get(f'/api/ratings/{self.rating.id}/')
        self.assertEqual(allowed.status_code, status.HTTP_200_OK)
        self._assert_public_rating_payload(allowed.data)
