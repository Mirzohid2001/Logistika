from unittest.mock import MagicMock, patch

import requests
from django.test import TestCase, override_settings

from apps.notifications.models import NotificationPreference
from apps.notifications.services import create_notification
from apps.notifications.tasks import send_telegram_notification
from apps.notifications.telegram_bot import notification_route, startapp_link, webapp_url
from apps.users.models import User

BOT_SETTINGS = {
    'TELEGRAM_BOT_TOKEN': '123:test-token',
    'TELEGRAM_NOTIFICATIONS_ENABLED': True,
    'TELEGRAM_WEBAPP_URL': 'https://app.example.test/',
}
POST = 'apps.notifications.telegram_bot.requests.post'


def tg_response(status_code=200, body=None):
    response = MagicMock()
    response.status_code = status_code
    response.json.return_value = body if body is not None else {'ok': True, 'result': {'message_id': 1}}
    return response


@override_settings(**BOT_SETTINGS)
class TelegramNotificationDeliveryTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(phone='+998901110001', password='x', telegram_id=555001)

    def notify(self, user=None, **kwargs):
        with self.captureOnCommitCallbacks(execute=True):
            return create_notification(
                user=user or self.user,
                notification_type=kwargs.pop('notification_type', 'message_received'),
                title='Yangi xabar',
                message='Ali: salom',
                **kwargs,
            )

    @patch(POST, return_value=tg_response())
    def test_sends_bot_message_with_web_app_button(self, post):
        self.notify(extra_push_data={'chat_id': 42})
        self.assertEqual(post.call_count, 1)
        url = post.call_args.args[0]
        self.assertEqual(url, 'https://api.telegram.org/bot123:test-token/sendMessage')
        payload = post.call_args.kwargs['json']
        self.assertEqual(payload['chat_id'], 555001)
        self.assertEqual(payload['text'], 'Yangi xabar\n\nAli: salom')
        button = payload['reply_markup']['inline_keyboard'][0][0]
        self.assertEqual(button['web_app'], {'url': 'https://app.example.test/#/chats/42'})

    @override_settings(TELEGRAM_WEBAPP_URL='')
    @patch(POST, return_value=tg_response())
    def test_no_button_without_webapp_url(self, post):
        self.notify()
        self.assertEqual(post.call_count, 1)
        self.assertNotIn('reply_markup', post.call_args.kwargs['json'])

    @patch(POST, return_value=tg_response())
    def test_skips_users_without_telegram(self, post):
        other = User.objects.create_user(phone='+998901110002', password='x')
        self.notify(user=other)
        post.assert_not_called()

    @patch(POST, return_value=tg_response())
    def test_respects_push_preference(self, post):
        NotificationPreference.objects.create(
            user=self.user, notification_type='message_received', push_enabled=False, in_app_enabled=True,
        )
        notification = self.notify()
        self.assertIsNotNone(notification)  # in-app still created
        post.assert_not_called()

    @patch(POST, return_value=tg_response())
    def test_send_push_false_skips_telegram(self, post):
        self.notify(send_push=False)
        post.assert_not_called()

    @override_settings(TELEGRAM_NOTIFICATIONS_ENABLED=False)
    @patch(POST, return_value=tg_response())
    def test_disabled_setting(self, post):
        self.notify()
        post.assert_not_called()

    @override_settings(TELEGRAM_BOT_TOKEN='')
    @patch(POST, return_value=tg_response())
    def test_no_token(self, post):
        self.notify()
        post.assert_not_called()

    @patch(POST, return_value=tg_response(403, {'ok': False, 'description': 'Forbidden: bot was blocked by the user'}))
    def test_blocked_bot_is_not_retried(self, post):
        result = send_telegram_notification.apply(args=(self.user.id, 'hi', '')).get()
        self.assertFalse(result)
        self.assertEqual(post.call_count, 1)

    @patch(POST, return_value=tg_response(403, {'ok': False, 'description': 'Forbidden'}))
    def test_blocked_bot_does_not_break_notification(self, post):
        notification = self.notify()
        self.assertIsNotNone(notification)
        self.assertEqual(post.call_count, 1)

    @patch(POST, side_effect=requests.ConnectionError('down'))
    def test_network_errors_are_retried_then_dropped(self, post):
        notification = self.notify()
        self.assertIsNotNone(notification)
        self.assertGreaterEqual(post.call_count, 1)
        self.assertLessEqual(post.call_count, 4)


class TelegramLinkHelpersTest(TestCase):
    def test_routes(self):
        self.assertEqual(notification_route(order_id=7), '/orders/7')
        self.assertEqual(notification_route(order_id=7, chat_id=3), '/chats/3')
        self.assertEqual(notification_route(advertisement_id=9), '/ads/9')
        self.assertEqual(notification_route(), '')

    @override_settings(TELEGRAM_WEBAPP_URL='https://app.example.test')
    def test_webapp_url(self):
        self.assertEqual(webapp_url('/orders/7'), 'https://app.example.test#/orders/7')
        self.assertEqual(webapp_url(''), 'https://app.example.test')

    @override_settings(TELEGRAM_BOT_USERNAME='logivo_bot', TELEGRAM_WEBAPP_SHORT_NAME='app')
    def test_startapp_link(self):
        self.assertEqual(startapp_link('ad_5'), 'https://t.me/logivo_bot/app?startapp=ad_5')

    @override_settings(TELEGRAM_BOT_USERNAME='@logivo_bot', TELEGRAM_WEBAPP_SHORT_NAME='')
    def test_startapp_link_without_short_name(self):
        self.assertEqual(startapp_link('ad_5'), 'https://t.me/logivo_bot?startapp=ad_5')
