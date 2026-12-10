"""Password for Telegram-created accounts (set-password) and the auth methods endpoint."""
import hashlib
import hmac
import json
import time
from urllib.parse import urlencode
from unittest.mock import patch

from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.common.services import SMS_PURPOSE_REGISTER, SMS_PURPOSE_RESET_PASSWORD, save_sms_code
from .models import User

BOT_TOKEN = '123456:TEST'
NEW_PASSWORD = 'Strong-pass-2026'


def signed_init_data(telegram_id: int, auth_date: int | None = None) -> str:
    fields = {
        'auth_date': str(auth_date or int(time.time())),
        'user': json.dumps({'id': telegram_id, 'first_name': 'T'}),
    }
    data_check = '\n'.join(f'{k}={v}' for k, v in sorted(fields.items()))
    secret = hmac.new(b'WebAppData', BOT_TOKEN.encode(), hashlib.sha256).digest()
    fields['hash'] = hmac.new(secret, data_check.encode(), hashlib.sha256).hexdigest()
    return urlencode(fields)


@override_settings(TELEGRAM_BOT_TOKEN=BOT_TOKEN)
class SetPasswordTests(TestCase):
    def setUp(self):
        cache.clear()
        self.api = APIClient()
        self.user = User.objects.create(phone='+998901270001', first_name='T', telegram_id=555)
        self.user.set_unusable_password()
        self.user.save()

    def login(self, password):
        return APIClient().post(
            '/api/auth/login/', {'phone': '+998901270001', 'password': password, 'device_id': 't'}, format='json',
        )

    def test_me_reports_missing_password(self):
        self.api.force_authenticate(self.user)
        self.assertFalse(self.api.get('/api/auth/me/').data['has_password'])

    def test_telegram_account_sets_password_and_can_log_in_with_it(self):
        self.api.force_authenticate(self.user)
        response = self.api.post('/api/auth/set-password/', {'password': NEW_PASSWORD}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.login(NEW_PASSWORD).status_code, 200)
        self.assertTrue(self.api.get('/api/auth/me/').data['has_password'])

    def test_weak_password_is_rejected(self):
        self.api.force_authenticate(self.user)
        response = self.api.post('/api/auth/set-password/', {'password': '12345678'}, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['code'], 'password_weak')

    def test_changing_requires_current_password(self):
        self.user.set_password(NEW_PASSWORD)
        self.user.save()
        self.api.force_authenticate(self.user)

        wrong = self.api.post(
            '/api/auth/set-password/', {'password': 'Another-pass-2026', 'current_password': 'nope'}, format='json',
        )
        self.assertEqual(wrong.status_code, 400)
        self.assertEqual(wrong.data['code'], 'current_password_invalid')

        ok = self.api.post(
            '/api/auth/set-password/',
            {'password': 'Another-pass-2026', 'current_password': NEW_PASSWORD},
            format='json',
        )
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(self.login('Another-pass-2026').status_code, 200)

    def test_forgotten_password_can_be_reset_with_fresh_telegram_signature(self):
        self.user.set_password(NEW_PASSWORD)
        self.user.save()
        self.api.force_authenticate(self.user)
        response = self.api.post(
            '/api/auth/set-password/',
            {'password': 'Recovered-pass-2026', 'telegram_init_data': signed_init_data(555)},
            format='json',
        )
        self.assertEqual(response.status_code, 200)

    def test_signature_of_another_telegram_user_is_not_enough(self):
        self.user.set_password(NEW_PASSWORD)
        self.user.save()
        self.api.force_authenticate(self.user)
        for init_data in (signed_init_data(999), signed_init_data(555, auth_date=int(time.time()) - 7200)):
            response = self.api.post(
                '/api/auth/set-password/', {'password': 'Recovered-pass-2026', 'telegram_init_data': init_data},
                format='json',
            )
            self.assertEqual(response.status_code, 400)

    def test_requires_authentication(self):
        response = APIClient().post('/api/auth/set-password/', {'password': NEW_PASSWORD}, format='json')
        self.assertEqual(response.status_code, 401)


class AuthMethodsTests(TestCase):
    @override_settings(TELEGRAM_ONLY_REGISTRATION=True, TELEGRAM_BOT_TOKEN='x')
    def test_telegram_only_server(self):
        data = APIClient().get('/api/auth/methods/').data
        self.assertTrue(data['password_login'])
        self.assertTrue(data['telegram_webapp'])
        self.assertFalse(data['password_registration'])
        self.assertFalse(data['password_reset_sms'])

    @override_settings(TELEGRAM_ONLY_REGISTRATION=False, ESKIZ_EMAIL='', ESKIZ_PASSWORD='')
    def test_registration_stays_off_without_sms(self):
        self.assertFalse(APIClient().get('/api/auth/methods/').data['password_registration'])

    @override_settings(
        TELEGRAM_ONLY_REGISTRATION=False,
        SMS_VERIFICATION_REQUIRED=True,
        ESKIZ_EMAIL='sms@example.test',
        ESKIZ_PASSWORD='test-password',
    )
    def test_registration_with_sms(self):
        data = APIClient().get('/api/auth/methods/').data
        self.assertTrue(data['password_registration'])
        self.assertTrue(data['password_reset_sms'])



@override_settings(
    TELEGRAM_ONLY_REGISTRATION=False,
    SMS_VERIFICATION_REQUIRED=True,
    ESKIZ_EMAIL='sms@example.test',
    ESKIZ_PASSWORD='test-password',
    SUBSCRIPTION_REQUIRE_DEVICE_ID_ON_REGISTER=False,
)
class SMSRegistrationTests(TestCase):
    phone = '998901271001'

    def setUp(self):
        cache.clear()
        self.api = APIClient()
        self.payload = {
            'phone': self.phone,
            'first_name': 'Driver',
            'last_name': 'Test',
            'password': NEW_PASSWORD,
            'password_confirm': NEW_PASSWORD,
            'is_driver': True,
        }

    def register(self, **fields):
        return self.api.post('/api/auth/register/', {**self.payload, **fields}, format='json')

    @override_settings(SMS_VERIFICATION_REQUIRED=False)
    @patch('apps.users.sms_views.send_sms_code')
    def test_disabled_verification_disables_registration_and_sending(self, mock_send):
        methods = self.api.get('/api/auth/methods/').data
        self.assertFalse(methods['password_registration'])
        self.assertFalse(methods['password_reset_sms'])
        self.assertEqual(self.register(sms_code='123456').status_code, 503)
        send = self.api.post('/api/auth/send-sms-code/', {'phone': self.phone, 'purpose': 'register'}, format='json')
        self.assertEqual(send.status_code, 503)
        mock_send.assert_not_called()
        self.assertFalse(User.objects.filter(phone=self.phone).exists())

    @patch('apps.users.sms_views.send_sms_code', return_value=True)
    def test_registration_requires_correct_code_and_consumes_it(self, mock_send):
        sent = self.api.post(
            '/api/auth/send-sms-code/', {'phone': f'+{self.phone}', 'purpose': 'register'}, format='json',
        )
        self.assertEqual(sent.status_code, 200)
        phone, code = mock_send.call_args.args
        self.assertEqual(phone, self.phone)
        self.assertEqual(self.register().status_code, 400)
        wrong_code = '000000' if code != '000000' else '000001'
        self.assertEqual(self.register(sms_code=wrong_code).status_code, 400)
        self.assertFalse(User.objects.filter(phone=self.phone).exists())

        password = f' {NEW_PASSWORD} '
        registered = self.register(sms_code=code, password=password, password_confirm=password)
        self.assertEqual(registered.status_code, 201, registered.data)
        user = User.objects.get(phone=self.phone)
        self.assertTrue(user.check_password(password))
        self.assertFalse(user.is_verified)
        login = self.api.post('/api/auth/login/', {'phone': self.phone, 'password': password}, format='json')
        self.assertEqual(login.status_code, 200, login.data)

        replay = self.api.post(
            '/api/auth/verify-sms/', {'phone': self.phone, 'code': code, 'purpose': 'register'}, format='json',
        )
        self.assertEqual(replay.status_code, 400)

    @patch('apps.users.sms_views.generate_sms_code', return_value='123456')
    @patch('apps.users.sms_views.send_sms_code', return_value=False)
    def test_failed_delivery_does_not_issue_registration_code(self, mock_send, mock_generate):
        sent = self.api.post(
            '/api/auth/send-sms-code/', {'phone': self.phone, 'purpose': 'register'}, format='json',
        )
        self.assertEqual(sent.status_code, 502)
        mock_send.assert_called_once_with(self.phone, mock_generate.return_value)
        self.assertEqual(self.register(sms_code='123456').status_code, 400)
        self.assertFalse(User.objects.filter(phone=self.phone).exists())

    def test_reset_code_cannot_register_and_registration_code_cannot_reset(self):
        save_sms_code(self.phone, '123456', SMS_PURPOSE_RESET_PASSWORD)
        self.assertEqual(self.register(sms_code='123456').status_code, 400)
        user = User.objects.create_user(phone=self.phone, password=NEW_PASSWORD)
        save_sms_code(self.phone, '654321', SMS_PURPOSE_REGISTER)
        reset = {
            'phone': self.phone,
            'new_password': 'Changed-pass-2026',
            'new_password_confirm': 'Changed-pass-2026',
        }
        response = self.api.post('/api/auth/reset-password/', {**reset, 'sms_code': '654321'}, format='json')
        self.assertEqual(response.status_code, 400)
        user.refresh_from_db()
        self.assertTrue(user.check_password(NEW_PASSWORD))

        response = self.api.post('/api/auth/reset-password/', {**reset, 'sms_code': '123456'}, format='json')
        self.assertEqual(response.status_code, 200)
        user.refresh_from_db()
        self.assertTrue(user.check_password(reset['new_password']))
