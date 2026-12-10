"""Welcome message with a Mini App button for messages sent to the bot."""
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

SECRET = 'hook-secret'
URL = '/api/telegram/webhook/'


def update(text='/start', lang='ru', chat_type='private', first_name='Ali'):
    return {
        'update_id': 1,
        'message': {
            'message_id': 1,
            'text': text,
            'chat': {'id': 42, 'type': chat_type},
            'from': {'id': 42, 'first_name': first_name, 'language_code': lang},
        },
    }


@override_settings(TELEGRAM_WEBHOOK_SECRET=SECRET, TELEGRAM_WEBAPP_URL='https://app.logivo.uz/')
class TelegramWebhookTests(TestCase):
    def post(self, body, secret=SECRET):
        headers = {'HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN': secret} if secret is not None else {}
        return APIClient().post(URL, body, format='json', **headers)

    def test_start_gets_welcome_with_web_app_button(self):
        data = self.post(update()).json()
        self.assertEqual(data['method'], 'sendMessage')
        self.assertEqual(data['chat_id'], 42)
        self.assertIn('Здравствуйте, Ali!', data['text'])
        button = data['reply_markup']['inline_keyboard'][0][0]
        self.assertEqual(button['web_app']['url'], 'https://app.logivo.uz/')

    def test_language_follows_telegram_client(self):
        self.assertIn('Assalomu alaykum', self.post(update(lang='uz')).json()['text'])
        self.assertIn('Hello', self.post(update(lang='en-US')).json()['text'])
        self.assertIn('Здравствуйте', self.post(update(lang='de')).json()['text'])

    def test_any_private_message_gets_the_button(self):
        self.assertEqual(self.post(update(text='привет')).json()['method'], 'sendMessage')

    def test_referral_start_payload_is_passed_to_mini_app(self):
        data = self.post(update(text='/start ref_ABC123')).json()
        url = data['reply_markup']['inline_keyboard'][0][0]['web_app']['url']
        self.assertEqual(url, 'https://app.logivo.uz/?ref=ABC123')

    def test_junk_start_payload_is_ignored(self):
        data = self.post(update(text='/start <script>')).json()
        self.assertEqual(data['reply_markup']['inline_keyboard'][0][0]['web_app']['url'], 'https://app.logivo.uz/')

    def test_groups_and_other_updates_get_no_reply(self):
        self.assertEqual(self.post(update(chat_type='group')).json(), {})
        self.assertEqual(self.post({'update_id': 2, 'my_chat_member': {}}).json(), {})

    def test_wrong_or_missing_secret_is_rejected(self):
        self.assertEqual(self.post(update(), secret='nope').status_code, 403)
        self.assertEqual(self.post(update(), secret=None).status_code, 403)

    @override_settings(TELEGRAM_WEBHOOK_SECRET='')
    def test_disabled_without_configured_secret(self):
        self.assertEqual(self.post(update(), secret='').status_code, 403)
