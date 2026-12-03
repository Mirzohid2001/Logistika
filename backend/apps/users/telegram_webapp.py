"""Telegram Mini App (WebApp) authentication.

The Mini App receives a signed ``initData`` string from Telegram. We verify its
HMAC with the bot token (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app),
then log the user in by Telegram ID. A first-time user additionally shares
their phone through ``Telegram.WebApp.requestContact``; the returned contact
payload is signed the same way, so the phone number is trusted just like the
verified phone in the OIDC flow.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import time
from urllib.parse import parse_qsl

from django.conf import settings
from django.db import transaction
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from apps.users.models import User
from apps.users.phone import is_valid_uz_phone, normalize_phone
from apps.users.referrals import referral_code_from_start_param
from apps.users.serializers import UserSerializer
from apps.users.telegram_views import (
    TelegramAuthError,
    TelegramAuthStartSerializer,
    TelegramAuthThrottle,
    _find_or_create_user,
    _link_identity,
)


def _webapp_secret(bot_token: str) -> bytes:
    return hmac.new(b'WebAppData', bot_token.encode('utf-8'), hashlib.sha256).digest()


def verify_signed_payload(raw: str, bot_token: str, max_age_seconds: int) -> dict:
    """Validate a Telegram WebApp signed query string and return its fields."""
    if not raw or not bot_token:
        raise TelegramAuthError('init_data_missing')
    try:
        pairs = parse_qsl(raw, keep_blank_values=True, strict_parsing=True)
    except ValueError as exc:
        raise TelegramAuthError('init_data_invalid') from exc

    fields = dict(pairs)
    # Every field except ``hash`` (including ``signature``) is part of the signed data.
    received_hash = fields.pop('hash', '')
    if not received_hash:
        raise TelegramAuthError('init_data_invalid')

    data_check_string = '\n'.join(f'{key}={fields[key]}' for key in sorted(fields))
    expected = hmac.new(
        _webapp_secret(bot_token), data_check_string.encode('utf-8'), hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(expected, received_hash):
        raise TelegramAuthError('init_data_invalid')

    try:
        auth_date = int(fields.get('auth_date', '0'))
    except ValueError as exc:
        raise TelegramAuthError('init_data_invalid') from exc
    now = int(time.time())
    if auth_date <= 0 or now - auth_date > max_age_seconds or auth_date - now > 60:
        raise TelegramAuthError('init_data_expired')
    return fields


def _json_field(fields: dict, name: str) -> dict:
    try:
        value = json.loads(fields.get(name) or '')
    except ValueError as exc:
        raise TelegramAuthError('init_data_invalid') from exc
    if not isinstance(value, dict):
        raise TelegramAuthError('init_data_invalid')
    return value


def _webapp_identity(tg_user: dict, phone: str | None) -> dict:
    try:
        telegram_id = int(tg_user['id'])
    except (KeyError, TypeError, ValueError) as exc:
        raise TelegramAuthError('identity_missing') from exc
    if telegram_id <= 0:
        raise TelegramAuthError('identity_invalid')
    return {
        'telegram_id': telegram_id,
        'phone': phone,
        'first_name': (str(tg_user.get('first_name') or '').strip() or 'Telegram')[:150],
        'last_name': str(tg_user.get('last_name') or '').strip()[:150],
        'telegram_username': str(tg_user.get('username') or '').lstrip('@')[:64],
        'telegram_photo_url': str(tg_user.get('photo_url') or '')[:1000],
    }


class TelegramWebAppAuthSerializer(TelegramAuthStartSerializer):
    init_data = serializers.CharField(max_length=8192)
    contact = serializers.CharField(required=False, allow_blank=True, max_length=4096)


class TelegramWebAppAuthView(APIView):
    """Log in (or register) a Telegram Mini App user and return JWT tokens."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [TelegramAuthThrottle]

    @extend_schema(
        request=TelegramWebAppAuthSerializer,
        summary='Telegram Mini App login/registration via signed initData',
        tags=['Authentication'],
    )
    def post(self, request):
        bot_token = settings.TELEGRAM_BOT_TOKEN
        if not bot_token:
            return _error('telegram_webapp_unavailable', status.HTTP_503_SERVICE_UNAVAILABLE)

        serializer = TelegramWebAppAuthSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        flow = serializer.validated_data
        max_age = settings.TELEGRAM_WEBAPP_AUTH_MAX_AGE_SECONDS

        try:
            init_fields = verify_signed_payload(flow['init_data'], bot_token, max_age)
            tg_user = _json_field(init_fields, 'user')
            phone = None
            if flow.get('contact'):
                # requestContact results are short-lived; allow 10 minutes.
                contact_fields = verify_signed_payload(flow['contact'], bot_token, 600)
                contact = _json_field(contact_fields, 'contact')
                if str(contact.get('user_id')) != str(tg_user.get('id')):
                    raise TelegramAuthError('contact_mismatch')
                phone = normalize_phone(contact.get('phone_number'))
                if not is_valid_uz_phone(phone):
                    raise TelegramAuthError('phone_invalid')
            identity = _webapp_identity(tg_user, phone)

            with transaction.atomic():
                user = (
                    User.objects.select_for_update()
                    .filter(telegram_id=identity['telegram_id'])
                    .first()
                )
                if user is not None:
                    user = _link_identity(user, identity)
                elif phone is None:
                    # Unknown Telegram account: the Mini App must ask for the contact.
                    raise TelegramAuthError('phone_required')
                else:
                    # Invite code: explicit body field wins, else Telegram's signed start_param.
                    flow = {
                        **flow,
                        'referral_code': flow.get('referral_code')
                        or referral_code_from_start_param(init_fields.get('start_param')),
                    }
                    user = _find_or_create_user(identity, flow)
        except TelegramAuthError as exc:
            http_status = {
                'phone_required': status.HTTP_409_CONFLICT,
                'account_not_found': status.HTTP_404_NOT_FOUND,
                'account_blocked': status.HTTP_403_FORBIDDEN,
            }.get(exc.code, status.HTTP_400_BAD_REQUEST)
            return _error(exc.code, http_status)

        refresh = RefreshToken.for_user(user)
        return Response({
            'user': UserSerializer(user, context={'request': request}).data,
            'refresh': str(refresh),
            'access': str(refresh.access_token),
        })


def _error(code: str, http_status: int) -> Response:
    return Response({'error': code, 'code': code}, status=http_status)
