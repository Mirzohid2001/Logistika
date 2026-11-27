"""P1-09: posted finance records are admin-readonly; corrections are audited."""

from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.urls import reverse

from apps.payments.balances import admin_adjust_account_balance, get_balance
from apps.payments.ledger import admin_adjust_wallet, ensure_wallet
from apps.payments.models import (
    AccountBalance,
    BalanceEntry,
    LedgerEntry,
    Payment,
    Wallet,
)


User = get_user_model()


class AdminFinanceReadonlyTests(TestCase):
    def setUp(self):
        self.client = Client()
        self.admin = User.objects.create_superuser(
            phone='998901230000',
            password='pass12345',
        )
        self.user = User.objects.create_user(
            phone='998901230001',
            password='pass12345',
            is_driver=True,
            is_verified=True,
        )
        self.client.force_login(self.admin)

        self.balance = get_balance(self.user, AccountBalance.TYPE_COMMISSION)
        self.balance.available = Decimal('100.00')
        self.balance.save(update_fields=['available', 'updated_at'])

        self.wallet = ensure_wallet(self.user)
        self.wallet.available = Decimal('50000.00')
        self.wallet.save(update_fields=['available', 'updated_at'])

        self.payment = Payment.objects.create(
            user=self.user,
            amount=Decimal('1000.00'),
            currency='UZS',
            payment_method='mock',
            payment_status='pending',
            transaction_id='p1-09-readonly-1',
        )
        self.ledger = LedgerEntry.objects.create(
            wallet=self.wallet,
            user=self.user,
            entry_type=LedgerEntry.TYPE_LEGACY_SEED,
            amount=Decimal('1.00'),
            available_delta=Decimal('0.00'),
            held_delta=Decimal('0.00'),
            idempotency_key='p1-09-ledger-seed',
            note='fixture',
        )

    def test_payment_change_form_is_readonly(self):
        url = reverse('admin:payments_payment_change', args=[self.payment.pk])
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'payment_status')
        # Submitted edits must not stick — fields are readonly.
        response = self.client.post(
            url,
            {
                'user': self.user.pk,
                'amount': '999999.00',
                'currency': 'UZS',
                'payment_method': 'mock',
                'payment_status': 'completed',
                'transaction_id': self.payment.transaction_id,
                'gateway_response': '{}',
            },
        )
        self.payment.refresh_from_db()
        self.assertEqual(self.payment.payment_status, 'pending')
        self.assertEqual(self.payment.amount, Decimal('1000.00'))

    def test_wallet_and_ledger_reject_direct_post_edits(self):
        wallet_url = reverse('admin:payments_wallet_change', args=[self.wallet.pk])
        self.client.post(
            wallet_url,
            {
                'user': self.user.pk,
                'available': '1.00',
                'held': '0.00',
                'legacy_seeded': 'on',
            },
        )
        self.wallet.refresh_from_db()
        self.assertEqual(self.wallet.available, Decimal('50000.00'))

        ledger_url = reverse('admin:payments_ledgerentry_change', args=[self.ledger.pk])
        self.client.post(
            ledger_url,
            {
                'wallet': self.wallet.pk,
                'user': self.user.pk,
                'entry_type': LedgerEntry.TYPE_REFUND,
                'amount': '999.00',
                'available_delta': '999.00',
                'held_delta': '0.00',
                'idempotency_key': self.ledger.idempotency_key,
                'note': 'tampered',
                'metadata': '{}',
            },
        )
        self.ledger.refresh_from_db()
        self.assertEqual(self.ledger.amount, Decimal('1.00'))
        self.assertEqual(self.ledger.entry_type, LedgerEntry.TYPE_LEGACY_SEED)

    def test_payment_finalize_action_settles_via_helper(self):
        url = reverse('admin:payments_payment_changelist')
        response = self.client.post(
            url,
            {
                'action': 'finalize_selected_payments',
                '_selected_action': [str(self.payment.pk)],
            },
        )
        self.assertEqual(response.status_code, 302)
        self.payment.refresh_from_db()
        self.assertEqual(self.payment.payment_status, 'completed')
        self.assertIsNotNone(self.payment.paid_at)

    def test_account_balance_adjust_view_writes_audit_entry(self):
        url = reverse('admin:payments_accountbalance_adjust', args=[self.balance.pk])
        response = self.client.post(
            url,
            {
                'available_delta': '25.50',
                'reason': 'Manual correction for P1-09',
                'related_entry_id': '',
                'related_payment_id': '',
                'related_order_id': '',
            },
        )
        self.assertEqual(response.status_code, 302, response.content)
        self.balance.refresh_from_db()
        self.assertEqual(self.balance.available, Decimal('125.50'))
        entry = BalanceEntry.objects.filter(
            balance=self.balance,
            entry_type=BalanceEntry.TYPE_ADMIN_ADJUSTMENT,
        ).latest('id')
        self.assertEqual(entry.available_delta, Decimal('25.50'))
        self.assertEqual(entry.metadata.get('actor_id'), self.admin.id)
        self.assertIn('Manual correction', entry.note)

    def test_wallet_adjust_view_writes_ledger_entry(self):
        url = reverse('admin:payments_wallet_adjust', args=[self.wallet.pk])
        response = self.client.post(
            url,
            {
                'available_delta': '-1000.00',
                'reason': 'Clawback duplicate payout',
                'related_entry_id': str(self.ledger.pk),
                'related_payment_id': '',
                'related_order_id': '',
            },
        )
        self.assertEqual(response.status_code, 302, response.content)
        self.wallet.refresh_from_db()
        self.assertEqual(self.wallet.available, Decimal('49000.00'))
        entry = LedgerEntry.objects.filter(
            user=self.user,
            entry_type=LedgerEntry.TYPE_ADMIN_ADJUSTMENT,
        ).latest('id')
        self.assertEqual(entry.available_delta, Decimal('-1000.00'))
        self.assertEqual(entry.metadata.get('related_entry_id'), self.ledger.pk)

    def test_helpers_require_reason_and_actor(self):
        with self.assertRaises(ValueError):
            admin_adjust_account_balance(
                user=self.user,
                balance_type=AccountBalance.TYPE_COMMISSION,
                available_delta=Decimal('1.00'),
                actor=self.admin,
                reason='x',
            )
        with self.assertRaises(ValueError):
            admin_adjust_wallet(
                self.user,
                Decimal('1.00'),
                actor=None,
                reason='Valid reason text',
            )
