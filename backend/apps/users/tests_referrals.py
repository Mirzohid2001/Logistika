import json
import time
from urllib.parse import parse_qs, urlparse
from unittest.mock import patch

from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.common.services import SMS_PURPOSE_REGISTER, save_sms_code
from apps.users.models import User
from apps.users.referrals import attach_referrer, ensure_referral_code, normalize_code
from apps.users.tests_telegram_auth import TELEGRAM_TEST_SETTINGS
from apps.users.tests_telegram_webapp import BOT_TOKEN, contact, sign

WEBAPP_URL = '/api/auth/telegram/webapp/'


def init_data_with(tg_id=777101, **extra_fields):
    user = {'id': tg_id, 'first_name': 'Vali', 'username': 'vali'}
    return sign({
        'auth_date': int(time.time()),
        'user': json.dumps(user, separators=(',', ':')),
        **extra_fields,
    })


@override_settings(
    SUBSCRIPTIONS_ENFORCED=False,
    TELEGRAM_BOT_USERNAME='logivo_bot',
    TELEGRAM_WEBAPP_SHORT_NAME='app',
)
class ReferralEndpointTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(phone='+998901117001', password='x', first_name='Aziz')
        self.api = APIClient()
        self.api.credentials(HTTP_AUTHORIZATION=f'Bearer {RefreshToken.for_user(self.user).access_token}')

    def test_requires_auth(self):
        self.assertEqual(APIClient().get('/api/auth/referral/').status_code, 401)

    def test_code_is_generated_once_and_stable(self):
        first = self.api.get('/api/auth/referral/')
        self.assertEqual(first.status_code, 200)
        code = first.data['code']
        self.assertEqual(len(code), 8)
        self.assertEqual(first.data['start_param'], f'ref_{code}')
        self.assertEqual(first.data['link'], f'https://t.me/logivo_bot/app?startapp=ref_{code}')
        self.assertEqual(first.data['invited_count'], 0)
        self.assertEqual(first.data['invited'], [])
        second = self.api.get('/api/auth/referral/')
        self.assertEqual(second.data['code'], code)
        self.user.refresh_from_db()
        self.assertEqual(self.user.referral_code, code)

    @override_settings(TELEGRAM_WEBAPP_SHORT_NAME='')
    def test_bot_only_link(self):
        response = self.api.get('/api/auth/referral/')
        self.assertEqual(response.data['link'], f"https://t.me/logivo_bot?startapp=ref_{response.data['code']}")

    def test_invited_list(self):
        code = ensure_referral_code(self.user)
        for i in range(3):
            invited = User.objects.create_user(phone=f'+99890111710{i}', password='x', first_name=f'F{i}')
            attach_referrer(invited, code)
        response = self.api.get('/api/auth/referral/')
        self.assertEqual(response.data['invited_count'], 3)
        self.assertEqual([row['first_name'] for row in response.data['invited']], ['F2', 'F1', 'F0'])
        self.assertEqual(set(response.data['invited'][0]), {'first_name', 'joined_at'})


class ReferralAttachTest(TestCase):
    def setUp(self):
        self.referrer = User.objects.create_user(phone='+998901117010', password='x')
        self.code = ensure_referral_code(self.referrer)

    def test_normalize(self):
        self.assertEqual(normalize_code(f'ref_{self.code.lower()}'), self.code)
        self.assertEqual(normalize_code('  abc '), 'ABC')

    def test_unknown_and_self_codes_ignored(self):
        new_user = User.objects.create_user(phone='+998901117011', password='x')
        self.assertFalse(attach_referrer(new_user, 'NOPE1234'))
        self.assertFalse(attach_referrer(self.referrer, self.code))
        self.referrer.refresh_from_db()
        self.assertIsNone(self.referrer.referred_by_id)

    def test_never_overwrites_existing_referrer(self):
        other = User.objects.create_user(phone='+998901117012', password='x')
        other_code = ensure_referral_code(other)
        new_user = User.objects.create_user(phone='+998901117013', password='x')
        self.assertTrue(attach_referrer(new_user, self.code))
        self.assertFalse(attach_referrer(new_user, other_code))
        new_user.refresh_from_db()
        self.assertEqual(new_user.referred_by_id, self.referrer.id)


@override_settings(TELEGRAM_BOT_TOKEN=BOT_TOKEN, SUBSCRIPTIONS_ENFORCED=False)
class WebAppReferralTest(TestCase):
    def setUp(self):
        cache.clear()
        self.referrer = User.objects.create_user(phone='+998901117020', password='x')
        self.code = ensure_referral_code(self.referrer)
        self.api = APIClient()

    def register(self, init_data, **extra):
        return self.api.post(WEBAPP_URL, {
            'init_data': init_data, 'contact': contact(tg_id=777101, phone='998901117021'),
            'mode': 'register', 'is_driver': True, 'device_id': 'webapp-device-ref-1', **extra,
        }, format='json')

    def test_body_referral_code(self):
        response = self.register(init_data_with(), referral_code=self.code)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(User.objects.get(telegram_id=777101).referred_by_id, self.referrer.id)

    def test_signed_start_param(self):
        response = self.register(init_data_with(start_param=f'ref_{self.code}'))
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(User.objects.get(telegram_id=777101).referred_by_id, self.referrer.id)

    def test_non_referral_start_param_ignored(self):
        response = self.register(init_data_with(start_param='ad_15'))
        self.assertEqual(response.status_code, 200, response.data)
        self.assertIsNone(User.objects.get(telegram_id=777101).referred_by_id)

    def test_unknown_code_ignored(self):
        response = self.register(init_data_with(), referral_code='ZZZZZZZZ')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertIsNone(User.objects.get(telegram_id=777101).referred_by_id)

    def test_existing_user_not_reattributed(self):
        existing = User.objects.create_user(phone='+998901117022', password='x', telegram_id=777101)
        response = self.api.post(WEBAPP_URL, {
            'init_data': init_data_with(start_param=f'ref_{self.code}'), 'referral_code': self.code,
        }, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        existing.refresh_from_db()
        self.assertIsNone(existing.referred_by_id)


@override_settings(**TELEGRAM_TEST_SETTINGS)
class OidcReferralTest(TestCase):
    def setUp(self):
        cache.clear()
        self.referrer = User.objects.create_user(phone='+998901117030', password='x')
        self.code = ensure_referral_code(self.referrer)
        self.api = APIClient()

    @patch('apps.users.telegram_views._exchange_authorization_code', return_value='signed-id-token')
    @patch('apps.users.telegram_views._validate_id_token')
    def test_register_with_referral_code(self, validate_token, _exchange):
        validate_token.return_value = {
            'sub': '900000077', 'id': 900000077, 'phone_number': '+998901117031',
            'phone_number_verified': True, 'given_name': 'Tg', 'family_name': 'Driver',
        }
        start = self.api.post('/api/auth/telegram/start/', {
            'mode': 'register', 'is_driver': True, 'device_id': 'telegram-device-ref-1',
            'referral_code': f'ref_{self.code}',
        }, format='json')
        self.assertEqual(start.status_code, 200, start.data)
        state = parse_qs(urlparse(start.data['authorization_url']).query)['state'][0]
        callback = self.api.get('/api/auth/telegram/callback/', {'code': 'c', 'state': state})
        self.assertIn('ticket=', callback['Location'])
        self.assertEqual(User.objects.get(telegram_id=900000077).referred_by_id, self.referrer.id)


@override_settings(
    TELEGRAM_ONLY_REGISTRATION=False,
    SMS_VERIFICATION_REQUIRED=True,
    ESKIZ_EMAIL='sms@example.test',
    ESKIZ_PASSWORD='test-password',
    SUBSCRIPTION_REQUIRE_DEVICE_ID_ON_REGISTER=False,
    SUBSCRIPTIONS_ENFORCED=False,
)
class ClassicRegisterReferralTest(TestCase):
    def test_register_with_referral_code(self):
        cache.clear()
        referrer = User.objects.create_user(phone='+998901117040', password='x')
        code = ensure_referral_code(referrer)
        save_sms_code('+998901117041', '123456', SMS_PURPOSE_REGISTER)
        response = APIClient().post('/api/auth/register/', {
            'phone': '+998901117041', 'first_name': 'A', 'last_name': 'B', 'sms_code': '123456',
            'password': 'pass12345!', 'password_confirm': 'pass12345!', 'is_driver': True,
            'device_id': 'classic-device-ref-1', 'referral_code': code,
        }, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        user = User.objects.get(pk=response.data['user']['id'])
        self.assertEqual(user.referred_by_id, referrer.id)
