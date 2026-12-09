from io import BytesIO
import tempfile
from unittest.mock import patch

from django.conf import settings
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from PIL import Image
from rest_framework.test import APIClient

from apps.notifications.models import Notification
from apps.users.models import User
from apps.users.verification import mark_driver_verification_pending
from apps.vehicles.models import Vehicle


class DriverVerificationOnboardingTests(TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.media_directory = tempfile.TemporaryDirectory(prefix='logistika-test-media-')
        cls.media_override = override_settings(STORAGES={
            **settings.STORAGES,
            'default': {
                'BACKEND': 'django.core.files.storage.FileSystemStorage',
                'OPTIONS': {'location': cls.media_directory.name},
            },
        })
        cls.media_override.enable()

    @classmethod
    def tearDownClass(cls):
        cls.media_override.disable()
        cls.media_directory.cleanup()
        super().tearDownClass()

    def setUp(self):
        self.driver = User.objects.create_user(
            phone='998901100099',
            password='pass12345',
            first_name='Driver',
            last_name='Test',
            is_driver=True,
        )
        self.admin = User.objects.create_user(
            phone='998901100088',
            password='pass12345',
            first_name='Admin',
            last_name='User',
            is_staff=True,
        )
        self.client = APIClient()

    def _photo(self, filename, image_format):
        image_bytes = BytesIO()
        Image.new('RGB', (8, 8), color='white').save(image_bytes, format=image_format)
        return SimpleUploadedFile(
            filename, image_bytes.getvalue(), content_type=f'image/{image_format.lower()}',
        )

    def _upload(self, photos, *, language='ru'):
        self.client.force_authenticate(user=self.driver)
        return self.client.post(
            '/api/auth/upload-documents/',
            {'document_photos': photos},
            format='multipart',
            HTTP_ACCEPT_LANGUAGE=language,
        )

    @override_settings(FILE_UPLOAD_MAX_MEMORY_SIZE=1)
    @patch('apps.notifications.services.deliver_push_queue_item', return_value=True)
    def test_upload_documents_sets_pending_and_notifies_reviewers(self, _mock_push):
        with self.captureOnCommitCallbacks(execute=True):
            response = self._upload([self._photo('passport.jpg', 'JPEG'), self._photo('license.png', 'PNG')])

        self.assertEqual(response.status_code, 200, response.data)
        self.driver.refresh_from_db()
        self.assertEqual(self.driver.verification_status, 'pending')
        self.assertFalse(self.driver.is_verified)
        documents = self.driver.document_photos
        self.assertEqual(len(documents), 2)
        self.assertEqual(response.data['verification_status'], 'pending')
        self.assertNotIn('document_photos', response.data)
        self.assertTrue(documents[0].endswith('.jpg'))
        self.assertTrue(documents[1].endswith('.png'))
        for path, image_format in zip(documents, ('JPEG', 'PNG')):
            with default_storage.open(path) as stored_file, Image.open(stored_file) as image:
                self.assertEqual(image.format, image_format)
        self.assertTrue(Notification.objects.filter(
            user=self.admin,
            notification_type='driver_verification_pending',
        ).exists())

    def test_storage_failure_removes_saved_and_partial_files(self):
        saved_paths = []
        save_to_storage = default_storage.save

        def save_then_fail(name, photo):
            saved = save_to_storage(name, photo)
            saved_paths.append(saved)
            if len(saved_paths) == 2:
                raise OSError('test storage failure after writing')
            return saved

        with patch('apps.users.views.default_storage.save', side_effect=save_then_fail):
            response = self._upload([self._photo('passport.jpg', 'JPEG'), self._photo('license.png', 'PNG')])

        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.data['code'], 'document_storage_unavailable')
        self.assertIn('не удалось сохранить', response.data['error'])
        self.assertEqual(len(saved_paths), 2)
        self.assertFalse(any(default_storage.exists(path) for path in saved_paths))
        self.driver.refresh_from_db()
        self.assertEqual(self.driver.document_photos, [])
        self.assertFalse(Notification.objects.filter(notification_type='driver_verification_pending').exists())

    @patch('apps.notifications.services.deliver_push_queue_item', return_value=True)
    def test_rejected_photo_set_at_account_limit_can_be_replaced(self, _mock_push):
        old_paths = [
            default_storage.save(
                f'documents/{self.driver.pk}/rejected-{index}.jpg', self._photo('previous.jpg', 'JPEG'),
            )
            for index in range(9)
        ]
        legacy_url = 'https://example.test/legacy-document.jpg'
        self.driver.document_photos = [*old_paths, legacy_url]
        self.driver.verification_status = 'rejected'
        self.driver.save(update_fields=['document_photos', 'verification_status'])

        with (
            patch('apps.users.views.default_storage.delete', wraps=default_storage.delete) as delete,
            self.captureOnCommitCallbacks(execute=True),
        ):
            response = self._upload([self._photo('passport.jpg', 'JPEG'), self._photo('license.png', 'PNG')])
            self.assertEqual(response.status_code, 200, response.data)
            self.assertTrue(all(default_storage.exists(path) for path in old_paths))

        self.driver.refresh_from_db()
        self.assertEqual(self.driver.verification_status, 'pending')
        self.assertEqual(len(self.driver.document_photos), 2)
        self.assertTrue(all(default_storage.exists(path) for path in self.driver.document_photos))
        self.assertFalse(any(default_storage.exists(path) for path in old_paths))
        self.assertEqual([call.args[0] for call in delete.call_args_list], old_paths)
        self.assertNotIn('document_photos', response.data)

    def test_failed_replacement_keeps_previous_photos_and_rejected_status(self):
        old_path = default_storage.save(
            f'documents/{self.driver.pk}/rejected.jpg', self._photo('previous.jpg', 'JPEG'),
        )
        self.driver.document_photos = [old_path]
        self.driver.verification_status = 'rejected'
        self.driver.save(update_fields=['document_photos', 'verification_status'])

        with (
            patch('apps.users.views.default_storage.save', side_effect=OSError('temporary storage failure')),
            self.captureOnCommitCallbacks(execute=True),
        ):
            response = self._upload([self._photo('passport.jpg', 'JPEG')])

        self.assertEqual(response.status_code, 503)
        self.driver.refresh_from_db()
        self.assertEqual(self.driver.document_photos, [old_path])
        self.assertEqual(self.driver.verification_status, 'rejected')
        self.assertTrue(default_storage.exists(old_path))

    def test_database_failure_rolls_back_driver_and_removes_uploaded_file(self):
        from django.db import DatabaseError

        saved_paths = []
        save_to_storage = default_storage.save

        def remember_path(name, photo):
            saved = save_to_storage(name, photo)
            saved_paths.append(saved)
            return saved

        def update_then_fail(driver, **kwargs):
            mark_driver_verification_pending(driver, **kwargs)
            raise DatabaseError('test failure while saving verification')

        self.driver.document_photos = ['previous.jpg']
        self.driver.verification_status = 'approved'
        self.driver.is_verified = True
        self.driver.save(update_fields=['document_photos', 'verification_status', 'is_verified'])

        with (
            patch('apps.users.views.default_storage.save', side_effect=remember_path),
            patch('apps.users.verification.mark_driver_verification_pending', side_effect=update_then_fail),
        ):
            response = self._upload([self._photo('passport.jpg', 'JPEG')])

        self.assertEqual(response.status_code, 500)
        self.assertEqual(len(saved_paths), 1)
        self.assertFalse(default_storage.exists(saved_paths[0]))
        self.driver.refresh_from_db()
        self.assertEqual(self.driver.document_photos, ['previous.jpg'])
        self.assertEqual(self.driver.verification_status, 'approved')
        self.assertTrue(self.driver.is_verified)

    @patch('apps.users.views.default_storage.save')
    def test_invalid_image_rejects_batch_before_any_storage_write(self, mock_save):
        broken = SimpleUploadedFile('license.jpg', b'broken image', content_type='image/jpeg')
        response = self._upload([self._photo('passport.jpg', 'JPEG'), broken], language='en')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['code'], 'document_image_invalid')
        self.assertIn('corrupt', response.data['error'])
        mock_save.assert_not_called()
        self.driver.refresh_from_db()
        self.assertEqual(self.driver.document_photos, [])

    @patch('apps.notifications.services.deliver_push_queue_item', return_value=True)
    def test_vehicle_create_sets_pending_and_notifies_reviewers(self, _mock_push):
        self.client.force_authenticate(user=self.driver)
        response = self.client.post(
            '/api/users/vehicles/',
            {
                'make': 'MAN',
                'model': 'TGX',
                'number': '01A111AA',
                'cargo_volume': '80.00',
                'load_capacity': '20000.00',
            },
            format='json',
        )
        self.assertEqual(response.status_code, 201)
        vehicle = Vehicle.objects.get(number='01A111AA')
        self.assertEqual(vehicle.verification_status, 'pending')
        self.assertFalse(vehicle.is_verified)
        self.assertTrue(Notification.objects.filter(
            user=self.admin,
            notification_type='vehicle_verification_pending',
        ).exists())

    @patch('apps.notifications.services.deliver_push_queue_item', return_value=True)
    def test_driver_document_create_sets_pending_and_notifies_reviewers(self, _mock_push):
        self.client.force_authenticate(user=self.driver)
        response = self.client.post(
            '/api/auth/driver-documents/',
            {
                'document_type': 'driver_license',
                'document_number': 'DL-999',
                'expires_at': '2030-12-31',
            },
            format='json',
        )
        self.assertEqual(response.status_code, 201)
        self.driver.refresh_from_db()
        self.assertEqual(self.driver.verification_status, 'pending')
        self.assertTrue(Notification.objects.filter(
            user=self.admin,
            notification_type='driver_verification_pending',
        ).exists())

    @patch('apps.notifications.services.deliver_push_queue_item', return_value=True)
    def test_admin_approve_notifies_driver(self, _mock_push):
        self.driver.verification_status = 'pending'
        self.driver.save(update_fields=['verification_status'])
        from apps.users.verification import notify_driver_verification_decision
        notify_driver_verification_decision(self.driver, approved=True)
        self.assertTrue(Notification.objects.filter(
            user=self.driver,
            notification_type='driver_verification_approved',
        ).exists())

    @patch('apps.notifications.services.deliver_push_queue_item', return_value=True)
    def test_admin_reject_notifies_driver(self, _mock_push):
        self.driver.verification_status = 'pending'
        self.driver.save(update_fields=['verification_status'])
        from apps.users.verification import notify_driver_verification_decision
        notify_driver_verification_decision(self.driver, approved=False)
        self.assertTrue(Notification.objects.filter(
            user=self.driver,
            notification_type='driver_verification_rejected',
        ).exists())
