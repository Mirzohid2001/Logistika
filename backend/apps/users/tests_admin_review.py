import tempfile
from io import BytesIO
from unittest.mock import patch

from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.urls import reverse
from PIL import Image
from rest_framework.test import APIClient

from apps.notifications.models import Notification
from apps.users.models import User
from apps.vehicles.models import Vehicle


def _jpeg() -> bytes:
    buf = BytesIO()
    Image.new('RGB', (8, 8), color='white').save(buf, format='JPEG')
    return buf.getvalue()


@patch('apps.notifications.services.deliver_push_queue_item', return_value=True)
class AdminDocumentReviewTests(TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.media_directory = tempfile.TemporaryDirectory(prefix='logistika-test-media-')
        cls.media_override = override_settings(MEDIA_ROOT=cls.media_directory.name)
        cls.media_override.enable()

    @classmethod
    def tearDownClass(cls):
        cls.media_override.disable()
        cls.media_directory.cleanup()
        super().tearDownClass()

    def setUp(self):
        self.admin = User.objects.create_superuser(phone='998901200001', password='pass12345')
        doc_path = default_storage.save('documents/test/passport.jpg', ContentFile(_jpeg()))
        self.driver = User.objects.create_user(
            phone='998901200002',
            password='pass12345',
            first_name='Ali',
            is_driver=True,
            document_photos=[doc_path],
            verification_status='pending',
        )
        vehicle_doc = default_storage.save('vehicles/documents/test/tech.jpg', ContentFile(_jpeg()))
        self.vehicle = Vehicle.objects.create(
            user=self.driver,
            make='MAN',
            model='TGX',
            number='01A001AA',
            cargo_volume=80,
            load_capacity=20000,
            document_photos=[vehicle_doc],
            verification_status='pending',
        )
        self.client.force_login(self.admin)

    # ---- drivers ----

    def test_pending_filter_lists_driver_with_badge(self, _push):
        url = reverse('admin:users_user_changelist') + '?verification_status__exact=pending'
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, '998901200002')
        self.assertContains(response, 'На проверке')

    def test_change_page_shows_photos_vehicles_and_buttons(self, _push):
        response = self.client.get(reverse('admin:users_user_change', args=[self.driver.pk]))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, reverse('admin:users_user_document', args=[self.driver.pk, 0]))
        self.assertContains(response, reverse('admin:users_user_verification_approve', args=[self.driver.pk]))
        self.assertContains(response, '01A001AA')
        self.assertContains(response, 'name="reject_reason"')

    def test_document_view_streams_file_privately(self, _push):
        response = self.client.get(reverse('admin:users_user_document', args=[self.driver.pk, 0]))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Content-Type'], 'image/jpeg')
        self.assertIn('no-store', response['Cache-Control'])
        self.assertIn('private', response['Cache-Control'])
        self.assertEqual(b''.join(response.streaming_content), _jpeg())
        missing = self.client.get(reverse('admin:users_user_document', args=[self.driver.pk, 5]))
        self.assertEqual(missing.status_code, 404)

    def test_document_view_is_closed_to_non_staff(self, _push):
        self.client.force_login(self.driver)
        response = self.client.get(reverse('admin:users_user_document', args=[self.driver.pk, 0]))
        self.assertEqual(response.status_code, 302)
        self.assertIn('/login/', response['Location'])

    def test_approve_marks_driver_and_notifies(self, _push):
        response = self.client.post(reverse('admin:users_user_verification_approve', args=[self.driver.pk]))
        self.assertEqual(response.status_code, 302)
        self.assertIn('verification_status__exact=pending', response['Location'])
        self.driver.refresh_from_db()
        self.assertEqual(self.driver.verification_status, 'approved')
        self.assertTrue(self.driver.is_verified)
        self.assertTrue(
            Notification.objects.filter(user=self.driver, notification_type='driver_verification_approved').exists()
        )

    def test_reject_passes_reason_to_driver(self, _push):
        self.client.post(
            reverse('admin:users_user_verification_reject', args=[self.driver.pk]),
            {'reject_reason': 'Фото размыто'},
        )
        self.driver.refresh_from_db()
        self.assertEqual(self.driver.verification_status, 'rejected')
        self.assertFalse(self.driver.is_verified)
        note = Notification.objects.get(user=self.driver, notification_type='driver_verification_rejected')
        self.assertIn('Фото размыто', note.message)

    def test_get_does_not_change_status(self, _push):
        self.client.get(reverse('admin:users_user_verification_approve', args=[self.driver.pk]))
        self.driver.refresh_from_db()
        self.assertEqual(self.driver.verification_status, 'pending')

    def test_bulk_approve_action(self, _push):
        self.client.post(
            reverse('admin:users_user_changelist'),
            {'action': 'approve_drivers', '_selected_action': [self.driver.pk]},
        )
        self.driver.refresh_from_db()
        self.assertEqual(self.driver.verification_status, 'approved')

    # ---- vehicles ----

    def test_vehicle_change_page_and_document(self, _push):
        response = self.client.get(reverse('admin:vehicles_vehicle_change', args=[self.vehicle.pk]))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, reverse('admin:vehicles_vehicle_document', args=[self.vehicle.pk, 0]))
        doc = self.client.get(reverse('admin:vehicles_vehicle_document', args=[self.vehicle.pk, 0]))
        self.assertEqual(doc.status_code, 200)

    def test_vehicle_approve_and_reject(self, _push):
        self.client.post(reverse('admin:vehicles_vehicle_verification_approve', args=[self.vehicle.pk]))
        self.vehicle.refresh_from_db()
        self.assertEqual(self.vehicle.verification_status, 'approved')
        self.assertTrue(self.vehicle.is_verified)

        self.client.post(
            reverse('admin:vehicles_vehicle_verification_reject', args=[self.vehicle.pk]),
            {'reject_reason': 'Нет техпаспорта'},
        )
        self.vehicle.refresh_from_db()
        self.assertEqual(self.vehicle.verification_status, 'rejected')
        self.assertFalse(self.vehicle.is_verified)
        note = Notification.objects.get(user=self.driver, notification_type='vehicle_verification_rejected')
        self.assertIn('Нет техпаспорта', note.message)

    # ---- driver re-upload after rejection ----

    def test_reupload_after_rejection_replaces_old_photos(self, _push):
        old_path = self.driver.document_photos[0]
        self.driver.document_photos = [old_path] * 10
        self.driver.verification_status = 'rejected'
        self.driver.save()

        api = APIClient()
        api.force_authenticate(user=self.driver)
        photo = SimpleUploadedFile('new.jpg', _jpeg(), content_type='image/jpeg')
        response = api.post('/api/auth/upload-documents/', {'document_photos': photo}, format='multipart')

        self.assertEqual(response.status_code, 200)
        self.driver.refresh_from_db()
        self.assertEqual(len(self.driver.document_photos), 1)
        self.assertNotEqual(self.driver.document_photos[0], old_path)
        self.assertEqual(self.driver.verification_status, 'pending')
        self.assertFalse(default_storage.exists(old_path))
