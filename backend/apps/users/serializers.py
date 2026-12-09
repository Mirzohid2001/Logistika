from rest_framework import serializers
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models import Avg, Count
from .login_name import normalize_login_name
from .models import User, DriverDocument, Company, CompanyMember


class LoginRequestSerializer(serializers.Serializer):
    phone = serializers.CharField(required=False, allow_blank=True)
    username = serializers.CharField(required=False, allow_blank=True)
    password = serializers.CharField(write_only=True, trim_whitespace=False)
    device_id = serializers.CharField(required=False, allow_blank=True, max_length=128)

    def validate(self, attrs):
        phone = attrs.get('phone')
        username = attrs.get('username')
        if bool(phone) == bool(username):
            raise serializers.ValidationError('Enter either a phone number or a username.')
        if username:
            try:
                attrs['username'] = normalize_login_name(username)
            except DjangoValidationError as exc:
                raise serializers.ValidationError({'username': exc.messages}) from exc
        return attrs


class RefreshTokenRequestSerializer(serializers.Serializer):
    refresh = serializers.CharField(write_only=True)


class UserDocumentUploadSerializer(serializers.Serializer):
    document_photos = serializers.ListField(
        child=serializers.ImageField(),
        allow_empty=False,
        max_length=5,
    )


class UserReputationSerializer(serializers.ModelSerializer):
    average_rating = serializers.SerializerMethodField()
    total_ratings = serializers.SerializerMethodField()
    complaints_received_count = serializers.SerializerMethodField()
    trust_score = serializers.SerializerMethodField()
    trust_tier = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            'id', 'first_name', 'last_name', 'is_verified',
            'average_rating', 'total_ratings', 'complaints_received_count',
            'trust_score', 'trust_tier',
        ]

    def _trust_cache(self) -> dict:
        context_cache = self.context.get('trust_cache')
        if context_cache is not None:
            return context_cache
        cache = getattr(self, '_trust_cache_dict', None)
        if cache is None:
            cache = {}
            self._trust_cache_dict = cache
        return cache

    def get_average_rating(self, obj):
        cached = self.context.get('reputation_cache', {}).get(obj.pk)
        if cached is not None:
            return cached['average_rating']
        from apps.ratings.models import Rating
        result = Rating.objects.filter(to_user=obj).aggregate(avg=Avg('rating'))
        return round(result['avg'] or 0, 2)

    def get_total_ratings(self, obj):
        cached = self.context.get('reputation_cache', {}).get(obj.pk)
        if cached is not None:
            return cached['total_ratings']
        from apps.ratings.models import Rating
        return Rating.objects.filter(to_user=obj).count()

    def get_complaints_received_count(self, obj):
        cached = self.context.get('reputation_cache', {}).get(obj.pk)
        if cached is not None:
            return cached['complaints_received_count']
        from apps.ratings.models import Complaint
        return Complaint.objects.filter(to_user=obj).count()

    def get_trust_score(self, obj):
        from .trust import get_user_trust
        return get_user_trust(obj, self._trust_cache())['trust_score']

    def get_trust_tier(self, obj):
        from .trust import get_user_trust
        return get_user_trust(obj, self._trust_cache())['trust_tier']


class UserSerializer(serializers.ModelSerializer):
    phone = serializers.SerializerMethodField()
    username = serializers.CharField(source='login_name', allow_null=True, read_only=True)
    marketplace_role = serializers.SerializerMethodField()
    account = serializers.SerializerMethodField()
    average_rating = serializers.SerializerMethodField()
    total_ratings = serializers.SerializerMethodField()
    complaints_received_count = serializers.SerializerMethodField()
    complaints_pending_count = serializers.SerializerMethodField()
    trust_score = serializers.SerializerMethodField()
    trust_tier = serializers.SerializerMethodField()
    subscription = serializers.SerializerMethodField()
    has_expired_documents = serializers.SerializerMethodField()
    expired_document_count = serializers.SerializerMethodField()
    # Accounts created via Telegram have no password until the user sets one.
    has_password = serializers.SerializerMethodField()
    
    class Meta:
        model = User
        fields = [
            'id', 'phone', 'username', 'first_name', 'last_name', 'email', 'avatar',
            'telegram_id', 'telegram_username', 'telegram_photo_url',
            'is_driver', 'is_client', 'marketplace_role',
            'is_operator', 'is_admin', 'is_dispatcher', 'is_updater',
            'is_verified', 'verification_status', 'average_rating', 'total_ratings',
            'complaints_received_count', 'complaints_pending_count',
            'trust_score', 'trust_tier',
            'company_inn', 'is_blocked', 'suspended_until',
            'has_expired_documents', 'expired_document_count',
            'subscription', 'account', 'created_at', 'has_password',
        ]
        read_only_fields = [
            'id', 'is_verified', 'verification_status', 'created_at', 'is_client', 'is_driver',
            'marketplace_role', 'account', 'average_rating', 'total_ratings',
            'complaints_received_count', 'complaints_pending_count', 'company_inn', 'subscription',
            'trust_score', 'trust_tier', 'is_blocked', 'suspended_until',
            'has_expired_documents', 'expired_document_count',
            'telegram_id', 'telegram_username', 'telegram_photo_url', 'has_password',
        ]

    def get_phone(self, obj) -> str:
        return obj.phone or ''

    def get_has_password(self, obj) -> bool:
        return obj.has_usable_password()
    
    def get_average_rating(self, obj):
        from apps.ratings.models import Rating
        result = Rating.objects.filter(to_user=obj).aggregate(avg=Avg('rating'))
        return round(result['avg'] or 0, 2)
    
    def get_total_ratings(self, obj):
        from apps.ratings.models import Rating
        return Rating.objects.filter(to_user=obj).count()

    def get_complaints_received_count(self, obj):
        from apps.ratings.models import Complaint
        return Complaint.objects.filter(to_user=obj).count()

    def get_complaints_pending_count(self, obj):
        from apps.ratings.models import Complaint
        return Complaint.objects.filter(to_user=obj, status__in=('pending', 'in_review')).count()

    def _trust_cache(self) -> dict:
        cache = getattr(self, '_trust_cache_dict', None)
        if cache is None:
            cache = {}
            self._trust_cache_dict = cache
        return cache

    def get_trust_score(self, obj):
        from .trust import get_user_trust
        return get_user_trust(obj, self._trust_cache())['trust_score']

    def get_trust_tier(self, obj):
        from .trust import get_user_trust
        return get_user_trust(obj, self._trust_cache())['trust_tier']

    def _expired_documents(self, obj):
        cached = getattr(obj, '_expired_active_documents_cache', None)
        if cached is not None:
            return cached
        from .document_expiry import get_expired_active_documents
        docs = list(get_expired_active_documents(obj)) if getattr(obj, 'is_driver', False) else []
        obj._expired_active_documents_cache = docs
        return docs

    def get_has_expired_documents(self, obj):
        return bool(self._expired_documents(obj))

    def get_expired_document_count(self, obj):
        return len(self._expired_documents(obj))

    def get_marketplace_role(self, obj):
        from .roles import get_marketplace_role
        return get_marketplace_role(obj)

    def get_subscription(self, obj):
        from apps.subscriptions.services import get_subscription_status_payload
        request = self.context.get('request')
        lang = 'ru'
        if request:
            from apps.common.services import get_language_from_request
            lang = get_language_from_request(request)
        return get_subscription_status_payload(obj, lang=lang)

    def get_account(self, obj):
        from .roles import get_marketplace_role, is_staff_account, requires_subscription
        from apps.subscriptions.services import user_has_active_subscription, get_subscription_status_payload, subscriptions_enforced

        request = self.context.get('request')
        lang = 'ru'
        if request:
            from apps.common.services import get_language_from_request
            lang = get_language_from_request(request)

        role = get_marketplace_role(obj)
        subscription = get_subscription_status_payload(obj, lang=lang)
        needs_sub = requires_subscription(obj) and subscriptions_enforced()
        from apps.subscriptions.services import user_has_marketplace_access
        from apps.subscriptions.trial import get_trial_status_payload
        from .inn import normalize_company_inn

        sub_active = user_has_active_subscription(obj)
        trial = get_trial_status_payload(obj)
        can_access = is_staff_account(obj) or (not needs_sub) or user_has_marketplace_access(obj)
        company_inn_required = obj.is_client and not normalize_company_inn(obj.company_inn)
        from apps.payments.completion_fees import completion_fee_summary

        service_fee = completion_fee_summary(obj)

        return {
            'role': role,
            'is_staff': is_staff_account(obj),
            'subscription_required': needs_sub,
            'subscription_active': sub_active,
            'can_access_platform': can_access,
            'trial': trial,
            'driver_verification_required': role == 'driver' and obj.verification_status != 'approved',
            'company_inn_required': company_inn_required,
            'service_fee_required': service_fee['required'],
            'marketplace_actions_allowed': service_fee['marketplace_actions_allowed'],
            'service_fee': service_fee,
            'subscription': subscription,
        }


class MarketplaceRegistrationSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8, max_length=128, trim_whitespace=False)
    password_confirm = serializers.CharField(write_only=True, max_length=128, trim_whitespace=False)
    device_id = serializers.CharField(write_only=True, required=False, allow_blank=True, max_length=128)
    company_inn = serializers.CharField(write_only=True, required=False, allow_blank=True, max_length=14)
    verified_phone = False

    class Meta:
        model = User
        fields = ('first_name', 'last_name', 'password', 'password_confirm', 'is_driver', 'device_id', 'company_inn')

    def validate(self, attrs):
        from .inn import inn_already_registered, normalize_company_inn, validate_company_inn
        from apps.subscriptions.trial import device_id_required_on_register, normalize_device_id

        if attrs['password'] != attrs['password_confirm']:
            raise serializers.ValidationError({'password': "Passwords don't match"})

        if attrs.get('is_driver', False):
            attrs['company_inn'] = None
        else:
            raw_inn = attrs.get('company_inn', '')
            if not normalize_company_inn(raw_inn):
                raise serializers.ValidationError({'company_inn': 'Korxona STIR raqamini kiriting'})
            try:
                inn = validate_company_inn(raw_inn)
            except ValueError as exc:
                raise serializers.ValidationError({'company_inn': str(exc)}) from exc
            if inn_already_registered(inn):
                raise serializers.ValidationError({
                    'company_inn': "Bu STIR bilan akkaunt allaqachon mavjud. Mavjud akkauntingizga kiring.",
                }, code='inn_already_registered')
            attrs['company_inn'] = inn

        device_id = normalize_device_id(attrs.get('device_id'))
        if device_id_required_on_register() and not device_id:
            raise serializers.ValidationError({
                'device_id': 'Qurilma identifikatori talab qilinadi. Ilovani yangilang.',
            })
        attrs['device_id'] = device_id
        return attrs

    def create(self, validated_data):
        from apps.subscriptions.trial import initialize_marketplace_trial
        from .company import ensure_company_membership
        from .roles import normalize_registration_roles

        device_id = validated_data.pop('device_id', None)
        validated_data.pop('password_confirm')
        password = validated_data.pop('password')
        is_driver = validated_data.pop('is_driver', False)
        validated_data.update(normalize_registration_roles(is_driver=is_driver))
        user = User(**validated_data)
        user.set_password(password)
        user.is_verified = self.verified_phone and user.is_client and not user.is_driver
        user.save()
        initialize_marketplace_trial(user, device_id=device_id)
        if user.company_inn and user.is_client:
            ensure_company_membership(user, user.company_inn)
        return user


class UserRegisterSerializer(MarketplaceRegistrationSerializer):
    # The model also supports username-only accounts, but the SMS flow needs a phone.
    phone = serializers.CharField(max_length=20)
    sms_code = serializers.RegexField(regex=r'^[0-9]{6}$', write_only=True)
    verified_phone = True

    class Meta(MarketplaceRegistrationSerializer.Meta):
        fields = (*MarketplaceRegistrationSerializer.Meta.fields, 'phone', 'email', 'sms_code')

    def validate_phone(self, value):
        from .phone import is_valid_uz_phone, normalize_phone, phone_lookup_variants

        phone = normalize_phone(value)
        if not is_valid_uz_phone(phone):
            raise serializers.ValidationError("Telefon raqam formati noto'g'ri. Masalan: +998901234567")
        if User.objects.filter(phone__in=phone_lookup_variants(value)).exists():
            raise serializers.ValidationError(
                'Bu telefon raqam bilan akkaunt mavjud. Kirish sahifasiga o\'ting.',
                code='phone_already_registered',
            )
        return phone

    def validate(self, attrs):
        from apps.common.services import SMS_PURPOSE_REGISTER, verify_sms_code

        attrs = super().validate(attrs)
        if not verify_sms_code(attrs['phone'], attrs['sms_code'], SMS_PURPOSE_REGISTER):
            raise serializers.ValidationError({'sms_code': "Noto'g'ri yoki muddati o'tgan kod"})
        return attrs

    def create(self, validated_data):
        validated_data.pop('sms_code')
        return super().create(validated_data)


class UsernameRegisterSerializer(MarketplaceRegistrationSerializer):
    username = serializers.CharField(source='login_name', max_length=24)
    first_name = serializers.CharField(max_length=150)
    last_name = serializers.CharField(max_length=150)
    is_driver = serializers.BooleanField()

    class Meta(MarketplaceRegistrationSerializer.Meta):
        fields = (*MarketplaceRegistrationSerializer.Meta.fields, 'username')

    def validate_username(self, value):
        try:
            return normalize_login_name(value)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc

    def validate(self, attrs):
        attrs = super().validate(attrs)
        company_inn = attrs['company_inn']
        if company_inn and Company.objects.filter(pk=company_inn).exists():
            raise serializers.ValidationError({
                'company_inn': "Bu STIR bilan akkaunt allaqachon mavjud. Mavjud akkauntingizga kiring.",
            }, code='inn_already_registered')
        try:
            validate_password(attrs['password'], User(
                login_name=attrs['login_name'], first_name=attrs['first_name'], last_name=attrs['last_name'],
            ))
        except DjangoValidationError as exc:
            raise serializers.ValidationError({'password': exc.messages}) from exc
        return attrs


class UserProfileUpdateSerializer(serializers.ModelSerializer):
    company_inn = serializers.CharField(required=False, allow_blank=True, max_length=14)

    def validate_company_inn(self, value):
        from .inn import inn_already_registered, normalize_company_inn, validate_company_inn

        user = self.instance
        if not user or not user.is_client:
            if normalize_company_inn(value):
                raise serializers.ValidationError('STIR faqat mijozlar uchun')
            return None
        if not normalize_company_inn(value):
            raise serializers.ValidationError('Korxona STIR raqamini kiriting')
        try:
            inn = validate_company_inn(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc
        if inn_already_registered(inn, exclude_user_id=user.id) or (
            user.login_name
            and inn != user.company_inn
            and Company.objects.filter(pk=inn).exists()
            and not CompanyMember.objects.filter(company_id=inn, user=user).exists()
        ):
            raise serializers.ValidationError(
                'Bu STIR bilan akkaunt allaqachon mavjud. Mavjud akkauntingizga kiring.'
            )
        return inn

    def validate_avatar(self, value):
        max_size = 5 * 1024 * 1024  # 5MB
        if value and value.size > max_size:
            raise serializers.ValidationError("Avatar hajmi 5MB dan oshmasligi kerak.")

        content_type = (getattr(value, 'content_type', '') or '').lower()
        allowed_types = {'image/jpeg', 'image/jpg', 'image/png', 'image/webp'}
        if content_type and content_type not in allowed_types:
            raise serializers.ValidationError("Faqat JPG, PNG yoki WEBP formatdagi rasm yuklang.")
        return value

    class Meta:
        model = User
        fields = ['first_name', 'last_name', 'email', 'avatar', 'company_inn']


class FCMTokenSerializer(serializers.Serializer):
    fcm_token = serializers.CharField(max_length=512, required=True)
    device_id = serializers.CharField(max_length=120, required=False, allow_blank=True, default='')
    platform = serializers.CharField(max_length=20, required=False, allow_blank=True, default='')


class DriverDocumentSerializer(serializers.ModelSerializer):
    document_type_name = serializers.CharField(source='get_document_type_display', read_only=True)
    vehicle_number = serializers.CharField(source='vehicle.number', read_only=True)
    driver = UserSerializer(source='user', read_only=True)

    class Meta:
        model = DriverDocument
        fields = [
            'id',
            'user',
            'driver',
            'vehicle',
            'vehicle_number',
            'document_type',
            'document_type_name',
            'document_number',
            'issued_at',
            'expires_at',
            'reminder_sent_at',
            'is_active',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'user', 'reminder_sent_at', 'created_at', 'updated_at', 'driver', 'vehicle_number']
