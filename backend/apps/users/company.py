"""Company membership rules shared by registration, Telegram sign-up and the company API."""
from django.db import transaction

from .models import Company, CompanyMember


def ensure_company_membership(user, inn: str) -> CompanyMember:
    """Attach ``user`` to the company with ``inn`` without ever escalating privileges.

    - An existing membership is returned unchanged (a member never becomes admin here).
    - A new member becomes admin only if the company has no admin yet (i.e. they founded it);
      otherwise they join as an ordinary member and an admin can promote them.
    """
    with transaction.atomic():
        company, _ = Company.objects.select_for_update().get_or_create(inn=inn)
        membership = CompanyMember.objects.filter(company=company, user=user).first()
        if membership:
            return membership
        has_admin = CompanyMember.objects.filter(company=company, role=CompanyMember.ROLE_ADMIN).exists()
        return CompanyMember.objects.create(
            company=company,
            user=user,
            role=CompanyMember.ROLE_MEMBER if has_admin else CompanyMember.ROLE_ADMIN,
        )


def is_company_admin(user) -> bool:
    if not user.company_inn:
        return False
    return CompanyMember.objects.filter(
        company_id=user.company_inn,
        user=user,
        role=CompanyMember.ROLE_ADMIN,
    ).exists()
