from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.payments.models import Payment
from apps.users.models import Company, CompanyMember, User
from apps.users.views import LoginView, UsernameRegisterView

REGISTER = '/api/auth/register-username/'
LOGIN = '/api/auth/login/'
PASSWORD = 'Local-test-review-passphrase!'

# Throttling is shared with existing signup and login. Test the policy directly
# without letting IP limits obscure independent validation assertions.
@override_settings(
    USERNAME_REGISTRATION_ENABLED=True,
    TELEGRAM_ONLY_REGISTRATION=True,
    SMS_VERIFICATION_REQUIRED=False,
    SUBSCRIPTION_REQUIRE_DEVICE_ID_ON_REGISTER=False,
)
class UsernameAuthTests(TestCase):
    def setUp(self):
        from unittest.mock import patch

        cache.clear()
        self.enterContext(patch.object(UsernameRegisterView, 'throttle_classes', []))
        self.enterContext(patch.object(LoginView, 'throttle_classes', []))
        self.api = APIClient()
        self.payload = {
            'username': 'Driver.Ali-1',
            'password': PASSWORD,
            'password_confirm': PASSWORD,
            'first_name': 'Test',
            'last_name': 'Driver',
            'is_driver': True,
        }

    def register(self, **fields):
        return self.api.post(REGISTER, {**self.payload, **fields}, format='json')

    @override_settings(USERNAME_REGISTRATION_ENABLED=False)
    def test_gate_is_fail_closed(self):
        self.assertFalse(self.api.get('/api/auth/methods/').data['username_registration'])
        response = self.register()
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.data['code'], 'username_registration_unavailable')
        self.assertFalse(User.objects.filter(login_name='driver.ali-1').exists())

    def test_driver_registration_without_phone_and_case_insensitive_login(self):
        self.assertTrue(self.api.get('/api/auth/methods/').data['username_registration'])
        self.assertFalse(self.api.get('/api/auth/methods/').data['password_registration'])
        response = self.register(phone='+998901170001', is_staff=True, is_admin=True, is_verified=True)
        self.assertEqual(response.status_code, 201, response.data)
        account = response.data['user']
        self.assertEqual(account['username'], 'driver.ali-1')
        self.assertEqual(account['phone'], '')
        self.assertTrue(account['is_driver'])
        self.assertFalse(account['is_client'])
        self.assertFalse(account['is_verified'])
        self.assertFalse(account['is_admin'])

        user = User.objects.get(login_name='driver.ali-1')
        self.assertIsNone(user.phone)
        self.assertIsNone(user.telegram_id)
        self.assertFalse(user.is_staff)
        self.assertTrue(user.check_password(PASSWORD))
        self.assertEqual(self.api.post(LOGIN, {'username': 'driver.ali-1', 'password': 'wrong'}, format='json').status_code, 401)
        with override_settings(USERNAME_REGISTRATION_ENABLED=False):
            login = self.api.post(LOGIN, {'username': 'DRIVER.ALI-1', 'password': PASSWORD}, format='json')
        self.assertEqual(login.status_code, 200, login.data)
        self.assertEqual(login.data['user']['id'], user.pk)

    def test_canonical_collision_never_replaces_existing_account(self):
        original = self.register()
        self.assertEqual(original.status_code, 201)
        duplicate = self.register(
            username='DRIVER.ALI-1', password='Different-test-password!',
            password_confirm='Different-test-password!',
        )
        self.assertEqual(duplicate.status_code, 409)
        self.assertEqual(duplicate.data['code'], 'username_already_registered')
        self.assertEqual(User.objects.filter(login_name='driver.ali-1').count(), 1)
        self.assertTrue(User.objects.get(login_name='driver.ali-1').check_password(PASSWORD))
        self.assertEqual(self.register(username='Other.Driver').status_code, 201)
        self.assertEqual(User.objects.filter(phone__isnull=True).count(), 2)

    def test_username_syntax_and_login_identity_are_unambiguous(self):
        for name in ('123driver', 'abc', 'User with spaces', 'логивo', 'Karim', 'a' * 25):
            with self.subTest(name=name):
                self.assertEqual(self.register(username=name).status_code, 400)
        with self.assertRaises(IntegrityError), transaction.atomic():
            User.objects.create(login_name='UPPER')
        response = self.api.post(
            LOGIN, {'username': 'driver.ali-1', 'phone': '998901170001', 'password': PASSWORD}, format='json',
        )
        self.assertEqual(response.status_code, 400)

    def test_legacy_phone_login_is_unchanged_and_number_unclaimable(self):
        phone = '998901170001'
        user = User.objects.create_user(phone=phone, password=PASSWORD, telegram_id=23716)
        unauthorized = self.register(phone=phone, telegram_id=23716)
        self.assertEqual(unauthorized.status_code, 201)
        self.assertIsNone(User.objects.get(login_name='driver.ali-1').phone)
        user.refresh_from_db()
        self.assertEqual(user.phone, phone)
        self.assertEqual(user.telegram_id, 23716)
        login = self.api.post(LOGIN, {'phone': f'+{phone}', 'password': PASSWORD}, format='json')
        self.assertEqual(login.status_code, 200, login.data)
        self.assertEqual(login.data['user']['phone'], phone)
        self.assertIsNone(login.data['user']['username'])

    def test_client_keeps_inn_rules_and_cannot_claim_existing_company(self):
        self.assertEqual(self.register(is_driver=False).status_code, 400)
        previous_owner = User.objects.create_user(phone='998901170002')
        company = Company.objects.create(inn='760000001')
        CompanyMember.objects.create(company=company, user=previous_owner, role=CompanyMember.ROLE_ADMIN)
        rejected = self.register(is_driver=False, company_inn=company.inn)
        self.assertEqual(rejected.status_code, 409)
        self.assertEqual(rejected.data['code'], 'inn_already_registered')
        fresh = self.register(username='client.ali', is_driver=False, company_inn='760000002')
        self.assertEqual(fresh.status_code, 201, fresh.data)
        user = User.objects.get(login_name='client.ali')
        self.assertIsNone(user.phone)
        self.assertFalse(user.is_verified)
        self.assertTrue(user.is_client)
        self.assertFalse(user.is_driver)
        self.assertTrue(CompanyMember.objects.filter(company_id='760000002', user=user).exists())

    def test_client_cannot_access_historical_company_by_switching_inn(self):
        company = Company.objects.create(inn='760000003', bank_account='12345')
        self.assertEqual(self.register(is_driver=False, company_inn=company.inn).status_code, 409)
        registered = self.register(is_driver=False, company_inn='760000004').data
        self.api.credentials(HTTP_AUTHORIZATION=f"Bearer {registered['access']}")
        response = self.api.put('/api/auth/me/', {'company_inn': company.inn}, format='json')
        self.assertEqual(response.status_code, 400)

        # Legacy or staff-written memberships must still govern access to bank data.
        User.objects.filter(pk=registered['user']['id']).update(company_inn=company.inn)
        self.assertIsNone(self.api.get('/api/auth/company/').data['company'])
        self.assertEqual(self.api.get('/api/auth/company/members/').status_code, 403)
        self.assertEqual(self.api.post('/api/auth/company/bootstrap/', {}, format='json').status_code, 403)

    def test_retained_deletion_reference_removes_username(self):
        registered = self.register().data
        user = User.objects.get(pk=registered['user']['id'])
        Payment.objects.create(user=user, amount=100, payment_status='completed', payment_method='mock')
        self.api.credentials(HTTP_AUTHORIZATION=f"Bearer {registered['access']}")
        with self.captureOnCommitCallbacks(execute=True):
            removed = self.api.post(
                '/api/auth/delete-account/', {'confirm': True, 'password': PASSWORD}, format='json',
            )
        self.assertTrue(removed.data['account_removed'])
        user.refresh_from_db()
        self.assertFalse(user.is_active)
        self.assertIsNone(user.login_name)
        self.assertIsNone(user.phone)
        self.assertTrue(Payment.objects.filter(user=user).exists())
        self.api.credentials()
        self.assertEqual(self.register().status_code, 201)
