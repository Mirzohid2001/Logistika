"""Company membership must never grant admin rights to anyone but the founder."""
from django.test import TestCase
from rest_framework.test import APIClient

from .company import ensure_company_membership
from .models import Company, CompanyMember, User

INN = '301234567'


def make_client(phone, inn=INN):
    return User.objects.create_user(
        phone=phone,
        password='testpass123',
        first_name='C',
        last_name=phone[-3:],
        is_client=True,
        is_driver=False,
        is_verified=True,
        company_inn=inn,
    )


class EnsureCompanyMembershipTests(TestCase):
    def test_founder_becomes_admin(self):
        founder = make_client('998901250001')
        membership = ensure_company_membership(founder, INN)
        self.assertEqual(membership.role, CompanyMember.ROLE_ADMIN)

    def test_newcomer_to_company_with_admin_is_member(self):
        ensure_company_membership(make_client('998901250002'), INN)
        newcomer = make_client('998901250003', inn=None)
        membership = ensure_company_membership(newcomer, INN)
        self.assertEqual(membership.role, CompanyMember.ROLE_MEMBER)

    def test_existing_member_keeps_role(self):
        ensure_company_membership(make_client('998901250004'), INN)
        member = make_client('998901250005', inn=None)
        CompanyMember.objects.create(company_id=INN, user=member, role=CompanyMember.ROLE_MEMBER)
        membership = ensure_company_membership(member, INN)
        self.assertEqual(membership.role, CompanyMember.ROLE_MEMBER)
        self.assertEqual(CompanyMember.objects.filter(company_id=INN, user=member).count(), 1)


class CompanyApiTests(TestCase):
    """users.company_inn is unique, so only one user at a time holds a company's INN."""

    def setUp(self):
        self.admin = make_client('998901250010')
        ensure_company_membership(self.admin, INN)
        self.api = APIClient()

    def _founder_moves_away(self):
        self.admin.company_inn = '308888888'
        self.admin.save(update_fields=['company_inn'])

    def test_bootstrap_keeps_admin(self):
        self.api.force_authenticate(self.admin)
        response = self.api.post('/api/auth/company/bootstrap/', {}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['role'], CompanyMember.ROLE_ADMIN)

    def test_bootstrap_creates_company_for_founder(self):
        founder = make_client('998901250012', inn='309999999')
        self.api.force_authenticate(founder)
        response = self.api.post('/api/auth/company/bootstrap/', {}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['role'], CompanyMember.ROLE_ADMIN)
        self.assertTrue(Company.objects.filter(inn='309999999').exists())

    def test_bootstrap_does_not_take_over_company_with_admin(self):
        """Whoever takes over a freed INN joins as a member, not as a second admin."""
        self._founder_moves_away()
        newcomer = make_client('998901250014')
        self.api.force_authenticate(newcomer)
        response = self.api.post('/api/auth/company/bootstrap/', {}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['role'], CompanyMember.ROLE_MEMBER)

    def test_non_admin_cannot_edit_company_details(self):
        self._founder_moves_away()
        newcomer = make_client('998901250015')
        ensure_company_membership(newcomer, INN)
        self.api.force_authenticate(newcomer)
        response = self.api.patch('/api/auth/company/', {'bank_account': '20208000999999999999'}, format='json')
        self.assertEqual(response.status_code, 403)
        self.assertNotEqual(Company.objects.get(inn=INN).bank_account, '20208000999999999999')

    def test_admin_can_edit_company_details(self):
        self.api.force_authenticate(self.admin)
        response = self.api.patch('/api/auth/company/', {'name': 'Demo LLC'}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(Company.objects.get(inn=INN).name, 'Demo LLC')

    def test_legacy_inn_holder_without_membership_can_edit(self):
        """Accounts from before memberships existed hold the INN but have no membership row."""
        legacy = make_client('998901250016', inn='307777777')
        Company.objects.create(inn='307777777')
        self.api.force_authenticate(legacy)
        response = self.api.patch('/api/auth/company/', {'name': 'Legacy LLC'}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            CompanyMember.objects.get(company_id='307777777', user=legacy).role,
            CompanyMember.ROLE_ADMIN,
        )
