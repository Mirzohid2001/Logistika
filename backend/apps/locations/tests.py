from django.test import TestCase
from rest_framework.test import APIClient
from rest_framework import status
from .models import Country, City


class LocationModelTest(TestCase):
    def setUp(self):
        self.country = Country.objects.create(
            name_ru='Узбекистан', name_en='Uzbekistan', name_uz='O\'zbekiston', code='L1',
        )
        self.city = City.objects.create(
            country=self.country,
            name_ru='Ташкент',
            name_en='Tashkent',
            name_uz='Toshkent'
        )

    def test_country_creation(self):
        self.assertEqual(self.country.name_ru, 'Узбекистан')
        self.assertEqual(self.country.code, 'L1')

    def test_city_creation(self):
        self.assertEqual(self.city.name_ru, 'Ташкент')
        self.assertEqual(self.city.country, self.country)


class LocationAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.country = Country.objects.create(
            name_ru='Узбекистан', name_en='Uzbekistan', name_uz='O\'zbekiston', code='L2',
        )
        self.city = City.objects.create(
            country=self.country,
            name_ru='Ташкент',
            name_en='Tashkent',
            name_uz='Toshkent'
        )

    def test_get_countries(self):
        url = '/api/locations/countries/?q=L2'
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)
        self.assertIn('name', response.data[0])

    def test_get_cities(self):
        url = f'/api/locations/cities/?country_id={self.country.id}'
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)
        self.assertIn('name', response.data[0])

    def test_get_cities_by_country(self):
        url = f'/api/locations/cities/?country_id={self.country.id}'
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)

    def test_country_language_support_ru(self):
        url = '/api/locations/countries/?lang=ru&q=L2'
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data[0]['name'], 'Узбекистан')

    def test_country_language_support_en(self):
        url = '/api/locations/countries/?lang=en&q=L2'
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data[0]['name'], 'Uzbekistan')

    def test_country_language_support_uz(self):
        url = '/api/locations/countries/?lang=uz&q=L2'
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data[0]['name'], 'O\'zbekiston')

    def test_city_language_support_ru(self):
        url = f'/api/locations/cities/?lang=ru&country_id={self.country.id}'
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data[0]['name'], 'Ташкент')

    def test_city_language_support_en(self):
        url = f'/api/locations/cities/?lang=en&country_id={self.country.id}'
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data[0]['name'], 'Tashkent')

    def test_city_language_support_uz(self):
        url = f'/api/locations/cities/?lang=uz&country_id={self.country.id}'
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data[0]['name'], 'Toshkent')


class NestedCityLanguageTest(TestCase):
    """A city nested in another serializer must follow the request language too."""

    def test_nested_city_uses_request_language(self):
        from rest_framework import serializers
        from rest_framework.test import APIRequestFactory
        from rest_framework.request import Request
        from .serializers import CitySerializer

        country = Country.objects.create(name_ru='Узбекистан', name_en='Uzbekistan', name_uz="O'zbekiston", code='L9')
        city = City.objects.create(
            country=country, name_ru='Самарканд', name_en='Samarkand', name_uz='Samarqand',
            latitude='39.654200', longitude='66.959700',
        )

        class Holder(serializers.Serializer):
            city = CitySerializer(read_only=True)

        request = Request(APIRequestFactory().get('/', HTTP_ACCEPT_LANGUAGE='uz'))
        data = Holder({'city': city}, context={'request': request}).data['city']
        self.assertEqual(data['name'], 'Samarqand')
        self.assertEqual(data['country']['name'], "O'zbekiston")
        self.assertEqual(data['latitude'], '39.654200')
