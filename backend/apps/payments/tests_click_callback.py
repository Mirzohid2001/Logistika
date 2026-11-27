"""P0-03: CLICK Prepare must not complete; only Complete credits funds."""

from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.payments.click_callback import as_int
from apps.payments.balances import get_balance
from apps.payments.models import AccountBalance, Payment
from apps.subscriptions.models import SubscriptionPlan, UserSubscription


User = get_user_model()


def _sign(callback_data, *, secret='test-secret'):
    import hashlib

    action = str(callback_data['action'])
    base = (
        f"{callback_data['click_trans_id']}"
        f"{callback_data['service_id']}"
        f"{secret}"
        f"{callback_data['merchant_trans_id']}"
    )
    if as_int(action) == 1:
        base += str(callback_data.get('merchant_prepare_id', ''))
    base += (
        f"{callback_data['amount']}"
        f"{action}"
        f"{callback_data['sign_time']}"
    )
    callback_data['sign_string'] = hashlib.md5(base.encode('utf-8')).hexdigest()
    return callback_data


@override_settings(DEBUG=False, CLICK_SECRET_KEY='test-secret', CLICK_ALLOWED_IPS=[])
class ClickPrepareCompleteTests(TestCase):
    def setUp(self):
        self.api = APIClient()
        self.user = User.objects.create_user(
            phone='998906660001',
            password='pass12345',
            is_driver=True,
        )
        self.plan = SubscriptionPlan.objects.get(code='driver_monthly')
        self.payment = Payment.objects.create(
            user=self.user,
            amount=Decimal('50000.00'),
            payment_method='click',
            payment_status='pending',
            gateway_response={
                'purpose': 'subscription',
                'plan_id': self.plan.id,
                'plan_code': self.plan.code,
            },
        )

    def _prepare_payload(self, **overrides):
        data = {
            'merchant_trans_id': str(self.payment.id),
            'service_id': '12345',
            'amount': '50000.00',
            'action': '0',
            'error': '0',
            'sign_time': '2026-11-27 12:00:00',
            'click_trans_id': '300111',
        }
        data.update(overrides)
        return _sign(data)

    def _complete_payload(self, **overrides):
        data = {
            'merchant_trans_id': str(self.payment.id),
            'service_id': '12345',
            'amount': '50000.00',
            'action': '1',
            'error': '0',
            'sign_time': '2026-11-27 12:01:00',
            'click_trans_id': '300111',
            'merchant_prepare_id': str(self.payment.id),
        }
        data.update(overrides)
        return _sign(data)

    def test_as_int_normalizes_string_and_int(self):
        self.assertEqual(as_int('0'), 0)
        self.assertEqual(as_int(1), 1)
        self.assertEqual(as_int(' 1 '), 1)
        self.assertIsNone(as_int('x'))

    def test_prepare_does_not_complete_or_activate_subscription(self):
        url = f'/api/payments/{self.payment.id}/callback/'
        response = self.api.post(url, self._prepare_payload(), format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['error'], 0)
        self.assertEqual(response.data['merchant_prepare_id'], self.payment.id)

        self.payment.refresh_from_db()
        self.assertEqual(self.payment.payment_status, 'processing')
        self.assertIsNone(self.payment.paid_at)
        self.assertFalse(
            UserSubscription.objects.filter(user=self.user, status='active').exists()
        )

    def test_complete_finalizes_payment_and_activates_subscription(self):
        self.api.post(
            f'/api/payments/{self.payment.id}/callback/',
            self._prepare_payload(),
            format='json',
        )
        response = self.api.post(
            f'/api/payments/{self.payment.id}/callback/',
            self._complete_payload(),
            format='json',
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['error'], 0)
        self.assertEqual(response.data['merchant_confirm_id'], self.payment.id)

        self.payment.refresh_from_db()
        self.assertEqual(self.payment.payment_status, 'completed')
        self.assertIsNotNone(self.payment.paid_at)
        subscription = UserSubscription.objects.filter(user=self.user, status='active').first()
        self.assertIsNotNone(subscription)
        self.assertEqual(subscription.payment_id, self.payment.id)

    def test_string_action_one_completes_like_integer(self):
        response = self.api.post(
            f'/api/payments/{self.payment.id}/callback/',
            self._complete_payload(action='1'),
            format='json',
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.payment.refresh_from_db()
        self.assertEqual(self.payment.payment_status, 'completed')

    def test_duplicate_complete_returns_already_paid_without_second_activation(self):
        self.api.post(
            f'/api/payments/{self.payment.id}/callback/',
            self._complete_payload(),
            format='json',
        )
        response = self.api.post(
            f'/api/payments/{self.payment.id}/callback/',
            self._complete_payload(),
            format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['error'], -4)
        self.assertEqual(
            UserSubscription.objects.filter(user=self.user, status='active').count(),
            1,
        )

    def test_prepare_does_not_credit_balance_top_up(self):
        payment = Payment.objects.create(
            user=self.user,
            amount=Decimal('130000'),
            payment_method='click',
            payment_status='pending',
            gateway_response={
                'purpose': 'balance_top_up',
                'balance_type': 'order',
                'balance_amount': '10',
                'balance_currency': 'USD',
                'requested_amount': '10',
                'requested_currency': 'USD',
            },
        )
        payload = _sign({
            'merchant_trans_id': str(payment.id),
            'service_id': '12345',
            'amount': '130000',
            'action': 0,
            'error': 0,
            'sign_time': '2026-11-27 12:00:00',
            'click_trans_id': '300222',
            'sign_string': '',
        })
        response = self.api.post(f'/api/payments/{payment.id}/callback/', payload, format='json')
        self.assertEqual(response.status_code, 200)
        payment.refresh_from_db()
        self.assertEqual(payment.payment_status, 'processing')
        balance = get_balance(self.user, AccountBalance.TYPE_ORDER, 'UZS')
        self.assertEqual(balance.available, Decimal('0'))

    def test_complete_credits_balance_top_up_once(self):
        payment = Payment.objects.create(
            user=self.user,
            amount=Decimal('100000'),
            currency='UZS',
            payment_method='click',
            payment_status='pending',
            gateway_response={
                'purpose': 'balance_top_up',
                'balance_type': 'order',
                'balance_amount': '100000',
                'balance_currency': 'UZS',
                'requested_amount': '100000',
                'requested_currency': 'UZS',
            },
        )
        prepare = _sign({
            'merchant_trans_id': str(payment.id),
            'service_id': '12345',
            'amount': '100000',
            'action': '0',
            'error': '0',
            'sign_time': 't1',
            'click_trans_id': '300333',
            'sign_string': '',
        })
        complete = _sign({
            'merchant_trans_id': str(payment.id),
            'service_id': '12345',
            'amount': '100000',
            'action': '1',
            'error': '0',
            'sign_time': 't2',
            'click_trans_id': '300333',
            'merchant_prepare_id': str(payment.id),
            'sign_string': '',
        })
        self.api.post(f'/api/payments/{payment.id}/callback/', prepare, format='json')
        self.api.post(f'/api/payments/{payment.id}/callback/', complete, format='json')
        payment.refresh_from_db()
        self.assertEqual(payment.payment_status, 'completed')
        balance = get_balance(self.user, AccountBalance.TYPE_ORDER, 'UZS')
        self.assertEqual(balance.available, Decimal('100000'))

    def test_invalid_signature_rejected(self):
        payload = self._prepare_payload()
        payload['sign_string'] = 'deadbeef'
        response = self.api.post(
            f'/api/payments/{self.payment.id}/callback/',
            payload,
            format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['error'], -1)
        self.payment.refresh_from_db()
        self.assertEqual(self.payment.payment_status, 'pending')


@override_settings(DEBUG=True, PAYMENTS_ALLOW_MOCK=True, CLICK_SECRET_KEY='')
class ClickLegacySubscriptionCallbackTests(TestCase):
    """Update previous suite expectations: prepare no longer completes."""

    def setUp(self):
        self.api = APIClient()
        self.user = User.objects.create_user(phone='998906660002', password='pass')
        self.plan = SubscriptionPlan.objects.get(code='driver_monthly')
        self.payment = Payment.objects.create(
            user=self.user,
            amount=Decimal('50000'),
            payment_method='click',
            payment_status='pending',
            gateway_response={
                'purpose': 'subscription',
                'plan_id': self.plan.id,
                'plan_code': self.plan.code,
            },
        )

    @patch('apps.orders.realtime.broadcast_order_payment_updated')
    def test_prepare_callback_is_not_completion(self, mock_broadcast):
        url = f'/api/payments/{self.payment.id}/callback/'
        callback_data = {
            'merchant_trans_id': str(self.payment.id),
            'service_id': '12345',
            'amount': '50000',
            'action': 0,
            'sign_time': '1234567890',
            'click_trans_id': '999999',
            'sign_string': 'dummy_signature',
            'error': 0,
        }
        response = self.api.post(url, callback_data, format='json')
        self.assertEqual(response.status_code, 200)
        self.payment.refresh_from_db()
        self.assertEqual(self.payment.payment_status, 'processing')
        self.assertFalse(UserSubscription.objects.filter(user=self.user, status='active').exists())
        mock_broadcast.assert_not_called()
