import hashlib
import hmac
import json
import time
from urllib.parse import urlencode

from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.users.models import CompanyMember, User
from apps.users.phone import normalize_phone

BOT_TOKEN = '123456:test-bot-token'
URL = '/api/auth/telegram/webapp/'


def sign(fields: dict, bot_token: str = BOT_TOKEN) -> str:
    fields = {key: str(value) for key, value in fields.items()}
    data_check = '\n'.join(f'{key}={fields[key]}' for key in sorted(fields))
    secret = hmac.new(b'WebAppData', bot_token.encode(), hashlib.sha256).digest()
    fields['hash'] = hmac.new(secret, data_check.encode(), hashlib.sha256).hexdigest()
    return urlencode(fields)


def init_data(tg_id=777001, auth_date=None, **user_extra):
    user = {'id': tg_id, 'first_name': 'Ali', 'last_name': 'Valiyev', 'username': 'ali', **user_extra}
    return sign({
        'auth_date': auth_date or int(time.time()),
        'query_id': 'AAE-test',
        'user': json.dumps(user, separators=(',', ':')),
    })


def contact(tg_id=777001, phone='998901234567', auth_date=None):
    return sign({
        'auth_date': auth_date or int(time.time()),
        'contact': json.dumps({'user_id': tg_id, 'phone_number': phone, 'first_name': 'Ali'}),
    })


@override_settings(TELEGRAM_BOT_TOKEN=BOT_TOKEN, SUBSCRIPTIONS_ENFORCED=False)
class TelegramWebAppAuthTest(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()

    def post(self, **payload):
        return self.client.post(URL, payload, format='json')

    def test_existing_telegram_user_logs_in(self):
        user = User.objects.create_user(phone='+998901112233', password='x', telegram_id=777001)
        response = self.post(init_data=init_data())
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['user']['id'], user.id)
        self.assertTrue(response.data['access'])
        user.refresh_from_db()
        self.assertEqual(user.telegram_username, 'ali')

    def test_unknown_user_without_contact_needs_phone(self):
        response = self.post(init_data=init_data())
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data['code'], 'phone_required')

    def test_contact_links_existing_phone_account(self):
        user = User.objects.create_user(phone='+998901234567', password='x')
        response = self.post(init_data=init_data(), contact=contact())
        self.assertEqual(response.status_code, 200, response.data)
        user.refresh_from_db()
        self.assertEqual(user.telegram_id, 777001)

    def test_login_mode_with_unknown_phone_returns_not_found(self):
        response = self.post(init_data=init_data(), contact=contact())
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.data['code'], 'account_not_found')

    def test_register_driver(self):
        response = self.post(
            init_data=init_data(), contact=contact(), mode='register', is_driver=True,
            device_id='webapp-device-0001',
        )
        self.assertEqual(response.status_code, 200, response.data)
        user = User.objects.get(telegram_id=777001)
        self.assertTrue(user.is_driver)
        self.assertFalse(user.is_client)
        self.assertEqual(user.phone, normalize_phone('+998901234567'))

    def test_register_client_creates_company(self):
        response = self.post(
            init_data=init_data(), contact=contact(), mode='register', is_driver=False,
            company_inn='555555555', device_id='webapp-device-0002',
        )
        self.assertEqual(response.status_code, 200, response.data)
        user = User.objects.get(telegram_id=777001)
        self.assertTrue(user.is_client)
        self.assertTrue(CompanyMember.objects.filter(user=user, company__inn='555555555').exists())

    def test_tampered_init_data_rejected(self):
        User.objects.create_user(phone='+998901112233', password='x', telegram_id=777001)
        tampered = init_data().replace('777001', '777002')
        response = self.post(init_data=tampered)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['code'], 'init_data_invalid')

    def test_wrong_bot_token_rejected(self):
        User.objects.create_user(phone='+998901112233', password='x', telegram_id=777001)
        forged = sign({'auth_date': int(time.time()), 'user': json.dumps({'id': 777001})}, 'other:token')
        response = self.post(init_data=forged)
        self.assertEqual(response.status_code, 400)

    def test_expired_init_data_rejected(self):
        User.objects.create_user(phone='+998901112233', password='x', telegram_id=777001)
        response = self.post(init_data=init_data(auth_date=int(time.time()) - 90000))
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['code'], 'init_data_expired')

    def test_contact_of_another_user_rejected(self):
        response = self.post(init_data=init_data(), contact=contact(tg_id=999))
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['code'], 'contact_mismatch')

    def test_non_uz_phone_rejected(self):
        response = self.post(init_data=init_data(), contact=contact(phone='79001234567'))
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['code'], 'phone_invalid')

    def test_blocked_user_rejected(self):
        User.objects.create_user(
            phone='+998901112233', password='x', telegram_id=777001, is_blocked=True,
        )
        response = self.post(init_data=init_data())
        self.assertEqual(response.status_code, 403)

    @override_settings(TELEGRAM_BOT_TOKEN='')
    def test_unconfigured_returns_503(self):
        response = self.post(init_data=init_data())
        self.assertEqual(response.status_code, 503)
