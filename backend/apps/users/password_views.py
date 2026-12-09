from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from drf_spectacular.utils import extend_schema

from apps.common.services import SMS_PURPOSE_RESET_PASSWORD, password_sms_enabled, verify_sms_code
from apps.common.openapi import PasswordResetRequestSerializer
from apps.users.phone import is_valid_uz_phone, normalize_phone, phone_lookup_variants

User = get_user_model()

RESET_RATE_LIMIT_SECONDS = 300
RESET_RATE_LIMIT_MAX = 5


class ResetPasswordView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(
        request=PasswordResetRequestSerializer,
        responses={200: {'type': 'object'}},
    )
    def post(self, request):
        if getattr(settings, 'TELEGRAM_ONLY_REGISTRATION', True):
            return Response(
                {
                    'error': 'Parolni tiklash o\'rniga Telegram orqali kiring',
                    'code': 'telegram_auth_required',
                },
                status=status.HTTP_410_GONE,
            )
        if not password_sms_enabled():
            return Response(
                {'error': "SMS orqali parolni tiklash mavjud emas", 'code': 'sms_auth_unavailable'},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        phone = normalize_phone(request.data.get('phone'))
        new_password = request.data.get('new_password') or ''
        new_password_confirm = request.data.get('new_password_confirm') or ''
        sms_code = (request.data.get('sms_code') or '').strip()

        if not phone:
            return Response({'error': 'Telefon raqam talab qilinadi'}, status=status.HTTP_400_BAD_REQUEST)
        if not is_valid_uz_phone(phone):
            return Response(
                {'error': 'Telefon raqam formati noto\'g\'ri. Masalan: +998901234567'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(new_password) < 8:
            return Response({'error': 'Parol kamida 8 ta belgidan iborat bo\'lishi kerak'}, status=status.HTTP_400_BAD_REQUEST)
        if new_password != new_password_confirm:
            return Response({'error': 'Parollar mos kelmadi'}, status=status.HTTP_400_BAD_REQUEST)

        rate_key = f'password_reset_rate_{phone}'
        attempts = int(cache.get(rate_key) or 0)
        if attempts >= RESET_RATE_LIMIT_MAX:
            return Response(
                {'error': 'Juda ko\'p urinish. Birozdan keyin qayta urinib ko\'ring.'},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        cache.set(rate_key, attempts + 1, RESET_RATE_LIMIT_SECONDS)

        # Password recovery must always fail closed. Registration may be
        # feature-flagged in legacy deployments, but reset cannot skip proof of
        # phone ownership under any configuration.
        if not sms_code:
            return Response({'error': 'SMS kod talab qilinadi'}, status=status.HTTP_400_BAD_REQUEST)
        if not verify_sms_code(phone, sms_code, SMS_PURPOSE_RESET_PASSWORD):
            return Response({'error': 'Noto\'g\'ri yoki muddati o\'tgan SMS kod'}, status=status.HTTP_400_BAD_REQUEST)

        user = (
            User.objects.filter(phone__in=phone_lookup_variants(phone), is_active=True)
            .order_by('id')
            .first()
        )
        if user is None:
            return Response({'message': 'Agar akkaunt mavjud bo\'lsa, parol yangilandi.'})

        user.set_password(new_password)
        user.save(update_fields=['password'])
        cache.delete(rate_key)
        return Response({'message': 'Parol muvaffaqiyatli yangilandi'})


# ---------------------------------------------------------------------------
# Password for accounts that signed up via Telegram, and the list of enabled sign-in methods.
# ---------------------------------------------------------------------------

from django.contrib.auth.password_validation import validate_password  # noqa: E402
from django.core.exceptions import ValidationError as DjangoValidationError  # noqa: E402
from rest_framework import serializers  # noqa: E402
from rest_framework.permissions import IsAuthenticated  # noqa: E402

SET_PASSWORD_RATE_LIMIT_MAX = 10
SET_PASSWORD_TELEGRAM_MAX_AGE_SECONDS = 3600


class SetPasswordSerializer(serializers.Serializer):
    password = serializers.CharField(write_only=True, min_length=8, max_length=128)
    current_password = serializers.CharField(write_only=True, required=False, allow_blank=True)
    # Fresh Telegram Mini App initData of the same user: lets someone who forgot the password
    # set a new one from inside the bot without the old one.
    telegram_init_data = serializers.CharField(write_only=True, required=False, allow_blank=True)


def _telegram_proof_matches(user, init_data: str) -> bool:
    from apps.users.telegram_webapp import TelegramAuthError, _json_field, verify_signed_payload

    if not init_data or not user.telegram_id:
        return False
    try:
        fields = verify_signed_payload(
            init_data,
            getattr(settings, 'TELEGRAM_BOT_TOKEN', ''),
            SET_PASSWORD_TELEGRAM_MAX_AGE_SECONDS,
        )
        tg_user = _json_field(fields, 'user')
    except TelegramAuthError:
        return False
    return str(tg_user.get('id')) == str(user.telegram_id)


class SetPasswordView(APIView):
    """Set or change the password of the signed-in user (POST /api/auth/set-password/).

    No password yet (Telegram sign-up): the session already proves who the user is.
    Changing an existing password needs the current one or a fresh Telegram signature,
    so a leaked access token alone cannot take over the account.
    """

    permission_classes = [IsAuthenticated]

    @extend_schema(request=SetPasswordSerializer, responses={200: {'type': 'object'}})
    def post(self, request):
        user = request.user
        rate_key = f'set_password:{user.pk}'
        attempts = cache.get(rate_key, 0)
        if attempts >= SET_PASSWORD_RATE_LIMIT_MAX:
            return Response(
                {'error': 'Juda ko\'p urinish. Keyinroq qayta urinib ko\'ring.', 'code': 'rate_limited'},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        cache.set(rate_key, attempts + 1, RESET_RATE_LIMIT_SECONDS)

        serializer = SetPasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if user.has_usable_password():
            current = data.get('current_password') or ''
            proven = (current and user.check_password(current)) or _telegram_proof_matches(
                user, data.get('telegram_init_data') or ''
            )
            if not proven:
                return Response(
                    {'error': 'Joriy parol noto\'g\'ri', 'code': 'current_password_invalid'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        try:
            validate_password(data['password'], user)
        except DjangoValidationError as exc:
            return Response(
                {'error': ' '.join(exc.messages), 'code': 'password_weak'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user.set_password(data['password'])
        user.save(update_fields=['password'])
        cache.delete(rate_key)
        return Response({'has_password': True}, status=status.HTTP_200_OK)


class AuthMethodsView(APIView):
    """Which sign-in methods this server offers (GET /api/auth/methods/), for the apps' login screens."""

    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(responses={200: {'type': 'object'}})
    def get(self, request):
        sms_enabled = password_sms_enabled()
        return Response({
            'password_login': True,
            'telegram_webapp': bool(getattr(settings, 'TELEGRAM_BOT_TOKEN', '')),
            # Password sign-up and SMS reset are only safe when the phone is verified by SMS.
            'password_registration': sms_enabled,
            'username_registration': settings.USERNAME_REGISTRATION_ENABLED,
            'password_reset_sms': sms_enabled,
            'set_password': True,
        })
