"""P1-08: Dispatcher reassignment must move driver commission between drivers."""

from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APIClient

from apps.advertisements.models import Advertisement
from apps.dispatcher.models import DispatcherAssignment
from apps.locations.models import City, Country
from apps.orders.models import Order, OrderStatus
from apps.payments.balances import fund_order_assignment, get_balance, transfer_order_driver
from apps.payments.models import AccountBalance, BalanceReservation, OrderCompletionFeeSettings

User = get_user_model()


@override_settings(PREPAID_BALANCES_ENFORCED=True, PAYMENTS_ALLOW_MOCK=True)
class DispatcherReassignCommissionTests(TestCase):
    def setUp(self):
        self.api = APIClient()
        self.dispatcher = User.objects.create_user(
            phone='998901260100',
            password='testpass123',
            is_dispatcher=True,
        )
        self.client_user = User.objects.create_user(
            phone='998901260101',
            password='testpass123',
            is_client=True,
        )
        self.driver_a = User.objects.create_user(
            phone='998901260102',
            password='testpass123',
            is_driver=True,
            is_verified=True,
        )
        self.driver_b = User.objects.create_user(
            phone='998901260103',
            password='testpass123',
            is_driver=True,
            is_verified=True,
        )
        settings, _ = OrderCompletionFeeSettings.objects.get_or_create(pk=1)
        settings.is_enabled = True
        settings.client_fee_enabled = True
        settings.driver_fee_enabled = True
        settings.client_fee_amount = Decimal('50')
        settings.driver_fee_amount = Decimal('40')
        settings.currency = 'USD'
        settings.save()

        country, _ = Country.objects.get_or_create(
            code='UZ',
            defaults={'name_ru': 'Узбекистан', 'name_en': 'Uzbekistan', 'name_uz': "O'zbekiston"},
        )
        city, _ = City.objects.get_or_create(
            country=country,
            name_en='Tashkent',
            defaults={'name_ru': 'Ташкент', 'name_uz': 'Toshkent'},
        )
        self.advertisement = Advertisement.objects.create(
            client=self.client_user,
            title_ru='Reassign',
            title_en='Reassign',
            title_uz='Reassign',
            description_ru='',
            description_en='',
            description_uz='',
            weight=100,
            departure_city=city,
            destination_city=city,
            departure_address='A',
            destination_address='B',
            proposed_cost=Decimal('10000000'),
            currency='UZS',
        )
        self.pending = OrderStatus.objects.get(code='pending')
        self._top_up(self.client_user, 'order', '10000000', 'UZS')
        self._top_up(self.client_user, 'commission', '50', 'USD')
        self._top_up(self.driver_a, 'commission', '40', 'USD')
        self._top_up(self.driver_b, 'commission', '40', 'USD')

        self.order = Order.objects.create(
            advertisement=self.advertisement,
            driver=self.driver_a,
            client=self.client_user,
            status=self.pending,
            agreed_amount=Decimal('10000000'),
        )
        fund_order_assignment(
            self.advertisement,
            self.driver_a,
            Decimal('10000000'),
            self.order,
        )
        self.assignment = DispatcherAssignment.objects.create(
            dispatcher=self.dispatcher,
            order=self.order,
            assigned_driver=self.driver_a,
        )

    def _top_up(self, user, balance_type, amount, currency):
        self.api.force_authenticate(user=user)
        response = self.api.post(
            '/api/payments/balances/top-up/',
            {
                'amount': amount,
                'currency': currency,
                'payment_method': 'mock',
                'balance_type': balance_type,
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)

    def test_reassign_refunds_old_driver_and_charges_new_driver(self):
        old_balance = get_balance(self.driver_a, AccountBalance.TYPE_COMMISSION, 'USD')
        new_balance = get_balance(self.driver_b, AccountBalance.TYPE_COMMISSION, 'USD')
        self.assertEqual(old_balance.available, Decimal('0'))
        self.assertEqual(new_balance.available, Decimal('40'))

        self.api.force_authenticate(user=self.dispatcher)
        response = self.api.post(
            f'/api/dispatcher/orders/{self.assignment.id}/reassign/',
            {'driver_id': self.driver_b.id, 'notes': 'Swap'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)

        self.order.refresh_from_db()
        self.assignment.refresh_from_db()
        self.assertEqual(self.order.driver_id, self.driver_b.id)
        self.assertEqual(self.assignment.assigned_driver_id, self.driver_b.id)
        self.assertEqual(self.assignment.status, 'reassigned')

        old_balance = get_balance(self.driver_a, AccountBalance.TYPE_COMMISSION, 'USD')
        new_balance = get_balance(self.driver_b, AccountBalance.TYPE_COMMISSION, 'USD')
        self.assertEqual(old_balance.available, Decimal('40'))
        self.assertEqual(old_balance.reserved, Decimal('0'))
        self.assertEqual(new_balance.available, Decimal('0'))
        self.assertEqual(new_balance.reserved, Decimal('0'))

        old_res = BalanceReservation.objects.filter(
            purpose=BalanceReservation.PURPOSE_DRIVER_COMMISSION,
            user=self.driver_a,
            advertisement=self.advertisement,
        ).latest('id')
        new_res = BalanceReservation.objects.filter(
            purpose=BalanceReservation.PURPOSE_DRIVER_COMMISSION,
            user=self.driver_b,
            order=self.order,
            status=BalanceReservation.STATUS_CAPTURED,
        ).get()
        self.assertEqual(old_res.status, BalanceReservation.STATUS_RELEASED)
        self.assertEqual(new_res.amount, Decimal('40'))

    def test_reassign_rejects_underfunded_new_driver(self):
        broke = User.objects.create_user(
            phone='998901260104',
            password='testpass123',
            is_driver=True,
            is_verified=True,
        )
        self.api.force_authenticate(user=self.dispatcher)
        response = self.api.post(
            f'/api/dispatcher/orders/{self.assignment.id}/reassign/',
            {'driver_id': broke.id},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN, response.data)
        self.assertEqual(response.data.get('code'), 'counterparty_insufficient_balance')

        self.order.refresh_from_db()
        self.assertEqual(self.order.driver_id, self.driver_a.id)
        old_balance = get_balance(self.driver_a, AccountBalance.TYPE_COMMISSION, 'USD')
        self.assertEqual(old_balance.available, Decimal('0'))

    def test_transfer_helper_is_idempotent_for_same_driver(self):
        before = get_balance(self.driver_a, AccountBalance.TYPE_COMMISSION, 'USD').available
        transfer_order_driver(self.order, self.driver_a)
        after = get_balance(self.driver_a, AccountBalance.TYPE_COMMISSION, 'USD').available
        self.assertEqual(before, after)
        self.assertEqual(
            BalanceReservation.objects.filter(
                order=self.order,
                purpose=BalanceReservation.PURPOSE_DRIVER_COMMISSION,
                status=BalanceReservation.STATUS_CAPTURED,
            ).count(),
            1,
        )
