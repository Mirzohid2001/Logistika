"""P1-05 / P2-15: Payme receipts API + gateway status/history sync."""

from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings

from apps.payments.gateway_init import gateway_result_accepted, initiate_gateway_payment
from apps.payments.models import Payment, PaymentHistory
from apps.payments.payme import amount_to_tiyin, build_checkout_url
from apps.payments.services import PaymePaymentService

User = get_user_model()


class PaymeHelpersTests(TestCase):
    def test_amount_to_tiyin(self):
        self.assertEqual(amount_to_tiyin('10000.50'), 1_000_050)
        self.assertEqual(amount_to_tiyin(Decimal('1')), 100)

    def test_build_checkout_url_encodes_account(self):
        url = build_checkout_url(
            merchant_id='merchant-1',
            amount_tiyin=500000,
            account={'payment_id': '42', 'order_id': '7'},
        )
        self.assertTrue(url.startswith('https://checkout.paycom.uz/'))
        token = url.rsplit('/', 1)[-1]
        import base64
        decoded = base64.b64decode(token).decode('utf-8')
        self.assertIn('m=merchant-1', decoded)
        self.assertIn('a=500000', decoded)
        self.assertIn('ac.payment_id=42', decoded)


@override_settings(
    PAYME_MERCHANT_ID='merchant-test',
    PAYME_KEY='cashbox-key',
    PAYME_API_URL='https://checkout.test.paycom.uz/api',
)
class PaymeSubscribeApiTests(TestCase):
    @patch('apps.payments.payme.requests.post')
    def test_create_uses_receipts_create_not_cards_create(self, mock_post):
        mock_post.return_value.status_code = 200
        mock_post.return_value.json.return_value = {
            'jsonrpc': '2.0',
            'id': 1,
            'result': {
                'receipt': {
                    '_id': 'receipt-abc',
                    'state': 0,
                    'amount': 500000,
                }
            },
        }

        result = PaymePaymentService.create_payment(
            Decimal('5000'),
            order_id=10,
            payment_id=99,
        )

        self.assertTrue(result['success'])
        self.assertEqual(result['transaction_id'], 'receipt-abc')
        self.assertTrue(result['checkout_url'].startswith('https://checkout.test.paycom.uz/'))

        kwargs = mock_post.call_args.kwargs
        self.assertEqual(kwargs['headers']['X-Auth'], 'merchant-test:cashbox-key')
        payload = kwargs['json'] if 'json' in kwargs else mock_post.call_args.args[1]
        # requests.post(url, json=payload, ...)
        body = mock_post.call_args.kwargs.get('json')
        self.assertEqual(body['method'], 'receipts.create')
        self.assertNotEqual(body['method'], 'cards.create')
        self.assertEqual(body['params']['amount'], 500000)
        self.assertEqual(body['params']['account']['payment_id'], '99')
        self.assertEqual(body['params']['account']['order_id'], '10')
        called_url = str(mock_post.call_args.args[0])
        self.assertEqual(called_url, 'https://checkout.test.paycom.uz/api')
        self.assertNotIn('/create', called_url)

    @patch('apps.payments.payme.requests.post')
    def test_create_rejects_jsonrpc_error_on_http_200(self, mock_post):
        mock_post.return_value.status_code = 200
        mock_post.return_value.json.return_value = {
            'jsonrpc': '2.0',
            'id': 1,
            'error': {'code': -31050, 'message': 'Merchant not found'},
        }

        result = PaymePaymentService.create_payment(Decimal('1000'), payment_id=1)
        self.assertFalse(result['success'])
        self.assertIn('Merchant not found', result['error'])

    @patch('apps.payments.payme.requests.post')
    def test_refund_uses_receipts_cancel_and_checks_body(self, mock_post):
        mock_post.return_value.status_code = 200
        mock_post.return_value.json.return_value = {
            'jsonrpc': '2.0',
            'id': 2,
            'result': {'receipt': {'_id': 'receipt-abc', 'state': 50}},
        }

        ok = PaymePaymentService.refund_payment(
            'receipt-abc',
            Decimal('5000'),
            payment_amount=Decimal('5000'),
        )
        self.assertTrue(ok['success'])
        body = mock_post.call_args.kwargs['json']
        self.assertEqual(body['method'], 'receipts.cancel')
        self.assertEqual(body['params']['id'], 'receipt-abc')

        mock_post.return_value.json.return_value = {
            'jsonrpc': '2.0',
            'id': 3,
            'error': {'code': -31622, 'message': 'Receipt not found'},
        }
        bad = PaymePaymentService.refund_payment(
            'missing',
            Decimal('5000'),
            payment_amount=Decimal('5000'),
        )
        self.assertFalse(bad['success'])
        self.assertIn('Receipt not found', bad['error'])

    def test_partial_refund_rejected(self):
        result = PaymePaymentService.refund_payment(
            'receipt-abc',
            Decimal('1000'),
            payment_amount=Decimal('5000'),
        )
        self.assertFalse(result['success'])
        self.assertIn('full refund', result['error'])


@override_settings(
    PAYME_MERCHANT_ID='merchant-test',
    PAYME_KEY='cashbox-key',
    PAYME_API_URL='https://checkout.test.paycom.uz/api',
)
class GatewayInitStatusSyncTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            phone='998901250001',
            password='testpass123',
            is_client=True,
        )
        self.payment = Payment.objects.create(
            user=self.user,
            amount=Decimal('25000'),
            currency='UZS',
            payment_method='payme',
            payment_status='pending',
            gateway_response={'purpose': 'balance_top_up'},
        )

    def test_gateway_result_accepted_helpers(self):
        self.assertTrue(gateway_result_accepted('payme', {'success': True}))
        self.assertFalse(gateway_result_accepted('payme', {'success': False, 'error': 'x'}))
        self.assertFalse(gateway_result_accepted('payme', {'error': {'message': 'x'}}))
        self.assertTrue(gateway_result_accepted('click', {'error': 0, 'invoice_id': '1'}))
        self.assertFalse(gateway_result_accepted('click', {'error': -1}))
        self.assertFalse(gateway_result_accepted('uzum', {'error': {'code': 1}}))

    @patch('apps.payments.payme.requests.post')
    def test_successful_init_sets_processing_on_payment_and_history(self, mock_post):
        mock_post.return_value.status_code = 200
        mock_post.return_value.json.return_value = {
            'jsonrpc': '2.0',
            'id': 1,
            'result': {'receipt': {'_id': 'rcpt-1', 'state': 0}},
        }

        payload = initiate_gateway_payment(self.payment)
        self.payment.refresh_from_db()

        self.assertEqual(self.payment.payment_status, 'processing')
        self.assertEqual(self.payment.transaction_id, 'rcpt-1')
        self.assertTrue(payload.get('checkout_url'))

        history = PaymentHistory.objects.filter(payment=self.payment).latest('id')
        self.assertEqual(history.status, 'pending')
        self.assertEqual(history.status_new, 'processing')

    @patch('apps.payments.payme.requests.post')
    def test_jsonrpc_error_marks_payment_failed_without_processing_history(self, mock_post):
        mock_post.return_value.status_code = 200
        mock_post.return_value.json.return_value = {
            'jsonrpc': '2.0',
            'id': 1,
            'error': {'code': -31001, 'message': 'Invalid amount'},
        }

        from apps.common.exceptions import ExternalServiceError

        with self.assertRaises(ExternalServiceError):
            initiate_gateway_payment(self.payment)

        self.payment.refresh_from_db()
        self.assertEqual(self.payment.payment_status, 'failed')
        history = PaymentHistory.objects.filter(payment=self.payment).latest('id')
        self.assertEqual(history.status_new, 'failed')
        self.assertFalse(
            PaymentHistory.objects.filter(payment=self.payment, status_new='processing').exists()
        )

    @patch('apps.payments.gateway_init.ClickPaymentService.create_payment')
    def test_click_error_dict_no_longer_treated_as_success(self, mock_create):
        mock_create.return_value = {'error': -4001, 'error_note': 'Invalid merchant'}
        payment = Payment.objects.create(
            user=self.user,
            amount=Decimal('1000'),
            currency='UZS',
            payment_method='click',
            payment_status='pending',
        )
        from apps.common.exceptions import ExternalServiceError

        with self.assertRaises(ExternalServiceError):
            initiate_gateway_payment(payment)
        payment.refresh_from_db()
        self.assertEqual(payment.payment_status, 'failed')


@override_settings(
    PAYME_MERCHANT_ID='merchant-test',
    PAYME_KEY='cashbox-key',
    PAYME_API_URL='https://checkout.test.paycom.uz/api',
    PAYMENTS_ALLOW_MOCK=False,
)
class PaymeCreateNoLongerUsesCardsCreateInSource(TestCase):
    def test_services_source_has_no_cards_create_or_cards_refund(self):
        import inspect
        create_src = inspect.getsource(PaymePaymentService.create_payment)
        refund_src = inspect.getsource(PaymePaymentService.refund_payment)
        self.assertIn('receipts.create', create_src)
        self.assertNotIn("'cards.create'", create_src)
        self.assertIn('receipts.cancel', refund_src)
        self.assertNotIn("'cards.refund'", refund_src)


@override_settings(
    PAYME_MERCHANT_ID='merchant-test',
    PAYME_KEY='cashbox-key',
    PAYME_API_URL='https://checkout.test.paycom.uz/api',
    PAYMENTS_ALLOW_MOCK=False,
)
class BalanceTopUpGatewayAuditTests(TestCase):
    def setUp(self):
        from rest_framework.test import APIClient

        self.api = APIClient()
        self.user = User.objects.create_user(
            phone='998901250099',
            password='testpass123',
            is_client=True,
        )
        self.api.force_authenticate(user=self.user)

    @patch('apps.payments.payme.requests.post')
    def test_top_up_success_returns_processing_with_matching_history(self, mock_post):
        mock_post.return_value.status_code = 200
        mock_post.return_value.json.return_value = {
            'jsonrpc': '2.0',
            'id': 1,
            'result': {'receipt': {'_id': 'rcpt-topup-ok', 'state': 0}},
        }
        response = self.api.post(
            '/api/payments/balances/top-up/',
            {
                'amount': '10000',
                'currency': 'UZS',
                'payment_method': 'payme',
                'balance_type': 'commission',
            },
            format='json',
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data['payment_status'], 'processing')
        self.assertEqual(response.data['transaction_id'], 'rcpt-topup-ok')
        self.assertTrue(response.data.get('checkout_url'))
        self.assertTrue(
            any(item.get('status_new') == 'processing' for item in response.data.get('history') or [])
        )

    @patch('apps.payments.payme.requests.post')
    def test_top_up_provider_error_keeps_failed_payment_row(self, mock_post):
        mock_post.return_value.status_code = 200
        mock_post.return_value.json.return_value = {
            'jsonrpc': '2.0',
            'id': 1,
            'error': {'code': 1, 'message': 'Denied'},
        }
        response = self.api.post(
            '/api/payments/balances/top-up/',
            {
                'amount': '2000',
                'currency': 'UZS',
                'payment_method': 'payme',
                'balance_type': 'commission',
            },
            format='json',
        )
        self.assertGreaterEqual(response.status_code, 400)
        payment = Payment.objects.filter(
            user=self.user,
            payment_method='payme',
            amount=Decimal('2000'),
        ).latest('id')
        self.assertEqual(payment.payment_status, 'failed')
        self.assertTrue(
            PaymentHistory.objects.filter(payment=payment, status_new='failed').exists()
        )
        self.assertFalse(
            PaymentHistory.objects.filter(payment=payment, status_new='processing').exists()
        )
