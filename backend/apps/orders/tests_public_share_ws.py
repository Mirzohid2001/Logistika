from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from apps.advertisements.models import Advertisement
from apps.locations.models import City, Country
from apps.orders.models import Order, OrderStatus, OrderTrackingShareLink
from apps.orders.share_tracking import lookup_public_share, resolve_public_share_order_id

User = get_user_model()


class PublicShareResolveTests(TestCase):
    def setUp(self):
        country, _ = Country.objects.get_or_create(
            code='UZ',
            defaults={'name_ru': 'Узбекистан', 'name_en': 'Uzbekistan', 'name_uz': "O'zbekiston"},
        )
        city, _ = City.objects.get_or_create(
            country=country,
            name_en='Tashkent',
            defaults={'name_ru': 'Ташкент', 'name_uz': 'Toshkent'},
        )
        client = User.objects.create_user(phone='998900000011', password='x', is_driver=False)
        driver = User.objects.create_user(phone='998900000012', password='x', is_driver=True)
        ad = Advertisement.objects.create(
            client=client,
            title_ru='Груз',
            title_en='Cargo',
            title_uz='Yuk',
            departure_city=city,
            departure_address='A',
            destination_city=city,
            destination_address='B',
            weight=1,
            cargo_category='general',
            proposed_cost=1000,
        )
        status = OrderStatus.objects.filter(code='in_transit').first()
        if status is None:
            status = OrderStatus.objects.create(
                code='in_transit',
                name_ru='В пути',
                name_en='In transit',
                name_uz='Yolda',
            )
        self.order = Order.objects.create(
            advertisement=ad,
            driver=driver,
            client=client,
            status=status,
            current_location_lat=41.3,
            current_location_lng=69.2,
        )
        self.share = OrderTrackingShareLink.objects.create(
            order=self.order,
            created_by=client,
            expires_at=timezone.now() + timedelta(hours=2),
            is_active=True,
        )

    def test_resolve_active_share_token(self):
        order_id = resolve_public_share_order_id(self.share.token)
        self.assertEqual(order_id, self.order.id)
        self.share.refresh_from_db()
        self.assertIsNotNone(self.share.last_accessed_at)

    def test_lookup_active_share_token(self):
        share, status = lookup_public_share(self.share.token)
        self.assertEqual(status, 'ok')
        self.assertIsNotNone(share)
        self.assertEqual(share.order_id, self.order.id)

    def test_reject_expired_share_token(self):
        self.share.expires_at = timezone.now() - timedelta(minutes=1)
        self.share.save(update_fields=['expires_at'])
        self.assertIsNone(resolve_public_share_order_id(self.share.token))
        share, status = lookup_public_share(self.share.token)
        self.assertIsNone(share)
        self.assertEqual(status, 'expired')

    def test_reject_inactive_share_token(self):
        self.share.is_active = False
        self.share.save(update_fields=['is_active'])
        share, status = lookup_public_share(self.share.token)
        self.assertIsNone(share)
        self.assertEqual(status, 'expired')

    def test_reject_missing_share_token(self):
        share, status = lookup_public_share('11111111-2222-3333-4444-555555555555')
        self.assertIsNone(share)
        self.assertEqual(status, 'missing')
