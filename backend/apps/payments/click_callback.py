"""CLICK Shop API Prepare (action=0) / Complete (action=1) handling."""

from __future__ import annotations

import hashlib
import hmac
import logging
from decimal import Decimal, InvalidOperation

from django.conf import settings
from django.utils import timezone

from apps.payments.models import Payment, PaymentHistory
from apps.payments.order_payment import finalize_completed_payment, lock_order_for_payment

logger = logging.getLogger(__name__)

CLICK_ACTION_PREPARE = 0
CLICK_ACTION_COMPLETE = 1


def as_int(value) -> int | None:
    if value is None or value == '':
        return None
    try:
        return int(str(value).strip())
    except (TypeError, ValueError):
        return None


def click_error(code: int, note: str, *, extra: dict | None = None) -> dict:
    payload = {'error': code, 'error_note': note}
    if extra:
        payload.update(extra)
    return payload


def verify_click_signature(callback_data: dict) -> bool:
    """Verify MD5 sign_string. Complete includes merchant_prepare_id."""
    if not settings.CLICK_SECRET_KEY:
        return bool(settings.DEBUG)

    click_trans_id = str(callback_data.get('click_trans_id', ''))
    service_id = str(callback_data.get('service_id', ''))
    secret_key = str(settings.CLICK_SECRET_KEY)
    merchant_trans_id = str(callback_data.get('merchant_trans_id', ''))
    amount = str(callback_data.get('amount', ''))
    action = str(callback_data.get('action', ''))
    sign_time = str(callback_data.get('sign_time', ''))
    sign_string = str(callback_data.get('sign_string', ''))

    action_code = as_int(action)
    if action_code == CLICK_ACTION_COMPLETE:
        merchant_prepare_id = str(callback_data.get('merchant_prepare_id', ''))
        sign_data = (
            f'{click_trans_id}{service_id}{secret_key}{merchant_trans_id}'
            f'{merchant_prepare_id}{amount}{action}{sign_time}'
        )
    else:
        sign_data = (
            f'{click_trans_id}{service_id}{secret_key}{merchant_trans_id}'
            f'{amount}{action}{sign_time}'
        )

    expected = hashlib.md5(sign_data.encode('utf-8')).hexdigest()
    return hmac.compare_digest(expected.lower(), sign_string.lower())


def _amount_matches(payment: Payment, raw_amount) -> bool:
    try:
        incoming = Decimal(str(raw_amount))
    except (InvalidOperation, TypeError, ValueError):
        return False
    return abs(incoming - Decimal(str(payment.amount))) <= Decimal('0.01')


def _merge_gateway(payment: Payment, callback_data: dict) -> None:
    existing = payment.gateway_response if isinstance(payment.gateway_response, dict) else {}
    payment.gateway_response = {
        **existing,
        **callback_data,
        'click_stage': (
            'complete' if as_int(callback_data.get('action')) == CLICK_ACTION_COMPLETE else 'prepare'
        ),
    }


def handle_click_callback(request, payment: Payment, callback_data: dict) -> dict:
    """
    Process a CLICK Shop API callback.

    Prepare (action=0) only acknowledges the payment and must NOT credit funds.
    Complete (action=1) with error=0 is the only stage that finalizes payment.
    """
    from apps.payments.services import PaymentSecurityService

    client_ip = PaymentSecurityService.get_client_ip(request)
    if settings.CLICK_ALLOWED_IPS and not PaymentSecurityService.check_ip_whitelist(
        client_ip, settings.CLICK_ALLOWED_IPS
    ):
        return click_error(-1, 'IP address not allowed')

    if not verify_click_signature(callback_data):
        return click_error(-1, 'SIGN CHECK FAILED!')

    merchant_trans_id = str(callback_data.get('merchant_trans_id', ''))
    if str(payment.id) != merchant_trans_id:
        return click_error(-5, 'Payment does not exist')

    if not _amount_matches(payment, callback_data.get('amount')):
        return click_error(-2, 'Incorrect parameter amount')

    action = as_int(callback_data.get('action'))
    error_code = as_int(callback_data.get('error'))
    if error_code is None:
        error_code = 0

    click_trans_id = str(callback_data.get('click_trans_id', ''))
    old_status = payment.payment_status

    if action == CLICK_ACTION_PREPARE:
        if payment.payment_status == 'completed':
            return click_error(
                -4,
                'Already paid',
                extra={
                    'click_trans_id': click_trans_id,
                    'merchant_trans_id': merchant_trans_id,
                    'merchant_prepare_id': payment.id,
                },
            )

        _merge_gateway(payment, callback_data)
        if not payment.transaction_id and click_trans_id:
            payment.transaction_id = click_trans_id
        if payment.payment_status == 'pending':
            payment.payment_status = 'processing'
        payment.save()
        if payment.payment_status != old_status:
            PaymentHistory.objects.create(
                payment=payment,
                status=old_status,
                status_new=payment.payment_status,
                gateway_response=payment.gateway_response,
            )

        logger.info(
            'CLICK prepare acknowledged',
            extra={'event': 'click_prepare', 'payment_id': payment.id},
        )
        return {
            'click_trans_id': click_trans_id,
            'merchant_trans_id': merchant_trans_id,
            'merchant_prepare_id': payment.id,
            'error': 0,
            'error_note': 'Success',
        }

    if action == CLICK_ACTION_COMPLETE:
        prepare_id = str(callback_data.get('merchant_prepare_id', ''))
        if prepare_id and prepare_id != str(payment.id):
            return click_error(-6, 'Transaction does not exist')

        if payment.payment_status == 'completed':
            return click_error(
                -4,
                'Already paid',
                extra={
                    'click_trans_id': click_trans_id,
                    'merchant_trans_id': merchant_trans_id,
                    'merchant_confirm_id': payment.id,
                },
            )

        if error_code < 0:
            _merge_gateway(payment, callback_data)
            payment.payment_status = 'failed'
            payment.save()
            PaymentHistory.objects.create(
                payment=payment,
                status=old_status,
                status_new='failed',
                gateway_response=payment.gateway_response,
            )
            return click_error(
                -9,
                callback_data.get('error_note') or 'Transaction cancelled',
                extra={
                    'click_trans_id': click_trans_id,
                    'merchant_trans_id': merchant_trans_id,
                },
            )

        _merge_gateway(payment, callback_data)
        if click_trans_id:
            payment.transaction_id = payment.transaction_id or click_trans_id
        payment.payment_status = 'completed'
        payment.paid_at = timezone.now()
        payment.save()
        PaymentHistory.objects.create(
            payment=payment,
            status=old_status,
            status_new='completed',
            gateway_response=payment.gateway_response,
        )
        if payment.order_id:
            lock_order_for_payment(payment.order_id)
        finalize_completed_payment(payment)

        logger.info(
            'CLICK complete finalized payment',
            extra={'event': 'click_complete', 'payment_id': payment.id},
        )
        return {
            'click_trans_id': click_trans_id,
            'merchant_trans_id': merchant_trans_id,
            'merchant_confirm_id': payment.id,
            'error': 0,
            'error_note': 'Success',
        }

    return click_error(-3, 'Action not found')
