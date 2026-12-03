"""Referral codes ("invite a friend").

Every user gets a stable 8-character code, generated lazily on first request.
A referrer is attached only when a NEW account is created (Mini App auth,
mobile Telegram OIDC, classic register); existing users are never re-attributed.
Rewards are granted manually by the team for now.
"""
from __future__ import annotations

import logging
import secrets

from django.db import IntegrityError, transaction
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.users.models import User

logger = logging.getLogger(__name__)

CODE_LENGTH = 8
# No 0/O/1/I/L: codes are sometimes typed by hand.
CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
START_PARAM_PREFIX = 'ref_'
INVITED_LIST_LIMIT = 50


def generate_code() -> str:
    return ''.join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))


def normalize_code(raw) -> str:
    code = str(raw or '').strip()
    if code.lower().startswith(START_PARAM_PREFIX):
        code = code[len(START_PARAM_PREFIX):]
    return code.upper()[:16]


def ensure_referral_code(user: User) -> str:
    if user.referral_code:
        return user.referral_code
    for _ in range(10):
        code = generate_code()
        try:
            with transaction.atomic():
                updated = User.objects.filter(pk=user.pk, referral_code__isnull=True).update(referral_code=code)
        except IntegrityError:
            continue  # collision with another user's code
        if not updated:
            # Someone else (parallel request) already assigned one.
            user.referral_code = User.objects.values_list('referral_code', flat=True).get(pk=user.pk)
        else:
            user.referral_code = code
        if user.referral_code:
            return user.referral_code
    raise RuntimeError('Could not allocate a referral code')


def start_param_for(code: str) -> str:
    return f'{START_PARAM_PREFIX}{code}'


def referral_link(code: str) -> str:
    from apps.notifications.telegram_bot import startapp_link

    return startapp_link(start_param_for(code))


def find_referrer(raw_code) -> User | None:
    code = normalize_code(raw_code)
    if not code:
        return None
    return User.objects.filter(referral_code=code).first()


def attach_referrer(new_user: User, raw_code) -> bool:
    """Attach a referrer to a freshly created account. Unknown/self codes are ignored."""
    try:
        if not raw_code or new_user is None or new_user.referred_by_id:
            return False
        referrer = find_referrer(raw_code)
        if referrer is None or referrer.pk == new_user.pk:
            return False
        updated = User.objects.filter(pk=new_user.pk, referred_by__isnull=True).update(referred_by=referrer)
        if updated:
            new_user.referred_by = referrer
        return bool(updated)
    except Exception:
        logger.exception('Referral attach failed', extra={'event': 'referral_attach_failed'})
        return False


def referral_code_from_start_param(start_param) -> str:
    value = str(start_param or '').strip()
    if value.lower().startswith(START_PARAM_PREFIX):
        return value[len(START_PARAM_PREFIX):]
    return ''


class InvitedUserSerializer(serializers.Serializer):
    first_name = serializers.CharField()
    joined_at = serializers.DateTimeField()


class ReferralResponseSerializer(serializers.Serializer):
    code = serializers.CharField()
    start_param = serializers.CharField()
    link = serializers.URLField()
    invited_count = serializers.IntegerField()
    invited = InvitedUserSerializer(many=True)


class ReferralView(APIView):
    permission_classes = [IsAuthenticated]
    serializer_class = ReferralResponseSerializer

    @extend_schema(responses={200: ReferralResponseSerializer}, summary='My referral code and invited users', tags=['Authentication'])
    def get(self, request):
        user = request.user
        code = ensure_referral_code(user)
        invited_qs = User.objects.filter(referred_by=user)
        invited = [
            {'first_name': first_name or '', 'joined_at': joined_at}
            for first_name, joined_at in invited_qs.order_by('-created_at', '-id').values_list(
                'first_name', 'created_at',
            )[:INVITED_LIST_LIMIT]
        ]
        payload = {
            'code': code,
            'start_param': start_param_for(code),
            'link': referral_link(code),
            'invited_count': invited_qs.count(),
            'invited': invited,
        }
        return Response(ReferralResponseSerializer(payload).data)
