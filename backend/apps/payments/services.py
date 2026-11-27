import requests
import uuid
import hashlib
import hmac
import json
import logging
from django.conf import settings
from apps.common.services import external_http_timeout


logger = logging.getLogger(__name__)


class PaymentSecurityService:
    @staticmethod
    def get_client_ip(request):
        x_forwarded_for = (
            request.META.get('HTTP_X_FORWARDED_FOR')
            if settings.TRUST_X_FORWARDED_FOR
            else None
        )
        if x_forwarded_for:
            ip = x_forwarded_for.split(',')[0]
        else:
            ip = request.META.get('REMOTE_ADDR')
        return ip

    @staticmethod
    def check_ip_whitelist(ip, allowed_ips):
        if not allowed_ips:
            return True
        return ip in allowed_ips


class ClickPaymentService:
    @staticmethod
    def create_payment(amount, payment_id=None, order_id=None):
        try:
            url = settings.CLICK_API_URL
            merchant_trans_id = str(payment_id) if payment_id is not None else str(uuid.uuid4())
            data = {
                'merchant_id': settings.CLICK_MERCHANT_ID,
                'service_id': settings.CLICK_SERVICE_ID,
                'amount': float(amount),
                'merchant_trans_id': merchant_trans_id,
                'transaction_param': str(order_id or payment_id or uuid.uuid4()),
            }
            response = requests.post(url, json=data, timeout=external_http_timeout())
            return response.json() if response.status_code == 200 else None
        except Exception:
            logger.exception('Click payment creation failed', extra={'event': 'click_create_failed'})
            return None

    @staticmethod
    def verify_signature(
        merchant_trans_id,
        service_id,
        amount,
        action,
        sign_time,
        click_trans_id,
        sign_string,
        merchant_prepare_id=None,
    ):
        """
        Prepare (action=0): without merchant_prepare_id.
        Complete (action=1): includes merchant_prepare_id in the MD5 payload.
        """
        from apps.payments.click_callback import as_int, verify_click_signature

        callback_data = {
            'merchant_trans_id': merchant_trans_id,
            'service_id': service_id,
            'amount': amount,
            'action': action,
            'sign_time': sign_time,
            'click_trans_id': click_trans_id,
            'sign_string': sign_string,
        }
        if merchant_prepare_id is not None or as_int(action) == 1:
            callback_data['merchant_prepare_id'] = (
                '' if merchant_prepare_id is None else merchant_prepare_id
            )
        return verify_click_signature(callback_data)
    
    @staticmethod
    def refund_payment(transaction_id, amount):
        try:
            url = f"{settings.CLICK_API_URL}/refund"
            data = {
                'merchant_id': settings.CLICK_MERCHANT_ID,
                'service_id': settings.CLICK_SERVICE_ID,
                'transaction_id': transaction_id,
                'amount': float(amount),
            }
            response = requests.post(url, json=data, timeout=external_http_timeout())
            try:
                body = response.json()
            except ValueError:
                body = None
            if response.status_code != 200 or not isinstance(body, dict):
                return {'success': False, 'error': 'Refund failed', 'data': body}
            error = body.get('error')
            if error not in (None, 0, '0', '', False):
                return {'success': False, 'error': str(error), 'data': body}
            if body.get('success') is False:
                return {'success': False, 'error': body.get('message') or 'Refund failed', 'data': body}
            return {'success': True, 'data': body}
        except Exception:
            logger.exception('Click refund failed', extra={'event': 'click_refund_failed'})
            return {'success': False, 'error': 'Payment provider unavailable'}


class PaymePaymentService:
    @staticmethod
    def create_payment(amount, order_id=None, payment_id=None):
        """
        Create a Payme Subscribe receipt (receipts.create).

        cards.create is a client-side card tokenization method and must not be
        used to invoice a payment from the server.
        """
        from apps.payments.payme import (
            amount_to_tiyin,
            build_checkout_url,
            call_subscribe_api,
        )

        try:
            account = {}
            if payment_id is not None:
                account['payment_id'] = str(payment_id)
            if order_id is not None:
                account['order_id'] = str(order_id)
            if not account:
                account['order_id'] = str(uuid.uuid4())

            amount_tiyin = amount_to_tiyin(amount)
            rpc = call_subscribe_api(
                'receipts.create',
                {
                    'amount': amount_tiyin,
                    'account': account,
                },
            )
            if not rpc.get('success'):
                return {
                    'success': False,
                    'error': rpc.get('error') or 'Payme create failed',
                    'data': rpc.get('data'),
                }

            body = rpc.get('data') or {}
            receipt = ((body.get('result') or {}).get('receipt') or {})
            receipt_id = receipt.get('_id')
            if not receipt_id:
                return {
                    'success': False,
                    'error': 'Payme receipt id missing',
                    'data': body,
                }

            merchant_id = (getattr(settings, 'PAYME_MERCHANT_ID', None) or '').strip()
            checkout_url = None
            if merchant_id:
                checkout_url = build_checkout_url(
                    merchant_id=merchant_id,
                    amount_tiyin=amount_tiyin,
                    account=account,
                )

            return {
                'success': True,
                'transaction_id': receipt_id,
                'id': receipt_id,
                'receipt_id': receipt_id,
                'checkout_url': checkout_url,
                'result': body.get('result'),
                'data': body,
            }
        except Exception:
            logger.exception('Payme payment creation failed', extra={'event': 'payme_create_failed'})
            return {'success': False, 'error': 'Payment provider unavailable'}

    @staticmethod
    def verify_signature(data):
        if not settings.PAYME_SECRET_KEY:
            return settings.DEBUG
        
        params = data.get('params', {}).copy()
        signature = params.pop('signature', '')
        
        if not signature:
            return False
        
        data_copy = data.copy()
        data_copy['params'] = params
        data_json = json.dumps(data_copy, separators=(',', ':'), sort_keys=True)
        expected_signature = hmac.new(
            settings.PAYME_SECRET_KEY.encode('utf-8'),
            data_json.encode('utf-8'),
            hashlib.sha256
        ).hexdigest()
        
        return hmac.compare_digest(expected_signature, signature)
    
    @staticmethod
    def refund_payment(transaction_id, amount, *, payment_amount=None):
        """
        Cancel a paid/created Payme receipt via receipts.cancel.

        cards.refund is not part of the published Subscribe API.
        Partial refunds are not supported by receipts.cancel.
        """
        from decimal import Decimal

        from apps.payments.payme import call_subscribe_api

        try:
            if not transaction_id:
                return {'success': False, 'error': 'Payme receipt id is required'}

            if payment_amount is not None:
                refundable = Decimal(str(payment_amount))
                requested = Decimal(str(amount))
                if requested < refundable:
                    return {
                        'success': False,
                        'error': 'Payme receipts.cancel only supports full refund',
                    }

            rpc = call_subscribe_api(
                'receipts.cancel',
                {'id': str(transaction_id)},
            )
            if not rpc.get('success'):
                return {
                    'success': False,
                    'error': rpc.get('error') or 'Payme refund failed',
                    'data': rpc.get('data'),
                }
            return {'success': True, 'data': rpc.get('data')}
        except Exception:
            logger.exception('Payme refund failed', extra={'event': 'payme_refund_failed'})
            return {'success': False, 'error': 'Payment provider unavailable'}


class UzumPaymentService:
    @staticmethod
    def create_payment(amount, order_id=None):
        try:
            url = settings.UZUM_API_URL
            data = {
                'merchant_id': settings.UZUM_MERCHANT_ID,
                'amount': float(amount),
                'order_id': order_id,
            }
            headers = {
                'Authorization': f'Bearer {settings.UZUM_SECRET_KEY}',
            }
            response = requests.post(url, json=data, headers=headers, timeout=external_http_timeout())
            return response.json() if response.status_code == 200 else None
        except Exception:
            logger.exception('Uzum payment creation failed', extra={'event': 'uzum_create_failed'})
            return None

    @staticmethod
    def verify_signature(data):
        if not settings.UZUM_SECRET_KEY:
            return settings.DEBUG
        
        signed_data = data.copy()
        signature = signed_data.pop('signature', '')
        if not signature:
            return False
        
        sorted_data = sorted(signed_data.items())
        message = '&'.join([f"{key}={value}" for key, value in sorted_data])
        expected_signature = hmac.new(
            settings.UZUM_SECRET_KEY.encode('utf-8'),
            message.encode('utf-8'),
            hashlib.sha256
        ).hexdigest()
        
        return hmac.compare_digest(expected_signature.lower(), signature.lower())
    
    @staticmethod
    def refund_payment(transaction_id, amount):
        try:
            url = f"{settings.UZUM_API_URL}/refund"
            data = {
                'merchant_id': settings.UZUM_MERCHANT_ID,
                'transaction_id': transaction_id,
                'amount': float(amount),
            }
            headers = {
                'Authorization': f'Bearer {settings.UZUM_SECRET_KEY}',
            }
            response = requests.post(url, json=data, headers=headers, timeout=external_http_timeout())
            try:
                body = response.json()
            except ValueError:
                body = None
            if response.status_code != 200 or not isinstance(body, dict):
                return {'success': False, 'error': 'Refund failed', 'data': body}
            error = body.get('error')
            if error not in (None, '', False, 0, '0'):
                message = error.get('message') if isinstance(error, dict) else str(error)
                return {'success': False, 'error': message or 'Refund failed', 'data': body}
            if body.get('success') is False:
                return {'success': False, 'error': body.get('message') or 'Refund failed', 'data': body}
            return {'success': True, 'data': body}
        except Exception:
            logger.exception('Uzum refund failed', extra={'event': 'uzum_refund_failed'})
            return {'success': False, 'error': 'Payment provider unavailable'}
