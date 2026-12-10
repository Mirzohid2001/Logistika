from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.throttling import UserRateThrottle, AnonRateThrottle
from rest_framework_simplejwt.settings import api_settings as jwt_settings
from rest_framework_simplejwt.tokens import RefreshToken
from django.contrib.auth import authenticate
from django.conf import settings
from drf_spectacular.utils import extend_schema
from django.db import IntegrityError, transaction
from django.core.files.storage import default_storage
import logging
import uuid
from apps.common.exceptions import (
    ValidationError,
    AuthenticationError,
    PermissionDeniedError,
    NotFoundError,
    ExternalServiceError,
)
from apps.common.openapi import EmptySerializer
from apps.common.file_validation import VerificationImageError, validate_verification_image
from apps.common.services import get_language_from_request, password_sms_enabled
from .models import User, DriverDocument, Company
from .serializers import (
    UserSerializer,
    UserRegisterSerializer,
    UsernameRegisterSerializer,
    UserProfileUpdateSerializer,
    FCMTokenSerializer,
    DriverDocumentSerializer,
    LoginRequestSerializer,
    RefreshTokenRequestSerializer,
    UserDocumentUploadSerializer,
)
from .inn import inn_already_registered
from .phone import normalize_phone, phone_lookup_variants
from .permissions import IsDriver, IsDispatcherOrUpdater
from .referrals import attach_referrer

logger = logging.getLogger(__name__)


class RegisterThrottle(AnonRateThrottle):
    """Throttle for registration endpoint."""
    scope = 'register'


class LoginThrottle(AnonRateThrottle):
    """Throttle for login endpoint."""
    scope = 'login'


class RegisterView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [RegisterThrottle]

    @extend_schema(request=UserRegisterSerializer, responses={201: UserSerializer})
    def post(self, request):
        if getattr(settings, 'TELEGRAM_ONLY_REGISTRATION', True):
            return Response(
                {
                    'error': 'Yangi akkaunt faqat Telegram orqali yaratiladi',
                    'code': 'telegram_registration_required',
                },
                status=status.HTTP_410_GONE,
            )
        if not password_sms_enabled():
            return Response(
                {'error': "SMS orqali ro'yxatdan o'tish mavjud emas", 'code': 'sms_auth_unavailable'},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        try:
            serializer = UserRegisterSerializer(data=request.data)
            if serializer.is_valid():
                with transaction.atomic():
                    user = serializer.save()
                    attach_referrer(user, request.data.get('referral_code'))
                    refresh = RefreshToken.for_user(user)
                    return Response({
                        'user': UserSerializer(user, context={'request': request}).data,
                        'refresh': str(refresh),
                        'access': str(refresh.access_token),
                    }, status=status.HTTP_201_CREATED)
            raise ValidationError(detail=serializer.errors)
        except ValidationError:
            raise
        except Exception as e:
            raise ValidationError(detail=f'Ro\'yxatdan o\'tishda xatolik: {str(e)}')


class UsernameRegisterView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [RegisterThrottle]
    serializer_class = UsernameRegisterSerializer

    @extend_schema(request=UsernameRegisterSerializer, responses={201: UserSerializer})
    def post(self, request):
        if not settings.USERNAME_REGISTRATION_ENABLED:
            return Response(
                {'error': 'Username registration is currently unavailable.', 'code': 'username_registration_unavailable'},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        serializer = self.serializer_class(data=request.data)
        if not serializer.is_valid():
            if any(
                getattr(message, 'code', None) == 'inn_already_registered'
                for message in serializer.errors.get('company_inn', [])
            ):
                return self._company_already_registered()
            raise ValidationError(detail=serializer.errors)

        login_name = serializer.validated_data['login_name']
        company_inn = serializer.validated_data['company_inn']
        try:
            with transaction.atomic():
                if company_inn:
                    _, created = Company.objects.select_for_update().get_or_create(inn=company_inn)
                    if not created:
                        return self._company_already_registered()
                user = serializer.save()
                refresh = RefreshToken.for_user(user)
                payload = {
                    'user': UserSerializer(user, context={'request': request}).data,
                    'refresh': str(refresh),
                    'access': str(refresh.access_token),
                }
        except IntegrityError:
            if User.objects.filter(login_name=login_name).exists():
                return Response(
                    {'error': 'This username is already in use.', 'code': 'username_already_registered'},
                    status=status.HTTP_409_CONFLICT,
                )
            if company_inn and (
                inn_already_registered(company_inn) or Company.objects.filter(pk=company_inn).exists()
            ):
                return self._company_already_registered()
            raise
        return Response(payload, status=status.HTTP_201_CREATED)

    @staticmethod
    def _company_already_registered():
        return Response(
            {'error': 'An account already exists for this company.', 'code': 'inn_already_registered'},
            status=status.HTTP_409_CONFLICT,
        )


class LoginView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [LoginThrottle]
    serializer_class = LoginRequestSerializer

    @extend_schema(request=LoginRequestSerializer, responses={200: UserSerializer})
    def post(self, request):
        serializer = self.serializer_class(data=request.data)
        serializer.is_valid(raise_exception=True)
        credentials = serializer.validated_data
        password = credentials['password']
        login_name = credentials.get('username')

        try:
            if login_name:
                user = authenticate(request, login_name=login_name, password=password)
                if user is None:
                    raise AuthenticationError(detail="Login yoki parol noto'g'ri")
            else:
                user = None
                for variant in phone_lookup_variants(credentials['phone']):
                    user = authenticate(request, username=variant, password=password)
                    if user is not None:
                        break
                if user is None:
                    raise AuthenticationError(detail="Noto'g'ri telefon raqam yoki parol")

            if user.is_blocked:
                raise PermissionDeniedError(detail='Foydalanuvchi bloklangan')

            device_id = (credentials.get('device_id') or '').strip() or None
            if device_id:
                from apps.subscriptions.trial import ensure_user_trial_initialized
                ensure_user_trial_initialized(user, device_id=device_id)

            refresh = RefreshToken.for_user(user)
            return Response({
                'user': UserSerializer(user, context={'request': request}).data,
                'refresh': str(refresh),
                'access': str(refresh.access_token),
            }, status=status.HTTP_200_OK)
        except (ValidationError, AuthenticationError, PermissionDeniedError):
            raise
        except Exception as e:
            raise AuthenticationError(detail=f'Kirishda xatolik: {str(e)}')


class RefreshTokenView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(
        request=RefreshTokenRequestSerializer,
        responses={200: {'type': 'object', 'properties': {'access': {'type': 'string'}}}, 400: {'type': 'object', 'properties': {'error': {'type': 'string'}}}, 401: {'type': 'object', 'properties': {'error': {'type': 'string'}}}},
        summary="Refresh access token",
        description="Get new access token using refresh token"
    )
    def post(self, request):
        try:
            refresh_token = request.data.get('refresh')
            if not refresh_token:
                raise ValidationError(detail='Refresh token kiritilishi shart')
            
            refresh = RefreshToken(refresh_token)
            user_id = refresh.payload.get(jwt_settings.USER_ID_CLAIM)
            if user_id is None or not User.objects.filter(pk=user_id, is_active=True, is_blocked=False).exists():
                raise AuthenticationError(detail="Noto'g'ri yoki muddati o'tgan refresh token")
            return Response({
                'access': str(refresh.access_token),
            }, status=status.HTTP_200_OK)
        except ValidationError:
            raise
        except Exception as e:
            raise AuthenticationError(detail='Noto\'g\'ri yoki muddati o\'tgan refresh token')


class MeView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = []

    @extend_schema(responses={200: UserSerializer})
    def get(self, request):
        serializer = UserSerializer(request.user, context={'request': request})
        return Response(serializer.data, status=status.HTTP_200_OK)

    @extend_schema(request=UserProfileUpdateSerializer, responses={200: UserSerializer})
    def put(self, request):
        serializer = UserProfileUpdateSerializer(request.user, data=request.data, partial=True)
        if serializer.is_valid():
            serializer.save()
            request.user.refresh_from_db()
            return Response(
                UserSerializer(request.user, context={'request': request}).data,
                status=status.HTTP_200_OK,
            )
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class UserVehiclesView(APIView):
    permission_classes = [IsAuthenticated]
    
    @extend_schema(responses={200: 'apps.vehicles.serializers.VehicleSerializer'})
    def get(self, request):
        from apps.vehicles.models import Vehicle
        from apps.vehicles.serializers import VehicleSerializer
        vehicles = Vehicle.objects.filter(user=request.user)
        serializer = VehicleSerializer(vehicles, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)


class UserEarningsView(APIView):
    permission_classes = [IsAuthenticated]
    
    @extend_schema(responses={200: {'type': 'object', 'properties': {'completed_orders': {'type': 'integer'}, 'total_earnings': {'type': 'number'}}}})
    def get(self, request):
        from apps.orders.financial import driver_earnings_payload

        return Response(driver_earnings_payload(request.user), status=status.HTTP_200_OK)


DOCUMENT_UPLOAD_MESSAGES = {
    'driver_required': {
        'uz': 'Hujjatlarni faqat haydovchi akkaunti yuklashi mumkin',
        'ru': 'Документы может загружать только водитель',
        'en': 'Only a driver account can upload documents',
    },
    'document_files_required': {
        'uz': 'Hujjat rasmlarini tanlang va qayta yuboring',
        'ru': 'Выберите фотографии документов и отправьте их снова',
        'en': 'Select your document photos and upload them again',
    },
    'document_upload_batch_limit': {
        'uz': "Bir so'rovda 5 tadan ortiq hujjat yuborib bo'lmaydi",
        'ru': 'За один раз можно загрузить до пяти фотографий',
        'en': 'You can upload up to five photos at a time',
    },
    'document_upload_account_limit': {
        'uz': "Akkaunt uchun eng ko'pi 10 ta hujjat saqlash mumkin",
        'ru': 'На аккаунте можно хранить до десяти фотографий документов',
        'en': 'You can store up to ten document photos on your account',
    },
    'document_storage_unavailable': {
        'uz': "Hujjat rasmlarini hozir saqlab bo'lmadi. Birozdan keyin qayta urinib ko'ring.",
        'ru': 'Сейчас не удалось сохранить фотографии документов. Повторите попытку позже.',
        'en': 'Your document photos could not be saved. Please try again later.',
    },
}


def _document_upload_error(language, code, status_code):
    return Response({'error': DOCUMENT_UPLOAD_MESSAGES[code][language], 'code': code}, status=status_code)


def _delete_document_uploads(file_paths, user_id):
    for path in file_paths:
        try:
            default_storage.delete(path)
        except Exception:
            logger.exception(
                'Could not remove a verification document upload',
                extra={'event': 'document_upload_cleanup_failed', 'user_id': user_id},
            )


class UserUploadDocumentsView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        request={'multipart/form-data': UserDocumentUploadSerializer},
        responses={200: UserSerializer},
        summary="Upload user documents",
        description="Upload document photos for user verification",
    )
    def post(self, request):
        from .verification import mark_driver_verification_pending, notify_driver_verification_submitted

        language = get_language_from_request(request)
        if not request.user.is_driver:
            return _document_upload_error(language, 'driver_required', status.HTTP_403_FORBIDDEN)

        if not (request.content_type or '').lower().startswith('multipart/form-data'):
            return _document_upload_error(language, 'document_files_required', status.HTTP_400_BAD_REQUEST)

        photos = request.FILES.getlist('document_photos')
        if not photos:
            return _document_upload_error(language, 'document_files_required', status.HTTP_400_BAD_REQUEST)
        if len(photos) > 5:
            return _document_upload_error(language, 'document_upload_batch_limit', status.HTTP_400_BAD_REQUEST)

        try:
            validated_photos = [(photo, validate_verification_image(photo)) for photo in photos]
        except VerificationImageError as exc:
            return Response(
                {'error': exc.localized(language), 'code': 'document_image_invalid'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        uploaded_paths = []
        pending_path = None
        try:
            with transaction.atomic():
                driver = User.objects.select_for_update().get(pk=request.user.pk)
                current_documents = driver.document_photos if isinstance(driver.document_photos, list) else []
                replaced_paths = ()
                if driver.verification_status == 'rejected':
                    replaced_paths = tuple(
                        path for path in current_documents
                        if isinstance(path, str) and path and not path.startswith(('http://', 'https://'))
                    )
                    current_documents = []
                if len(current_documents) + len(photos) > 10:
                    return _document_upload_error(
                        language, 'document_upload_account_limit', status.HTTP_400_BAD_REQUEST,
                    )

                for photo, extension in validated_photos:
                    pending_path = f'documents/{driver.pk}/{uuid.uuid4().hex}.{extension}'
                    uploaded_paths.append(default_storage.save(pending_path, photo))
                    pending_path = None

                driver.document_photos = current_documents + uploaded_paths
                mark_driver_verification_pending(driver, notify=False, save_fields=['document_photos'])
                payload = UserSerializer(driver, context={'request': request}).data
                if replaced_paths:
                    transaction.on_commit(
                        lambda: _delete_document_uploads(replaced_paths, driver.pk), robust=True,
                    )
                transaction.on_commit(lambda: notify_driver_verification_submitted(driver), robust=True)
        except Exception:
            # Storage is outside the DB transaction. A backend can write part of
            # a file before raising, so include the in-progress path.
            if pending_path is not None:
                uploaded_paths.append(pending_path)
            _delete_document_uploads(uploaded_paths, request.user.pk)
            if pending_path is None:
                raise
            logger.exception(
                'Verification document storage write failed',
                extra={'event': 'document_upload_failed', 'user_id': request.user.pk, 'file_count': len(photos)},
            )
            return _document_upload_error(language, 'document_storage_unavailable', status.HTTP_503_SERVICE_UNAVAILABLE)

        return Response(payload, status=status.HTTP_200_OK)


class UpdateFCMTokenView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        request=FCMTokenSerializer,
        responses={200: {'type': 'object', 'properties': {'success': {'type': 'boolean'}, 'message': {'type': 'string'}}}},
        summary="Update FCM token",
        description="Update Firebase Cloud Messaging token for push notifications"
    )
    def post(self, request):
        serializer = FCMTokenSerializer(data=request.data)
        if serializer.is_valid():
            from apps.users.device_tokens import register_device_token

            register_device_token(
                request.user,
                serializer.validated_data['fcm_token'],
                device_id=serializer.validated_data.get('device_id') or '',
                platform=serializer.validated_data.get('platform') or '',
            )
            return Response({
                'success': True,
                'message': 'FCM token updated successfully'
            }, status=status.HTTP_200_OK)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class DriverDocumentListCreateView(APIView):
    serializer_class = DriverDocumentSerializer
    permission_classes = [IsAuthenticated, IsDriver]

    @extend_schema(
        request=DriverDocumentSerializer,
        responses={200: DriverDocumentSerializer(many=True), 201: DriverDocumentSerializer}
    )
    def get(self, request):
        docs = DriverDocument.objects.filter(user=request.user).select_related('vehicle').order_by('expires_at')
        serializer = DriverDocumentSerializer(docs, many=True, context={'request': request})
        return Response(serializer.data, status=status.HTTP_200_OK)

    def post(self, request):
        serializer = DriverDocumentSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        document = serializer.save(user=request.user)
        from .verification import mark_driver_verification_pending
        mark_driver_verification_pending(request.user)
        return Response(
            DriverDocumentSerializer(document, context={'request': request}).data,
            status=status.HTTP_201_CREATED
        )


class DriverDocumentDetailView(APIView):
    permission_classes = [IsAuthenticated, IsDriver]

    @extend_schema(request=DriverDocumentSerializer, responses={200: DriverDocumentSerializer})
    def put(self, request, pk):
        try:
            document = DriverDocument.objects.get(pk=pk, user=request.user)
        except DriverDocument.DoesNotExist:
            raise NotFoundError(detail='Driver document topilmadi')
        serializer = DriverDocumentSerializer(document, data=request.data, partial=True, context={'request': request})
        serializer.is_valid(raise_exception=True)
        serializer.save()
        from .verification import mark_driver_verification_pending
        mark_driver_verification_pending(request.user)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @extend_schema(responses={204: None})
    def delete(self, request, pk):
        try:
            document = DriverDocument.objects.get(pk=pk, user=request.user)
        except DriverDocument.DoesNotExist:
            raise NotFoundError(detail='Driver document topilmadi')
        document.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class DriverDocumentMonitoringView(APIView):
    permission_classes = [IsAuthenticated, IsDispatcherOrUpdater]

    @extend_schema(
        parameters=[
            {'name': 'days', 'in': 'query', 'required': False, 'schema': {'type': 'integer'}},
            {'name': 'severity', 'in': 'query', 'required': False, 'schema': {'type': 'string', 'enum': ['expired', 'soon', 'all']}},
            {'name': 'document_type', 'in': 'query', 'required': False, 'schema': {'type': 'string'}},
        ],
        responses={200: {'type': 'object'}}
    )
    def get(self, request):
        from django.utils import timezone
        from datetime import timedelta

        days = int(request.query_params.get('days', 30))
        severity = request.query_params.get('severity', 'all')
        document_type = request.query_params.get('document_type')
        today = timezone.now().date()
        warning_date = today + timedelta(days=max(days, 1))

        queryset = DriverDocument.objects.select_related('user', 'vehicle').filter(
            is_active=True,
            user__is_driver=True,
            expires_at__lte=warning_date,
        )
        if document_type:
            queryset = queryset.filter(document_type=document_type)

        items = []
        for doc in queryset.order_by('expires_at')[:500]:
            days_left = (doc.expires_at - today).days
            status_label = 'expired' if days_left < 0 else 'soon'
            if severity != 'all' and status_label != severity:
                continue
            items.append({
                'id': doc.id,
                'driver_id': doc.user_id,
                'driver_name': f"{doc.user.first_name} {doc.user.last_name}".strip(),
                'driver_phone': doc.user.phone,
                'document_type': doc.document_type,
                'document_type_name': doc.get_document_type_display(),
                'document_number': doc.document_number,
                'expires_at': doc.expires_at.isoformat(),
                'days_left': days_left,
                'status': status_label,
                'vehicle_number': doc.vehicle.number if doc.vehicle else None,
            })

        return Response({
            'count': len(items),
            'expired_count': len([x for x in items if x['status'] == 'expired']),
            'soon_count': len([x for x in items if x['status'] == 'soon']),
            'items': items,
        }, status=status.HTTP_200_OK)
