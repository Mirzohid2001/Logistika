from __future__ import annotations

from decimal import Decimal, InvalidOperation

from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.common.openapi import EmptySerializer

from .price_hint import CURRENCIES, get_price_hint


class PriceHintResponseSerializer(serializers.Serializer):
    count = serializers.IntegerField()
    currency = serializers.ChoiceField(choices=CURRENCIES)
    median = serializers.FloatField(allow_null=True)
    p25 = serializers.FloatField(allow_null=True)
    p75 = serializers.FloatField(allow_null=True)
    basis = serializers.ChoiceField(choices=('orders', 'ads', 'none'))
    weight_from = serializers.FloatField(allow_null=True)
    weight_to = serializers.FloatField(allow_null=True)


def _positive_int(raw) -> int | None:
    try:
        value = int(str(raw))
    except (TypeError, ValueError):
        return None
    return value if value > 0 else None


class PriceHintView(APIView):
    """Typical agreed price on a city pair, for the "post a load" form."""

    serializer_class = EmptySerializer
    permission_classes = [IsAuthenticated]

    @extend_schema(
        parameters=[
            OpenApiParameter('departure_city', int, required=True),
            OpenApiParameter('destination_city', int, required=True),
            OpenApiParameter('weight', float, required=False, description='Cargo weight, kg'),
            OpenApiParameter('currency', str, required=False, enum=list(CURRENCIES)),
        ],
        responses={200: PriceHintResponseSerializer},
        summary='Lane price hint (median / p25 / p75)',
        tags=['Advertisements'],
    )
    def get(self, request):
        params = request.query_params
        departure_city = _positive_int(params.get('departure_city'))
        destination_city = _positive_int(params.get('destination_city'))
        if not departure_city or not destination_city:
            return Response(
                {'error': 'departure_city va destination_city talab qilinadi', 'code': 'cities_required'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        weight = None
        raw_weight = params.get('weight')
        if raw_weight not in (None, ''):
            try:
                weight = Decimal(str(raw_weight))
            except (InvalidOperation, TypeError, ValueError):
                weight = None
            if weight is None or not weight.is_finite() or weight <= 0:
                return Response(
                    {'error': "weight noto'g'ri", 'code': 'weight_invalid'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        currency = str(params.get('currency') or 'UZS').upper()
        if currency not in CURRENCIES:
            return Response(
                {'error': "currency noto'g'ri", 'code': 'currency_invalid'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(get_price_hint(departure_city, destination_city, weight, currency))
