from rest_framework import serializers
from .models import Country, City
from apps.common.services import get_language_from_request


def _request_lang(serializer):
    """Language of the current request.

    Nested serializers (e.g. a city inside an advertisement) only see the request
    through the root serializer's context at serialization time, not in __init__.
    """
    request = serializer.context.get('request') if serializer.context else None
    if request is not None:
        return get_language_from_request(request)
    return getattr(serializer, 'lang', 'ru')


class CountrySerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.lang = 'ru'
        if 'context' in kwargs and 'request' in kwargs['context']:
            self.lang = get_language_from_request(kwargs['context']['request'])

    def get_name(self, obj):
        return getattr(obj, f'name_{_request_lang(self)}', obj.name_ru)

    class Meta:
        model = Country
        fields = ['id', 'name', 'code']


class CitySerializer(serializers.ModelSerializer):
    country = serializers.SerializerMethodField()
    country_id = serializers.PrimaryKeyRelatedField(queryset=Country.objects.all(), source='country', write_only=True)
    name = serializers.SerializerMethodField()
    
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.lang = 'ru'
        if 'context' in kwargs and 'request' in kwargs['context']:
            self.lang = get_language_from_request(kwargs['context']['request'])

    def get_name(self, obj):
        return getattr(obj, f'name_{_request_lang(self)}', obj.name_ru)
    
    def get_country(self, obj):
        if hasattr(obj, 'country'):
            context = self.context
            return CountrySerializer(obj.country, context=context).data
        return None

    class Meta:
        model = City
        fields = ['id', 'country', 'country_id', 'name', 'latitude', 'longitude']
        read_only_fields = ['latitude', 'longitude']

