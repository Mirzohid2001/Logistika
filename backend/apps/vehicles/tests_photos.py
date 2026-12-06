import tempfile
from io import BytesIO
from unittest.mock import patch

from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from PIL import Image
from rest_framework.test import APIClient

from apps.users.models import User
from apps.vehicles.models import Vehicle, VehiclePhoto

URL = '/api/users/vehicles/'


def jpeg(name='p.jpg', color='white'):
    buf = BytesIO()
    Image.new('RGB', (16, 16), color=color).save(buf, format='JPEG')
    return SimpleUploadedFile(name, buf.getvalue(), content_type='image/jpeg')


def fields(**extra):
    data = {
        'make': 'MAN', 'model': 'TGX', 'number': '01A220BA',
        'cargo_volume': '50', 'load_capacity': '20000', 'body_type': 'tent',
    }
    data.update(extra)
    return data


@patch('apps.notifications.services.deliver_push_queue_item', return_value=True)
class VehiclePhotosTests(TestCase):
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
        self.driver = User.objects.create_user(phone='998901300001', password='pass12345', is_driver=True)
        self.api = APIClient()
        self.api.force_authenticate(user=self.driver)

    def _create(self, n=3, **extra):
        photos = [jpeg(f'a{i}.jpg') for i in range(n)]
        return self.api.post(URL, fields(photos=photos, **extra), format='multipart')

    def test_create_with_several_angles(self, _push):
        response = self._create(3)
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(len(response.data['photos']), 3)
        vehicle = Vehicle.objects.get()
        first = vehicle.photos.first()
        self.assertEqual(vehicle.photo.name, first.image.name)
        self.assertTrue(response.data['photo'].endswith(first.image.name))

    def test_create_rejects_more_than_the_limit(self, _push):
        response = self._create(VehiclePhoto.MAX_PER_VEHICLE + 1)
        self.assertEqual(response.status_code, 400)
        self.assertFalse(Vehicle.objects.exists())

    def test_legacy_single_photo_still_works(self, _push):
        response = self.api.post(URL, fields(photo=jpeg()), format='multipart')
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(len(response.data['photos']), 1)
        self.assertTrue(Vehicle.objects.get().photo)

    def test_update_adds_and_removes_angles_and_moves_cover(self, _push):
        self._create(2)
        vehicle = Vehicle.objects.get()
        first, second = list(vehicle.photos.all())
        first_name = first.image.name

        response = self.api.put(
            f'{URL}{vehicle.id}/',
            {'photos': [jpeg('new.jpg')], 'remove_photos': [first.id]},
            format='multipart',
        )
        self.assertEqual(response.status_code, 200, response.content)
        vehicle.refresh_from_db()
        self.assertEqual([p['id'] for p in response.data['photos']][0], second.id)
        self.assertEqual(vehicle.photos.count(), 2)
        self.assertEqual(vehicle.photo.name, second.image.name)
        self.assertFalse(default_storage.exists(first_name))

    def test_update_respects_the_limit(self, _push):
        self._create(VehiclePhoto.MAX_PER_VEHICLE)
        vehicle = Vehicle.objects.get()
        response = self.api.put(f'{URL}{vehicle.id}/', {'photos': [jpeg()]}, format='multipart')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(vehicle.photos.count(), VehiclePhoto.MAX_PER_VEHICLE)

    def test_legacy_photo_on_update_replaces_the_cover(self, _push):
        self._create(2)
        vehicle = Vehicle.objects.get()
        old_first, second = list(vehicle.photos.all())
        response = self.api.put(f'{URL}{vehicle.id}/', {'photo': jpeg('cover.jpg', 'red')}, format='multipart')
        self.assertEqual(response.status_code, 200, response.content)
        vehicle.refresh_from_db()
        photos = list(vehicle.photos.all())
        self.assertEqual(len(photos), 2)
        self.assertNotIn(old_first.id, [p.id for p in photos])
        self.assertEqual(photos[1].id, second.id)
        self.assertEqual(vehicle.photo.name, photos[0].image.name)

    def test_cannot_remove_another_drivers_photo(self, _push):
        other = User.objects.create_user(phone='998901300002', password='pass12345', is_driver=True)
        foreign = Vehicle.objects.create(user=other, make='A', model='B', number='02B111BB', cargo_volume=1, load_capacity=1)
        foreign_photo = VehiclePhoto.objects.create(vehicle=foreign, image=jpeg())
        self._create(1)
        mine = Vehicle.objects.get(user=self.driver)
        self.api.put(f'{URL}{mine.id}/', {'remove_photos': [foreign_photo.id]}, format='multipart')
        self.assertTrue(VehiclePhoto.objects.filter(id=foreign_photo.id).exists())
