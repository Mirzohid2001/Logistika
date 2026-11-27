"""P1-12: Idempotency-Key dedupes create payment / top-up."""

from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.common.models import IdempotentRequest
from apps.payments.models import AccountBalance, Payment
from apps.payments.balances import get_balance


User = get_user_model()


@override_settings(PAYMENTS_ALLOW_MOCK=True, PREPAID_BALANCES_ENFORCED=True)
class IdempotencyKeyTests(TestCase):
    def setUp(self):
        self.api = APIClient()
        self.user = User.objects.create_user(
            phone='998901240001',
            password='pass12345',
            company_inn='123456789',
        )
        self.api.force_authenticate(user=self.user)

    def test_top_up_repeats_same_idempotency_key(self):
        headers = {'HTTP_IDEMPOTENCY_KEY': 'topup-test-key-1'}
        first = self.api.post(
            '/api/payments/balances/top-up/',
            {
                'balance_type': 'commission',
                'amount': '10.00',
                'currency': 'USD',
                'payment_method': 'mock',
            },
            format='json',
            **headers,
        )
        self.assertEqual(first.status_code, 201, first.content)
        payment_id = first.json()['id']

        second = self.api.post(
            '/api/payments/balances/top-up/',
            {
                'balance_type': 'commission',
                'amount': '10.00',
                'currency': 'USD',
                'payment_method': 'mock',
            },
            format='json',
            **headers,
        )
        self.assertEqual(second.status_code, 201, second.content)
        self.assertEqual(second.json()['id'], payment_id)
        self.assertEqual(Payment.objects.filter(user=self.user).count(), 1)
        self.assertEqual(IdempotentRequest.objects.filter(user=self.user).count(), 1)

        balance = get_balance(self.user, AccountBalance.TYPE_COMMISSION)
        self.assertEqual(balance.available, Decimal('10.00'))
