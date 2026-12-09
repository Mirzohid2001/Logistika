from datetime import timedelta
from tempfile import TemporaryDirectory
from unittest.mock import AsyncMock, patch

from django.conf import settings
from django.core.cache import cache
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.chats.ws_auth import account_ws_group
from apps.payments.models import AccountBalance, Payment
from apps.users.account_deletion import deletion_receipt_digest, retry_account_deletion
from apps.users.models import AccountDeletionReceipt, AccountDeletionRequest, User


class AccountDeletionTests(TransactionTestCase):
    def setUp(self):
        cache.clear()
        media = self.enterContext(TemporaryDirectory(prefix='logivo-deletion-test-'))
        self.enterContext(override_settings(STORAGES={
            **settings.STORAGES,
            'default': {
                'BACKEND': 'django.core.files.storage.FileSystemStorage',
                'OPTIONS': {'location': media},
            },
        }))
        self.user = User.objects.create_user(
            phone='998901990001',
            first_name='Account',
            last_name='Test',
            email='review@example.test',
            telegram_id=12345001,
        )
        self.client = APIClient()
        self.refresh = RefreshToken.for_user(self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {self.refresh.access_token}')
        self.url = '/api/auth/delete-account/'

    def delete_account(self, **fields):
        return self.client.post(self.url, {'confirm': True, **fields}, format='json')

    def test_telegram_only_account_is_removed_with_photos_and_sessions(self):
        path = default_storage.save('documents/account/test.jpg', ContentFile(b'private'))
        self.user.document_photos = [path]
        self.user.save(update_fields=['document_photos'])

        with patch('apps.users.account_deletion.get_channel_layer') as get_layer:
            get_layer.return_value.group_send = AsyncMock()
            response = self.delete_account()

        get_layer.return_value.group_send.assert_awaited_once_with(
            account_ws_group(self.user.pk), {'type': 'account_deleted'},
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data, {'state': 'completed', 'account_removed': True, 'blockers': []})
        self.assertFalse(User.objects.filter(pk=self.user.pk).exists())
        self.assertFalse(default_storage.exists(path))
        self.assertEqual(self.client.get('/api/auth/me/').status_code, 401)
        refreshing = APIClient().post('/api/auth/refresh/', {'refresh': str(self.refresh)}, format='json')
        self.assertEqual(refreshing.status_code, 401)
        self.assertTrue(AccountDeletionRequest.objects.get().completed_at)

    def test_active_order_creates_a_pending_request(self):
        from apps.advertisements.models import Advertisement
        from apps.locations.models import City, Country
        from apps.orders.models import Order, OrderStatus

        country, _ = Country.objects.get_or_create(
            code='UZ', defaults={'name_ru': 'Узбекистан', 'name_en': 'Uzbekistan', 'name_uz': 'Uzbekistan'},
        )
        departure, _ = City.objects.get_or_create(
            country=country, name_ru='Ташкент', defaults={'name_en': 'Tashkent', 'name_uz': 'Toshkent'},
        )
        destination, _ = City.objects.get_or_create(
            country=country, name_ru='Самарканд', defaults={'name_en': 'Samarkand', 'name_uz': 'Samarqand'},
        )
        advertisement = Advertisement.objects.create(
            client=self.user, title_ru='Cargo', title_en='Cargo', title_uz='Cargo', weight=10,
            departure_city=departure, destination_city=destination,
            departure_address='Pickup point', destination_address='Delivery point',
        )
        order_status, _ = OrderStatus.objects.get_or_create(
            code='in_transit', defaults={'name_ru': 'В пути', 'name_en': 'In transit', 'name_uz': "Yo'lda"},
        )
        driver = User.objects.create_user(phone='998901990002', is_driver=True)
        order = Order.objects.create(client=self.user, driver=driver, advertisement=advertisement, status=order_status)

        response = self.delete_account()
        self.assertEqual(response.status_code, 202, response.data)
        self.assertFalse(response.data['account_removed'])
        self.assertEqual(response.data['blockers'], ['active_orders'])
        self.assertTrue(User.objects.get(pk=self.user.pk).is_active)
        self.assertTrue(Order.objects.filter(pk=order.pk).exists())
        self.assertEqual(self.delete_account().status_code, 202)
        self.assertEqual(AccountDeletionRequest.objects.count(), 1)

        completed_status, _ = OrderStatus.objects.get_or_create(
            code='completed', defaults={'name_ru': 'Готово', 'name_en': 'Completed', 'name_uz': 'Tugallandi'},
        )
        Order.objects.filter(pk=order.pk).update(status=completed_status)
        request = retry_account_deletion(AccountDeletionRequest.objects.get())
        self.assertIsNotNone(request.completed_at)
        self.assertFalse(User.objects.get(pk=self.user.pk).is_active)
        order.refresh_from_db()
        self.assertEqual(order.client_id, self.user.pk)
        advertisement.refresh_from_db()
        self.assertTrue(advertisement.is_closed)
        self.assertEqual(advertisement.title_en, 'Archived cargo')

    def test_password_confirmation_and_retained_financial_reference(self):
        self.user.set_password('local-delete-test-password')
        self.user.save(update_fields=['password'])
        payment = Payment.objects.create(
            user=self.user, amount=1200, currency='UZS', payment_method='mock', payment_status='completed',
        )

        missing_confirmation = self.client.post(self.url, {'confirm': False}, format='json')
        self.assertEqual(missing_confirmation.status_code, 400)
        incorrect = self.delete_account(password='wrong')
        self.assertEqual(incorrect.status_code, 400)
        self.assertFalse(AccountDeletionRequest.objects.exists())

        response = self.delete_account(password='local-delete-test-password')
        self.assertEqual(response.status_code, 200, response.data)
        former = User.objects.get(pk=self.user.pk)
        self.assertFalse(former.is_active)
        self.assertFalse(former.has_usable_password())
        self.assertIsNone(former.telegram_id)
        self.assertEqual(former.email, '')
        self.assertNotEqual(former.phone, self.user.phone)
        self.assertTrue(Payment.objects.filter(pk=payment.pk, user=former).exists())
        replacement = User.objects.create_user(phone=self.user.phone, telegram_id=12345001)
        self.assertNotEqual(replacement.pk, former.pk)

    def test_existing_funds_are_not_surrendered_by_requesting_deletion(self):
        balance = AccountBalance.objects.create(
            user=self.user, available=1200, balance_type=AccountBalance.TYPE_ORDER, currency='UZS',
        )

        response = self.delete_account()
        self.assertEqual(response.status_code, 202, response.data)
        self.assertEqual(response.data['blockers'], ['financial_activity'])
        self.assertEqual(self.client.get(self.url).data['state'], 'pending')
        self.assertEqual(AccountBalance.objects.get(pk=balance.pk).available, 1200)
        self.assertTrue(User.objects.get(pk=self.user.pk).is_active)

    def test_storage_cleanup_failure_is_pending_and_can_be_retried(self):
        path = default_storage.save('documents/account/test.jpg', ContentFile(b'private'))
        self.user.document_photos = [path]
        self.user.save(update_fields=['document_photos'])

        with patch('apps.users.account_deletion.default_storage.delete', side_effect=OSError):
            response = self.delete_account()

        self.assertEqual(response.status_code, 202, response.data)
        self.assertTrue(response.data['account_removed'])
        pending = AccountDeletionRequest.objects.get()
        self.assertEqual(pending.pending_files, [path])
        self.assertTrue(default_storage.exists(path))
        self.assertTrue(retry_account_deletion(pending).completed_at)
        self.assertFalse(default_storage.exists(path))



    def test_pending_receipts_confirm_completion_without_authentication(self):
        balance = AccountBalance.objects.create(
            user=self.user, available=1200, balance_type=AccountBalance.TYPE_ORDER, currency='UZS',
        )
        first = self.delete_account()
        second = self.delete_account()
        self.assertEqual(first.status_code, 202)
        self.assertEqual(first.headers['Cache-Control'], 'no-store')
        self.assertEqual(second.status_code, 202)
        first_receipt, second_receipt = first.data['receipt'], second.data['receipt']
        self.assertEqual(len(first_receipt), 43)
        self.assertNotEqual(first_receipt, second_receipt)
        self.assertTrue(AccountDeletionReceipt.objects.filter(digest=deletion_receipt_digest(first_receipt)).exists())
        self.assertFalse(AccountDeletionReceipt.objects.filter(digest=first_receipt).exists())

        signed_out = APIClient()
        status_url = '/api/auth/delete-account/status/'
        response = signed_out.post(status_url, {'receipt': first_receipt}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, {'state': 'pending'})
        self.assertEqual(response.headers['Cache-Control'], 'no-store')

        AccountBalance.objects.filter(pk=balance.pk).update(available=0)
        self.assertTrue(retry_account_deletion(AccountDeletionRequest.objects.get()).completed_at)
        self.assertFalse(User.objects.filter(pk=self.user.pk).exists())
        for receipt in (first_receipt, second_receipt):
            response = signed_out.post(status_url, {'receipt': receipt}, format='json')
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.data, {'state': 'completed'})

        AccountDeletionReceipt.objects.filter(digest=deletion_receipt_digest(first_receipt)).update(
            expires_at=timezone.now() - timedelta(seconds=1),
        )
        response = signed_out.post(status_url, {'receipt': first_receipt}, format='json')
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.data, {'code': 'deletion_receipt_unavailable'})

    def test_anonymous_receipt_guessing_is_throttled(self):
        signed_out = APIClient()
        status_url = '/api/auth/delete-account/status/'
        for _ in range(20):
            response = signed_out.post(status_url, {'receipt': 'a' * 43}, format='json')
            self.assertEqual(response.status_code, 404)
        response = signed_out.post(status_url, {'receipt': 'a' * 43}, format='json')
        self.assertEqual(response.status_code, 429)
