from unittest.mock import patch

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import RequestFactory
from rest_framework.test import APITestCase

from apps.advertisements.models import Advertisement
from apps.chats.models import Chat, Message
from apps.locations.models import City, Country
from apps.orders.models import Order, OrderStatus
from apps.ratings.models import Rating
from apps.users.models import User
from config.admin import admin_site

from .models import ContentReport, UserBlock


class ContentModerationTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.shipper = User.objects.create_user(phone='998911110001', first_name='Shipper')
        cls.driver = User.objects.create_user(phone='998911110002', first_name='Driver', is_driver=True)
        cls.other = User.objects.create_user(phone='998911110003', first_name='Other')
        cls.moderator = User.objects.create_user(phone='998911110004', is_staff=True, is_superuser=True)
        country = Country.objects.create(code='XY', name_en='Test country')
        city = City.objects.create(country=country, name_en='Test city')
        cls.listing = Advertisement.objects.create(
            client=cls.shipper,
            title_en='Testing freight',
            title_ru='Testing freight',
            title_uz='Testing freight',
            weight=100,
            proposed_cost=100000,
            departure_city=city,
            destination_city=city,
        )
        order_status, _ = OrderStatus.objects.get_or_create(code='completed')
        cls.order = Order.objects.create(
            advertisement=cls.listing, client=cls.shipper, driver=cls.driver, status=order_status,
        )
        cls.chat, _ = Chat.objects.get_or_create(order=cls.order, client=cls.shipper, driver=cls.driver)
        cls.message = Message.objects.create(chat=cls.chat, sender=cls.driver, text='Previously sent text')

    def test_reports_are_authorized_and_idempotent(self):
        path = '/api/moderation/reports/'
        data = {'kind': 'message', 'target_id': self.message.id}
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.post(path, data, format='json').status_code, 404)
        self.client.force_authenticate(self.driver)
        self.assertEqual(self.client.post(path, data, format='json').status_code, 400)
        self.client.force_authenticate(self.shipper)
        first = self.client.post(path, data, format='json')
        repeat = self.client.post(path, data, format='json')
        self.assertEqual(first.status_code, 201)
        self.assertEqual(repeat.status_code, 200)
        self.assertEqual(first.data['id'], repeat.data['id'])
        self.assertEqual(ContentReport.objects.get().author, self.driver)

    def test_blocks_stop_text_and_attachments_in_both_directions(self):
        block = f'/api/chats/{self.chat.id}/block/'
        send = f'/api/chats/{self.chat.id}/messages/'
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.post(block, {}, format='json').status_code, 404)
        self.client.force_authenticate(self.shipper)
        self.assertTrue(self.client.post(block, {}, format='json').data['blocked_by_me'])
        self.assertEqual(self.client.post(block, {}, format='json').status_code, 200)
        self.assertEqual(UserBlock.objects.count(), 1)
        self.assertEqual(self.client.post(send, {'text': 'Pickup today'}, format='json').data['code'], 'chat_blocked')

        self.client.force_authenticate(self.driver)
        latest = self.client.get(f'/api/chats/{self.chat.id}/').data
        self.assertEqual(latest['moderation'], {'blocked_by_me': False, 'messaging_blocked': True})
        self.assertEqual(self.client.post(send, {'text': 'Reply'}, format='json').status_code, 403)
        file_response = self.client.post('/api/chats/messages/upload-file/', {
            'chat_id': self.chat.id,
            'file': SimpleUploadedFile('pickup.txt', b'Pickup'),
        }, format='multipart')
        self.assertEqual(file_response.data['code'], 'chat_blocked')

        self.client.post(block, {}, format='json')
        self.client.force_authenticate(self.shipper)
        self.assertTrue(self.client.delete(block).data['messaging_blocked'])
        self.client.force_authenticate(self.driver)
        self.assertFalse(self.client.delete(block).data['messaging_blocked'])
        self.assertEqual(self.client.post(send, {'text': 'Pickup today'}, format='json').status_code, 201)

    def test_objectionable_chat_text_and_review_comments_are_rejected(self):
        self.client.force_authenticate(self.driver)
        send = f'/api/chats/{self.chat.id}/messages/'
        attack = 'I will kill you'
        blocked = self.client.post(send, {'text': attack}, format='json')
        self.assertEqual(blocked.data['code'], 'objectionable_content')
        edited = self.client.patch(f'/api/chats/messages/{self.message.id}/', {'text': attack}, format='json')
        self.assertEqual(edited.data['code'], 'objectionable_content')
        self.assertEqual(self.client.post(send, {'text': 'Pickup near Haromiy village'}, format='json').status_code, 201)
        review = self.client.post('/api/ratings/create/', {
            'order_id': self.order.id, 'to_user_id': self.shipper.id, 'rating': 1, 'comment': 'seni o‘ldiraman',
        }, format='json')
        self.assertEqual(review.data['code'], 'objectionable_content')
        self.assertFalse(Rating.objects.exists())
        self.client.force_authenticate(self.shipper)
        listing = self.client.put(f'/api/advertisements/{self.listing.id}/', {
            'description_en': attack,
        }, format='json')
        self.assertEqual(listing.data['code'], 'objectionable_content')
        self.listing.refresh_from_db()
        self.assertNotEqual(self.listing.description_en, attack)

    def test_staff_removal_redacts_reported_content_and_preserves_order(self):
        review = Rating.objects.create(
            order=self.order, from_user=self.driver, to_user=self.shipper, rating=2, comment='Abusive comment',
        )
        reply = Message.objects.create(chat=self.chat, sender=self.shipper, reply_to=self.message, text='Reply')
        self.client.force_authenticate(self.shipper)
        self.assertEqual(self.client.post('/api/moderation/reports/', {
            'kind': 'message', 'target_id': self.message.id,
        }, format='json').status_code, 201)
        self.assertEqual(self.client.post('/api/moderation/reports/', {
            'kind': 'review', 'target_id': review.id,
        }, format='json').status_code, 201)
        self.client.force_authenticate(self.driver)
        self.assertEqual(self.client.post('/api/moderation/reports/', {
            'kind': 'listing', 'target_id': self.listing.id,
        }, format='json').status_code, 201)

        request = RequestFactory().post('/admin/common/contentreport/')
        request.user = self.moderator
        report_admin = admin_site._registry[ContentReport]
        with patch.object(report_admin, 'message_user'), patch(
            'apps.common.admin.create_notification',
        ) as notify, self.captureOnCommitCallbacks(execute=True):
            report_admin.remove_content(request, ContentReport.objects.all())
        self.assertEqual(notify.call_count, 3)
        self.assertFalse(ContentReport.objects.exclude(status=ContentReport.Status.REMOVED).exists())

        self.message.refresh_from_db()
        self.assertTrue(self.message.is_deleted)
        self.assertEqual(self.message.text, '')
        history = self.client.get(f'/api/chats/{self.chat.id}/').data['messages']
        self.assertEqual([item['id'] for item in history], [reply.id])
        self.assertIsNone(history[0]['reply_to'])
        review.refresh_from_db()
        self.assertEqual(review.comment, '')
        self.assertEqual(review.rating, 2)
        self.assertEqual(self.client.get(f'/api/advertisements/{self.listing.id}/').status_code, 404)
        self.assertTrue(Order.objects.filter(pk=self.order.id).exists())

    def test_staff_can_block_author_after_reviewing_a_report(self):
        report = ContentReport.objects.create(
            reporter=self.shipper, author=self.driver,
            kind=ContentReport.Kind.MESSAGE, target_id=self.message.id,
        )
        request = RequestFactory().post('/admin/common/contentreport/')
        request.user = self.moderator
        report_admin = admin_site._registry[ContentReport]
        with patch.object(report_admin, 'message_user'):
            report_admin.remove_content_and_block_accounts(request, ContentReport.objects.filter(pk=report.pk))

        self.driver.refresh_from_db()
        self.assertTrue(self.driver.is_blocked)
        report.refresh_from_db()
        self.assertEqual(report.status, ContentReport.Status.ACCOUNT_BLOCKED)
        self.assertEqual(report.resolved_by, self.moderator)
        self.client.force_authenticate(self.driver)
        send = self.client.post(f'/api/chats/{self.chat.id}/messages/', {'text': 'Follow-up'}, format='json')
        self.assertEqual(send.data['code'], 'account_restricted')
