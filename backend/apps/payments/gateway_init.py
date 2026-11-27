from __future__ import annotations

from typing import Any

from django.db import transaction

from apps.common.exceptions import ExternalServiceError, PaymentError

from .models import Payment, PaymentHistory
from .services import ClickPaymentService, PaymePaymentService, UzumPaymentService


def _click_accepted(result: Any) -> bool:
    if not isinstance(result, dict):
        return False
    error = result.get('error')
    # Click invoice APIs use error=0 on success.
    return error in (None, 0, '0', '', False)


def _uzum_accepted(result: Any) -> bool:
    if not isinstance(result, dict):
        return False
    if result.get('success') is False:
        return False
    error = result.get('error')
    if error not in (None, '', False, 0, '0'):
        return False
    return True


def _payme_accepted(result: Any) -> bool:
    return isinstance(result, dict) and result.get('success') is True


def gateway_result_accepted(payment_method: str, result: Any) -> bool:
    if payment_method == 'click':
        return _click_accepted(result)
    if payment_method == 'payme':
        return _payme_accepted(result)
    if payment_method == 'uzum':
        return _uzum_accepted(result)
    return False


def extract_transaction_id(payment_method: str, result: dict, payment: Payment) -> str:
    if payment_method == 'payme':
        return str(
            result.get('transaction_id')
            or result.get('receipt_id')
            or result.get('id')
            or payment.id
        )
    return str(
        result.get('transaction_id')
        or result.get('invoice_id')
        or result.get('id')
        or payment.id
    )


def initiate_gateway_payment(payment: Payment, *, order_id=None) -> dict:
    """Call external gateway and persist processing state on the payment."""
    payment_method = payment.payment_method
    amount = payment.amount

    if payment_method == 'click':
        result = ClickPaymentService.create_payment(amount, payment.id, order_id=order_id)
    elif payment_method == 'payme':
        result = PaymePaymentService.create_payment(
            amount,
            order_id=order_id,
            payment_id=payment.id,
        )
    elif payment_method == 'uzum':
        result = UzumPaymentService.create_payment(amount, order_id or payment.id)
    else:
        raise PaymentError(detail='Noto\'g\'ri to\'lov usuli')

    if not gateway_result_accepted(payment_method, result):
        error_detail = None
        if isinstance(result, dict):
            error_detail = result.get('error') or result.get('message')
        with transaction.atomic():
            locked = Payment.objects.select_for_update(of=('self',)).get(pk=payment.pk)
            previous = locked.payment_status
            locked.payment_status = 'failed'
            if isinstance(result, dict):
                existing = locked.gateway_response if isinstance(locked.gateway_response, dict) else {}
                locked.gateway_response = {**existing, **result}
            locked.save(update_fields=['payment_status', 'gateway_response', 'updated_at'])
            PaymentHistory.objects.create(
                payment=locked,
                status=previous,
                status_new='failed',
                gateway_response=locked.gateway_response if isinstance(locked.gateway_response, dict) else {},
            )
        raise ExternalServiceError(
            detail=str(error_detail) if error_detail else 'To\'lov gateway javob bermadi'
        )

    assert isinstance(result, dict)
    with transaction.atomic():
        locked = Payment.objects.select_for_update(of=('self',)).get(pk=payment.pk)
        previous = locked.payment_status
        existing = locked.gateway_response if isinstance(locked.gateway_response, dict) else {}
        locked.gateway_response = {**existing, **result}
        locked.transaction_id = extract_transaction_id(payment_method, result, locked)
        locked.payment_status = 'processing'
        locked.save(update_fields=['gateway_response', 'transaction_id', 'payment_status', 'updated_at'])
        PaymentHistory.objects.create(
            payment=locked,
            status=previous,
            status_new='processing',
            gateway_response=locked.gateway_response,
        )
        payment.gateway_response = locked.gateway_response
        payment.transaction_id = locked.transaction_id
        payment.payment_status = locked.payment_status
        return locked.gateway_response
