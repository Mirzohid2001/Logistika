"""P0-02: payout create must reserve wallet funds in one transaction."""

from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db import connection
from django.test import TestCase, TransactionTestCase, override_settings
from rest_framework.test import APIClient

from apps.payments.ledger import credit_available, ensure_wallet
from apps.payments.models import LedgerEntry
from apps.payments.payouts import (
    PayoutRequestError,
    cleanup_orphan_pending_payouts,
    create_driver_payout_request,
)
from apps.users.models import DriverPayoutRequest


User = get_user_model()


@override_settings(ORDER_PLATFORM_PAYMENTS_ENABLED=True, PAYMENTS_ALLOW_MOCK=True)
class DriverPayoutRequestTests(TestCase):
    def setUp(self):
        self.api = APIClient()
        self.driver = User.objects.create_user(
            phone='998908880001',
            password='pass12345',
            is_driver=True,
            is_verified=True,
        )
        ensure_wallet(self.driver)
        credit_available(
            self.driver,
            Decimal('100000'),
            entry_type=LedgerEntry.TYPE_ESCROW_RELEASE,
            idempotency_key='seed-payout-wallet-1',
            note='test seed',
        )

    def test_create_payout_reserves_wallet_in_one_transaction(self):
        self.api.force_authenticate(user=self.driver)
        response = self.api.post(
            '/api/auth/payout-requests/',
            {'amount': '10000', 'bank_details': '8600123412341234'},
            format='json',
        )
        self.assertEqual(response.status_code, 201, response.data)

        payout = DriverPayoutRequest.objects.get(pk=response.data['id'])
        wallet = ensure_wallet(self.driver)
        self.assertEqual(payout.status, DriverPayoutRequest.STATUS_PENDING)
        self.assertEqual(wallet.available, Decimal('90000'))
        self.assertTrue(
            LedgerEntry.objects.filter(
                payout_request=payout,
                entry_type=LedgerEntry.TYPE_PAYOUT_RESERVE,
                idempotency_key=f'payout_reserve:{payout.id}',
            ).exists()
        )

    def test_second_pending_payout_is_rejected(self):
        create_driver_payout_request(self.driver, Decimal('10000'), bank_details='card')
        with self.assertRaises(PayoutRequestError) as ctx:
            create_driver_payout_request(self.driver, Decimal('5000'), bank_details='card')
        self.assertEqual(ctx.exception.code, 'pending_exists')
        self.assertEqual(
            DriverPayoutRequest.objects.filter(
                user=self.driver,
                status=DriverPayoutRequest.STATUS_PENDING,
            ).count(),
            1,
        )

    def test_insufficient_balance_leaves_no_pending_row(self):
        with self.assertRaises(PayoutRequestError) as ctx:
            create_driver_payout_request(self.driver, Decimal('999999'), bank_details='card')
        self.assertEqual(ctx.exception.code, 'insufficient_balance')
        self.assertFalse(DriverPayoutRequest.objects.filter(user=self.driver).exists())
        self.assertEqual(ensure_wallet(self.driver).available, Decimal('100000'))

    def test_cleanup_rejects_orphan_pending_without_reserve(self):
        orphan = DriverPayoutRequest.objects.create(
            user=self.driver,
            amount=Decimal('10000'),
            bank_details='orphan',
            status=DriverPayoutRequest.STATUS_PENDING,
        )
        cleaned = cleanup_orphan_pending_payouts(user=self.driver)
        orphan.refresh_from_db()
        self.assertEqual(cleaned, 1)
        self.assertEqual(orphan.status, DriverPayoutRequest.STATUS_REJECTED)
        # After cleanup a new payout can be created.
        payout = create_driver_payout_request(self.driver, Decimal('10000'), bank_details='card')
        self.assertEqual(payout.status, DriverPayoutRequest.STATUS_PENDING)


@override_settings(ORDER_PLATFORM_PAYMENTS_ENABLED=True, PAYMENTS_ALLOW_MOCK=True)
class DriverPayoutRequestTransactionTests(TransactionTestCase):
    """
    Reproduce the production failure mode: select_for_update outside an
    enclosing TestCase transaction.
    """

    def setUp(self):
        self.api = APIClient()
        self.driver = User.objects.create_user(
            phone='998908880002',
            password='pass12345',
            is_driver=True,
            is_verified=True,
        )
        ensure_wallet(self.driver)
        credit_available(
            self.driver,
            Decimal('100000'),
            entry_type=LedgerEntry.TYPE_ESCROW_RELEASE,
            idempotency_key='seed-payout-wallet-tx',
            note='test seed',
        )

    def test_api_payout_works_without_testcase_outer_transaction(self):
        # Sanity: we are not inside an atomic block from TestCase.
        self.assertFalse(connection.in_atomic_block)

        self.api.force_authenticate(user=self.driver)
        response = self.api.post(
            '/api/auth/payout-requests/',
            {'amount': '10000', 'bank_details': '8600'},
            format='json',
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(ensure_wallet(self.driver).available, Decimal('90000'))
        self.assertEqual(
            DriverPayoutRequest.objects.filter(
                user=self.driver,
                status=DriverPayoutRequest.STATUS_PENDING,
            ).count(),
            1,
        )

    def test_failed_debit_does_not_leave_pending_request(self):
        self.assertFalse(connection.in_atomic_block)
        # Force a race-like failure after checks by draining wallet via direct credit reverse.
        # create_driver_payout_request should still be atomic for insufficient funds.
        with self.assertRaises(PayoutRequestError):
            create_driver_payout_request(self.driver, Decimal('150000'), bank_details='x')
        self.assertFalse(
            DriverPayoutRequest.objects.filter(user=self.driver).exists()
        )
