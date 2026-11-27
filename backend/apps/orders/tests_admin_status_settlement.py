"""P0-01: admin/dispatcher status changes must settle prepaid funds."""

from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import Client, TestCase, override_settings
from rest_framework import status
from rest_framework.test import APIClient

from apps.advertisements.models import Advertisement
from apps.dispatcher.models import DispatcherAssignment
from apps.locations.models import City, Country
from apps.orders.models import Order, OrderStatus
from apps.orders.transitions import (
    apply_order_status_transition,
    apply_order_status_transitions_bulk,
    complete_order_with_settlement,
)
from apps.payments.balances import fund_order_assignment, get_balance
from apps.payments.models import (
    AccountBalance,
    BalanceReservation,
    LedgerEntry,
    OrderCompletionFeeSettings,
    Payment,
)
from apps.payments.order_payment import mark_payment_completed


User = get_user_model()


@override_settings(PAYMENTS_ALLOW_MOCK=True, PREPAID_BALANCES_ENFORCED=True)
class AdminStatusSettlementTests(TestCase):
    def setUp(self):
        self.api = APIClient()
        self.django_client = Client()
        self.admin = User.objects.create_superuser(
            phone='998901220000',
            password='pass12345',
        )
        self.client_user = User.objects.create_user(
            phone='998901220001',
            password='pass12345',
            company_inn='223456789',
        )
        self.driver_user = User.objects.create_user(
            phone='998901220002',
            password='pass12345',
            is_driver=True,
            is_verified=True,
        )
        self.dispatcher = User.objects.create_user(
            phone='998901220003',
            password='pass12345',
            is_dispatcher=True,
        )
        country = Country.objects.create(
            name_ru='Узбекистан',
            name_en='Uzbekistan',
            name_uz='O‘zbekiston',
            code='AS1',
        )
        self.city_from = City.objects.create(
            country=country,
            name_ru='Ташкент',
            name_en='Tashkent',
            name_uz='Toshkent',
        )
        self.city_to = City.objects.create(
            country=country,
            name_ru='Самарканд',
            name_en='Samarkand',
            name_uz='Samarqand',
        )
        self.in_transit, _ = OrderStatus.objects.get_or_create(
            code='in_transit',
            defaults={
                'name_ru': 'В пути',
                'name_en': 'In Transit',
                'name_uz': "Yo'lda",
            },
        )
        OrderStatus.objects.get_or_create(
            code='completed',
            defaults={
                'name_ru': 'Завершён',
                'name_en': 'Completed',
                'name_uz': 'Yakunlangan',
            },
        )
        OrderStatus.objects.get_or_create(
            code='cancelled',
            defaults={
                'name_ru': 'Отменён',
                'name_en': 'Cancelled',
                'name_uz': 'Bekor qilingan',
            },
        )
        OrderStatus.objects.get_or_create(
            code='pending',
            defaults={
                'name_ru': 'Ожидает',
                'name_en': 'Pending',
                'name_uz': 'Kutilmoqda',
            },
        )
        OrderCompletionFeeSettings.objects.update_or_create(
            pk=1,
            defaults={
                'is_enabled': True,
                'client_fee_enabled': True,
                'driver_fee_enabled': True,
                'client_fee_amount': Decimal('50'),
                'driver_fee_amount': Decimal('40'),
                'currency': 'USD',
            },
        )

    def _top_up(self, user, balance_type, amount, currency):
        self.api.force_authenticate(user=user)
        response = self.api.post(
            '/api/payments/balances/top-up/',
            {
                'balance_type': balance_type,
                'amount': amount,
                'currency': currency,
                'payment_method': 'mock',
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        payment = Payment.objects.get(pk=response.data['id'])
        if payment.payment_status != 'completed':
            mark_payment_completed(payment)
        return response

    def _funded_in_transit_order(self, amount=Decimal('10000000')):
        self._top_up(self.client_user, 'order', str(amount), 'UZS')
        self._top_up(self.client_user, 'commission', '50', 'USD')
        self._top_up(self.driver_user, 'commission', '40', 'USD')
        advertisement = Advertisement.objects.create(
            client=self.client_user,
            title_ru='Admin settlement cargo',
            title_en='Admin settlement cargo',
            title_uz='Admin settlement cargo',
            description_ru='test',
            description_en='test',
            description_uz='test',
            proposed_cost=amount,
            currency='UZS',
            weight=Decimal('1000'),
            departure_address='A',
            departure_city=self.city_from,
            destination_address='B',
            destination_city=self.city_to,
        )
        # Mimic create-time holds for commission/order if product flow did that;
        # assignment binds the order hold used by settle_prepaid_order.
        order = Order.objects.create(
            advertisement=advertisement,
            driver=self.driver_user,
            client=self.client_user,
            status=self.in_transit,
            agreed_amount=amount,
        )
        fund_order_assignment(advertisement, self.driver_user, amount, order)
        order.refresh_from_db()
        return order

    def test_complete_order_with_settlement_pays_driver_and_clears_reserve(self):
        order = self._funded_in_transit_order()
        client_balance = get_balance(self.client_user, AccountBalance.TYPE_ORDER, 'UZS')
        self.assertEqual(client_balance.reserved, Decimal('10000000'))

        complete_order_with_settlement(order, actor='admin')

        order.refresh_from_db()
        client_balance.refresh_from_db()
        self.driver_user.wallet.refresh_from_db()
        reservation = BalanceReservation.objects.get(
            order=order,
            purpose=BalanceReservation.PURPOSE_CLIENT_ORDER,
        )

        self.assertEqual(order.status.code, 'completed')
        self.assertIsNotNone(order.completed_at)
        self.assertEqual(reservation.status, BalanceReservation.STATUS_CAPTURED)
        self.assertEqual(client_balance.reserved, Decimal('0'))
        self.assertEqual(self.driver_user.wallet.available, Decimal('10000000'))
        self.assertEqual(
            LedgerEntry.objects.filter(idempotency_key=f'prepaid_complete:{order.id}').count(),
            1,
        )

    def test_admin_bulk_complete_settles_instead_of_status_only_update(self):
        order = self._funded_in_transit_order()
        self.django_client.force_login(self.admin)

        response = self.django_client.post(
            '/admin/bulk/live-operations/',
            {
                'bulk_action': 'update_status',
                'bulk_status_code': 'completed',
                'order_ids': str(order.id),
            },
            HTTP_X_REQUESTED_WITH='XMLHttpRequest',
        )

        self.assertEqual(response.status_code, 200, response.content)
        payload = response.json()
        self.assertTrue(payload['ok'], payload)

        order.refresh_from_db()
        client_balance = get_balance(self.client_user, AccountBalance.TYPE_ORDER, 'UZS')
        self.driver_user.wallet.refresh_from_db()
        reservation = BalanceReservation.objects.get(
            order=order,
            purpose=BalanceReservation.PURPOSE_CLIENT_ORDER,
        )

        self.assertEqual(order.status.code, 'completed')
        self.assertIsNotNone(order.completed_at)
        self.assertEqual(reservation.status, BalanceReservation.STATUS_CAPTURED)
        self.assertEqual(client_balance.reserved, Decimal('0'))
        self.assertEqual(self.driver_user.wallet.available, Decimal('10000000'))

    def test_bulk_complete_is_idempotent_and_repairs_bare_status_update(self):
        order = self._funded_in_transit_order()
        completed = OrderStatus.objects.get(code='completed')
        # Reproduce the historical bug: status flipped without settlement.
        Order.objects.filter(pk=order.pk).update(status=completed, completed_at=None)
        order.refresh_from_db()
        self.assertIsNone(order.completed_at)
        self.assertEqual(
            BalanceReservation.objects.get(
                order=order,
                purpose=BalanceReservation.PURPOSE_CLIENT_ORDER,
            ).status,
            BalanceReservation.STATUS_HELD,
        )

        result = apply_order_status_transitions_bulk([order.id], 'completed', actor='admin')
        self.assertEqual(result.success_ids, [order.id])
        self.assertEqual(result.failures, [])

        order.refresh_from_db()
        self.driver_user.wallet.refresh_from_db()
        self.assertIsNotNone(order.completed_at)
        self.assertEqual(self.driver_user.wallet.available, Decimal('10000000'))
        # Second pass must not double-pay.
        apply_order_status_transition(order.id, 'completed', actor='admin')
        self.driver_user.wallet.refresh_from_db()
        self.assertEqual(self.driver_user.wallet.available, Decimal('10000000'))
        self.assertEqual(
            LedgerEntry.objects.filter(idempotency_key=f'prepaid_complete:{order.id}').count(),
            1,
        )

    def test_admin_bulk_cancel_releases_held_order_funds(self):
        order = self._funded_in_transit_order()
        result = apply_order_status_transitions_bulk([order.id], 'cancelled', actor='admin')
        self.assertEqual(result.success_ids, [order.id])

        order.refresh_from_db()
        client_balance = get_balance(self.client_user, AccountBalance.TYPE_ORDER, 'UZS')
        self.assertEqual(order.status.code, 'cancelled')
        self.assertEqual(client_balance.reserved, Decimal('0'))
        self.assertEqual(client_balance.available, Decimal('10000000'))
        self.assertFalse(
            LedgerEntry.objects.filter(idempotency_key=f'prepaid_complete:{order.id}').exists()
        )

    def test_dispatcher_bulk_cancel_settles_funds(self):
        order = self._funded_in_transit_order()
        DispatcherAssignment.objects.create(
            dispatcher=self.dispatcher,
            order=order,
            assigned_driver=self.driver_user,
            status='assigned',
        )
        self.api.force_authenticate(user=self.dispatcher)

        response = self.api.post(
            '/api/dispatcher/bulk-operations/',
            {
                'order_ids': [order.id],
                'action': 'cancel',
            },
            format='json',
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertIn(order.id, response.data['success'])
        order.refresh_from_db()
        client_balance = get_balance(self.client_user, AccountBalance.TYPE_ORDER, 'UZS')
        self.assertEqual(order.status.code, 'cancelled')
        self.assertEqual(client_balance.reserved, Decimal('0'))
        self.assertEqual(client_balance.available, Decimal('10000000'))
