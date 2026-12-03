"""Shared test helpers for the prepaid-balance flow.

Since prepaid balances became mandatory (``PREPAID_BALANCES_ENFORCED``),
publishing an advertisement, accepting it and re-opening it after a cancelled
order all reserve money from the client's ``order`` balance and fixed
commissions from the client's / driver's ``commission`` balance. Tests that
exercise those flows must fund the participants first, exactly like a real
user would by topping up.
"""

from decimal import Decimal

from django.utils import timezone

from apps.payments.balances import balance_base_currency, credit_balance_from_payment
from apps.payments.models import AccountBalance, Payment


# Generous defaults: large enough for any order/commission used in the tests,
# so a test only has to state *who* is funded, not compute exact amounts.
DEFAULT_ORDER_TOP_UP = Decimal('100000000')  # UZS
DEFAULT_COMMISSION_TOP_UP = Decimal('1000')  # USD


def top_up_balance(user, balance_type, amount):
    """Credit ``amount`` (in the balance's base currency) via a completed top-up payment."""
    currency = balance_base_currency(balance_type)
    payment = Payment.objects.create(
        user=user,
        amount=amount,
        currency=currency,
        payment_method='mock',
        payment_status='completed',
        paid_at=timezone.now(),
        gateway_response={
            'purpose': 'balance_top_up',
            'balance_type': balance_type,
            'balance_amount': str(amount),
            'balance_currency': currency,
        },
    )
    return credit_balance_from_payment(payment)


def fund_client(user, *, order_amount=DEFAULT_ORDER_TOP_UP, commission_amount=DEFAULT_COMMISSION_TOP_UP):
    """Fund a client's order (transport) balance and commission balance."""
    top_up_balance(user, AccountBalance.TYPE_ORDER, order_amount)
    top_up_balance(user, AccountBalance.TYPE_COMMISSION, commission_amount)


def fund_driver(user, *, commission_amount=DEFAULT_COMMISSION_TOP_UP):
    """Fund a driver's commission balance (drivers pay a fixed fee on assignment)."""
    top_up_balance(user, AccountBalance.TYPE_COMMISSION, commission_amount)


def mute_outbound_sms(testcase):
    """Stop direct-accept flows from calling the real Eskiz SMS API in tests.

    ``AdvertisementAcceptView`` sends an SMS to the client synchronously; without
    this the test would attempt a real HTTPS request to notify.eskiz.uz.
    Returns the mock so a test can assert on it.
    """
    from unittest import mock

    patcher = mock.patch('apps.common.services.send_notification_sms', return_value=True)
    sms = patcher.start()
    testcase.addCleanup(patcher.stop)
    return sms
