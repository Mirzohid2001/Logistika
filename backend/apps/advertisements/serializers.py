from rest_framework import serializers
from django.db.models import Q
from .models import Advertisement, AdvertisementExecution, FavoriteAdvertisement, SavedSearch
from apps.locations.serializers import CountrySerializer, CitySerializer
from apps.common.services import get_language_from_request
from apps.common.moderation import objectionable_text
from apps.users.serializers import UserReputationSerializer


class AdvertisementListSerializer(serializers.ModelSerializer):
    departure_country = serializers.SerializerMethodField()
    departure_city = CitySerializer(read_only=True)
    destination_country = serializers.SerializerMethodField()
    destination_city = CitySerializer(read_only=True)
    title = serializers.SerializerMethodField()
    is_favorite = serializers.SerializerMethodField()
    is_fragile = serializers.SerializerMethodField()
    client_user = UserReputationSerializer(source='client', read_only=True)
    
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.lang = 'ru'
        if 'context' in kwargs and 'request' in kwargs['context']:
            self.lang = get_language_from_request(kwargs['context']['request'])

    def get_title(self, obj):
        return getattr(obj, f'title_{self.lang}', obj.title_ru)
    
    def get_departure_country(self, obj):
        if obj.departure_city and obj.departure_city.country:
            return CountrySerializer(obj.departure_city.country, context=self.context).data
        return None
    
    def get_destination_country(self, obj):
        if obj.destination_city and obj.destination_city.country:
            return CountrySerializer(obj.destination_city.country, context=self.context).data
        return None
    
    def get_is_favorite(self, obj):
        annotated = getattr(obj, '_is_favorite', None)
        if annotated is not None:
            return bool(annotated)
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            return FavoriteAdvertisement.objects.filter(user=request.user, advertisement=obj).exists()
        return False

    def get_is_fragile(self, obj):
        return obj.cargo_category == 'fragile'

    class Meta:
        model = Advertisement
        fields = [
            'id', 'photo', 'title', 'proposed_cost', 'currency', 'weight', 'cargo_category', 'is_fragile',
            'required_body_type', 'requires_adr', 'requires_reefer', 'is_heavy',
            'pickup_window_start', 'pickup_window_end', 'delivery_deadline',
            'departure_country', 'departure_city', 'destination_country', 'destination_city',
            'is_closed', 'is_favorite', 'client_user', 'source', 'created_at',
        ]


class AdvertisementDetailSerializer(serializers.ModelSerializer):
    departure_country = serializers.SerializerMethodField()
    departure_city = CitySerializer(read_only=True)
    destination_country = serializers.SerializerMethodField()
    destination_city = CitySerializer(read_only=True)
    title = serializers.SerializerMethodField()
    description = serializers.SerializerMethodField()
    is_fragile = serializers.SerializerMethodField()
    client_user = UserReputationSerializer(source='client', read_only=True)
    private_details_visible = serializers.SerializerMethodField()

    PRIVATE_FIELDS = (
        'contact_name',
        'contact_phone',
        'receiver_name',
        'receiver_phone',
        'route_stops',
        'departure_address',
        'destination_address',
    )
    
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.lang = 'ru'
        if 'context' in kwargs and 'request' in kwargs['context']:
            self.lang = get_language_from_request(kwargs['context']['request'])

    def get_title(self, obj):
        return getattr(obj, f'title_{self.lang}', obj.title_ru)

    def get_description(self, obj):
        return getattr(obj, f'description_{self.lang}', obj.description_ru)

    def get_is_fragile(self, obj):
        return obj.cargo_category == 'fragile'
    
    def get_departure_country(self, obj):
        if obj.departure_city and obj.departure_city.country:
            return CountrySerializer(obj.departure_city.country, context=self.context).data
        return None
    
    def get_destination_country(self, obj):
        if obj.destination_city and obj.destination_city.country:
            return CountrySerializer(obj.destination_city.country, context=self.context).data
        return None

    def get_private_details_visible(self, obj):
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        if not user or not user.is_authenticated:
            return False
        if user.pk == obj.client_id or user.is_staff or user.is_superuser:
            return True
        if obj.source:
            # Imported loads: the original post was public; the contact is how drivers take it.
            return True
        if any(
            getattr(user, flag, False)
            for flag in ('is_admin', 'is_operator', 'is_dispatcher', 'is_updater')
        ):
            return True
        from apps.orders.models import Order
        return Order.objects.filter(advertisement_id=obj.pk).filter(
            Q(client_id=user.pk) | Q(driver_id=user.pk)
        ).exists()

    def to_representation(self, instance):
        representation = super().to_representation(instance)
        if not representation['private_details_visible']:
            for field_name in self.PRIVATE_FIELDS:
                representation.pop(field_name, None)
        return representation

    class Meta:
        model = Advertisement
        fields = [
            'id', 'client', 'photo', 'title', 'description', 'proposed_cost', 'currency', 'weight',
            'cargo_category', 'is_fragile', 'volume_m3', 'units_count',
            'pickup_window_start', 'pickup_window_end', 'delivery_deadline',
            'contact_name', 'contact_phone', 'receiver_name', 'receiver_phone',
            'special_requirements', 'required_body_type', 'requires_adr', 'requires_reefer', 'is_heavy',
            'route_preference', 'route_stops',
            'departure_address', 'departure_country', 'departure_city',
            'destination_address', 'destination_country', 'destination_city',
            'is_closed', 'client_user', 'private_details_visible', 'source', 'source_url',
            'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'client', 'source', 'source_url', 'created_at', 'updated_at']


class AdvertisementCreateSerializer(serializers.ModelSerializer):
    route_stops = serializers.ListField(child=serializers.DictField(), required=False, allow_empty=True)

    def contains_objectionable_content(self):
        data = self.validated_data
        text_fields = (
            'title_ru', 'title_uz', 'title_en', 'description_ru', 'description_uz', 'description_en',
            'departure_address', 'destination_address', 'contact_name', 'receiver_name',
        )
        stop_text = (
            stop[field] for stop in data.get('route_stops', []) for field in ('label', 'address')
        )
        return objectionable_text(
            *(data.get(field) for field in text_fields),
            *(str(requirement) for requirement in data.get('special_requirements', [])),
            *stop_text,
        )

    def validate_route_stops(self, value):
        if not value:
            return []
        if len(value) < 2:
            raise serializers.ValidationError('Marshrutda kamida 2 ta nuqta bo\'lishi kerak')
        if len(value) > 20:
            raise serializers.ValidationError('Marshrutda 20 tadan ortiq nuqta bo\'lmasligi kerak')
        normalized = []
        for index, stop in enumerate(value, start=1):
            address = str(stop.get('address') or '').strip()
            if not address:
                raise serializers.ValidationError(f'{index}-nuqta manzili majburiy')
            stop_type = stop.get('stop_type') or ('pickup' if index == 1 else 'delivery')
            if stop_type not in ('pickup', 'delivery'):
                raise serializers.ValidationError(f'{index}-nuqta turi noto\'g\'ri')
            normalized.append({
                'sequence': int(stop.get('sequence') or index),
                'stop_type': stop_type,
                'label': str(stop.get('label') or f'Stop {index}'),
                'address': address,
                'lat': stop.get('lat'),
                'lng': stop.get('lng'),
            })
        normalized.sort(key=lambda item: item['sequence'])
        if normalized[0]['stop_type'] != 'pickup':
            normalized[0]['stop_type'] = 'pickup'
        if normalized[-1]['stop_type'] != 'delivery':
            normalized[-1]['stop_type'] = 'delivery'
        return normalized

    class Meta:
        model = Advertisement
        fields = [
            'photo', 'title_ru', 'title_en', 'title_uz',
            'description_ru', 'description_en', 'description_uz',
            'proposed_cost', 'currency', 'weight', 'cargo_category', 'volume_m3', 'units_count',
            'pickup_window_start', 'pickup_window_end', 'delivery_deadline',
            'contact_name', 'contact_phone', 'receiver_name', 'receiver_phone',
            'special_requirements', 'required_body_type', 'requires_adr', 'requires_reefer', 'is_heavy',
            'route_preference', 'route_stops',
            'departure_address', 'departure_city', 'destination_address', 'destination_city'
        ]

    def validate(self, attrs):
        proposed_cost = attrs.get('proposed_cost', getattr(self.instance, 'proposed_cost', None))
        from apps.payments.balances import prepaid_balances_enabled

        if proposed_cost is None and prepaid_balances_enabled():
            raise serializers.ValidationError({'proposed_cost': 'Buyurtma narxi majburiy'})
        if proposed_cost is not None and proposed_cost <= 0:
            raise serializers.ValidationError({'proposed_cost': 'Buyurtma narxi 0 dan katta bo\'lishi kerak'})
        currency = str(attrs.get('currency', getattr(self.instance, 'currency', 'UZS')) or 'UZS').upper()
        if currency not in ('UZS', 'USD'):
            raise serializers.ValidationError({'currency': 'Faqat UZS yoki USD valyutasi qo\'llab-quvvatlanadi'})
        attrs['currency'] = currency
        reqs = list(attrs.get('special_requirements') or getattr(self.instance, 'special_requirements', None) or [])
        if attrs.get('requires_reefer') or 'refrigerated' in reqs:
            attrs['requires_reefer'] = True
            if 'refrigerated' not in reqs:
                reqs.append('refrigerated')
        if attrs.get('requires_adr') or 'dangerous' in reqs:
            attrs['requires_adr'] = True
            if 'dangerous' not in reqs:
                reqs.append('dangerous')
        attrs['special_requirements'] = reqs
        return attrs


class FavoriteAdvertisementSerializer(serializers.ModelSerializer):
    advertisement = serializers.SerializerMethodField()
    
    class Meta:
        model = FavoriteAdvertisement
        fields = ['id', 'advertisement', 'created_at']
        read_only_fields = ['id', 'created_at']
    
    def get_advertisement(self, obj):
        serializer = AdvertisementListSerializer(obj.advertisement, context=self.context)
        return serializer.data


class SavedSearchSerializer(serializers.ModelSerializer):
    departure_city = CitySerializer(read_only=True)
    destination_city = CitySerializer(read_only=True)
    
    class Meta:
        model = SavedSearch
        fields = ['id', 'name', 'query', 'departure_city', 'destination_city', 'min_weight', 'max_weight', 'min_cost', 'max_cost', 'filters', 'alerts_enabled', 'created_at', 'updated_at']
        read_only_fields = ['id', 'created_at', 'updated_at']


class SavedSearchCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = SavedSearch
        fields = ['name', 'query', 'departure_city', 'destination_city', 'min_weight', 'max_weight', 'min_cost', 'max_cost', 'filters', 'alerts_enabled']
