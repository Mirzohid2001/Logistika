from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from apps.common.services import (
    SMS_PURPOSE_RESET_PASSWORD,
    SMS_PURPOSES,
    generate_sms_code,
    password_sms_enabled,
    save_sms_code,
    send_sms_code,
    verify_sms_code,
)
from apps.users.phone import is_valid_uz_phone, normalize_phone


class SMSCodeRequestSerializer(serializers.Serializer):
    phone = serializers.CharField()
    purpose = serializers.ChoiceField(choices=SMS_PURPOSES, default=SMS_PURPOSE_RESET_PASSWORD)

    def validate_phone(self, value):
        phone = normalize_phone(value)
        if not is_valid_uz_phone(phone):
            raise serializers.ValidationError("Telefon raqam formati noto'g'ri. Masalan: +998901234567")
        return phone


class SMSCodeVerificationSerializer(SMSCodeRequestSerializer):
    code = serializers.RegexField(regex=r'^[0-9]{6}$')


class SMSThrottle(AnonRateThrottle):
    scope = 'sms'


def _sms_unavailable():
    return Response(
        {'error': 'SMS orqali tasdiqlash mavjud emas', 'code': 'sms_auth_unavailable'},
        status=status.HTTP_503_SERVICE_UNAVAILABLE,
    )


class SendSMSCodeView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [SMSThrottle]
    serializer_class = SMSCodeRequestSerializer

    @extend_schema(
        request=SMSCodeRequestSerializer,
        responses={200: {'type': 'object', 'properties': {'message': {'type': 'string'}}}},
    )
    def post(self, request):
        if not password_sms_enabled():
            return _sms_unavailable()

        serializer = self.serializer_class(data=request.data)
        serializer.is_valid(raise_exception=True)
        phone = serializer.validated_data['phone']
        purpose = serializer.validated_data['purpose']
        code = generate_sms_code()
        if not send_sms_code(phone, code):
            return Response({'error': 'Failed to send SMS code'}, status=status.HTTP_502_BAD_GATEWAY)

        save_sms_code(phone, code, purpose)
        return Response({'message': 'SMS code sent successfully'}, status=status.HTTP_200_OK)


class VerifySMSView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [SMSThrottle]
    serializer_class = SMSCodeVerificationSerializer

    @extend_schema(
        request=SMSCodeVerificationSerializer,
        responses={200: {'type': 'object', 'properties': {'message': {'type': 'string'}}}},
    )
    def post(self, request):
        if not password_sms_enabled():
            return _sms_unavailable()

        serializer = self.serializer_class(data=request.data)
        serializer.is_valid(raise_exception=True)
        if verify_sms_code(**serializer.validated_data, consume=False):
            return Response({'message': 'Code verified successfully'}, status=status.HTTP_200_OK)

        return Response({'error': 'Invalid code'}, status=status.HTTP_400_BAD_REQUEST)
