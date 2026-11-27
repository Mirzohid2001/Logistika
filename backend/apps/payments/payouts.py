"""Driver payout request creation with wallet locking."""

from __future__ import annotations

from decimal import Decimal

from django.db import transaction
from django.db.models import Exists, OuterRef

from apps.payments.ledger import debit_available, get_wallet, money, seed_legacy_wallet
from apps.payments.models import LedgerEntry
from apps.users.models import DriverPayoutRequest, User


class PayoutRequestError(ValueError):
    def __init__(self, message: str, *, code: str, available_balance: Decimal | None = None):
        super().__init__(message)
        self.code = code
        self.available_balance = available_balance


@transaction.atomic
def create_driver_payout_request(
    user: User,
    amount: Decimal,
    bank_details: str = '',
) -> DriverPayoutRequest:
    """
    Create a pending payout and reserve funds in one transaction.

    Locks the wallet row first so select_for_update never runs outside a
    transaction, and a failed debit cannot leave an orphan pending request.
    """
    amount = money(amount)
    if amount <= 0:
        raise PayoutRequestError('Summa 0 dan katta bo\'lishi kerak', code='invalid_amount')

    wallet = get_wallet(user, for_update=True)
    seed_legacy_wallet(user, wallet)
    wallet.refresh_from_db()

    pending_exists = (
        DriverPayoutRequest.objects.select_for_update()
        .filter(user=user, status=DriverPayoutRequest.STATUS_PENDING)
        .exists()
    )
    if pending_exists:
        raise PayoutRequestError(
            'Kutilayotgan so\'rov mavjud',
            code='pending_exists',
        )

    available = money(wallet.available)
    if amount > available:
        raise PayoutRequestError(
            'Mavjud balans yetarli emas',
            code='insufficient_balance',
            available_balance=available,
        )

    payout = DriverPayoutRequest.objects.create(
        user=user,
        amount=amount,
        bank_details=(bank_details or '').strip(),
        status=DriverPayoutRequest.STATUS_PENDING,
    )
    debit_available(
        user,
        amount,
        entry_type=LedgerEntry.TYPE_PAYOUT_RESERVE,
        idempotency_key=f'payout_reserve:{payout.id}',
        note=f'Payout request #{payout.id}',
        payout_request=payout,
    )
    return payout


@transaction.atomic
def cleanup_orphan_pending_payouts(*, user: User | None = None) -> int:
    """
    Reject pending payouts that have no reserve ledger entry.

    Useful after the historical bug that created pending rows then 500'd
    before debiting the wallet.
    """
    reserve_exists = LedgerEntry.objects.filter(
        payout_request_id=OuterRef('pk'),
        entry_type=LedgerEntry.TYPE_PAYOUT_RESERVE,
    )
    qs = DriverPayoutRequest.objects.filter(
        status=DriverPayoutRequest.STATUS_PENDING,
    ).annotate(
        has_reserve=Exists(reserve_exists),
    ).filter(
        has_reserve=False,
    )
    if user is not None:
        qs = qs.filter(user=user)

    count = 0
    for payout in qs.select_for_update().order_by('id'):
        payout.status = DriverPayoutRequest.STATUS_REJECTED
        note = 'Auto-rejected: pending request had no wallet reserve (P0-02 repair).'
        payout.admin_note = f'{payout.admin_note}\n{note}'.strip() if payout.admin_note else note
        payout.save(update_fields=['status', 'admin_note', 'updated_at'])
        count += 1
    return count
