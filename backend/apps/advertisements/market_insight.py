"""Approximate price of a lane, from what similar loads really cost.

1. Same city pair, same load size: at least ``MIN_ROUTE`` prices.
2. Otherwise price per kilometre of loads between the same two countries (same
   direction) over a similar distance: at least ``MIN_DISTANCE`` prices.
3. Otherwise the few prices the pair has, with low confidence.

Most prices are parsed from Telegram posts, so they are cleaned first: one
shipper repeating one price counts once, misread outliers are dropped.
"""
from __future__ import annotations

import math
from datetime import timedelta
from decimal import Decimal
from statistics import median

from django.core.cache import cache
from django.utils import timezone

from apps.advertisements.models import Advertisement
from apps.bids.models import Bid
from apps.locations.models import City
from apps.orders.models import Order

MIN_ROUTE = 3
MIN_DISTANCE = 5
MIN_KM = 30
MAX_AGE_DAYS = 90
MAX_SAMPLES = 2000
OUTLIER_FACTOR = 3
ROUND_STEP = {'UZS': 100_000, 'USD': 50}
CACHE_SECONDS = 300


def _size_class(weight) -> str:
    """Loads without a weight (0) in Telegram posts are whole trucks."""
    kg = float(weight or 0)
    if kg <= 0 or kg >= 10_000:
        return 'full'
    return 'mid' if kg >= 3_000 else 'small'


def _distance_km(a: City, b: City) -> float | None:
    if None in (a.latitude, a.longitude, b.latitude, b.longitude):
        return None
    lat1, lon1, lat2, lon2 = (
        math.radians(float(v)) for v in (a.latitude, a.longitude, b.latitude, b.longitude)
    )
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    km = 2 * 6371 * math.asin(math.sqrt(h))
    return km if km > MIN_KM else None


def _drop_outliers(values: list[float]) -> list[float]:
    if len(values) < MIN_ROUTE:
        return values
    mid = median(values)
    return [v for v in values if mid / OUTLIER_FACTOR <= v <= mid * OUTLIER_FACTOR]


def _percentile(values: list[float], fraction: float) -> float:
    ordered = sorted(values)
    position = fraction * (len(ordered) - 1)
    lower = int(position)
    upper = min(lower + 1, len(ordered) - 1)
    return ordered[lower] + (ordered[upper] - ordered[lower]) * (position - lower)


def _priced_ads(currency: str, size: str | None, **lane):
    rows = (
        Advertisement.objects.filter(
            currency=currency,
            proposed_cost__gt=0,
            created_at__gte=timezone.now() - timedelta(days=MAX_AGE_DAYS),
            **lane,
        )
        .select_related('departure_city', 'destination_city')
        .order_by('-created_at')[:MAX_SAMPLES]
    )
    seen, ads = set(), []
    for ad in rows:
        if size is not None and _size_class(ad.weight) != size:
            continue
        shipper = ad.contact_phone or ad.contact_name or f'client:{ad.client_id}'
        key = (shipper, ad.departure_city_id, ad.destination_city_id, ad.proposed_cost)
        if key not in seen:
            seen.add(key)
            ads.append(ad)
    return ads


def _route_amounts(departure_city_id: int, destination_city_id: int, currency: str, size: str | None) -> list[float]:
    """Agreed prices win over the asking price of the same load."""
    amounts = {
        ad.id: float(ad.proposed_cost)
        for ad in _priced_ads(
            currency, size, departure_city_id=departure_city_id, destination_city_id=destination_city_id,
        )
    }
    lane = {
        'advertisement__departure_city_id': departure_city_id,
        'advertisement__destination_city_id': destination_city_id,
        'advertisement__currency': currency,
    }
    agreed = [
        (bid.advertisement, bid.get_current_amount())
        for bid in Bid.objects.filter(is_accepted_by_client=True, **lane).select_related('advertisement')[:120]
    ]
    agreed += [
        (order.advertisement, order.total_amount)
        for order in Order.objects.filter(status__code='completed', **lane).select_related('advertisement')[:80]
    ]
    for ad, amount in agreed:
        if amount and float(amount) > 0 and (size is None or _size_class(ad.weight) == size):
            amounts[ad.id] = float(amount)
    return _drop_outliers(list(amounts.values()))


def _distance_amounts(departure: City, destination: City, currency: str, size: str | None) -> list[float]:
    km = _distance_km(departure, destination)
    if km is None:
        return []
    amounts = []
    for ad in _priced_ads(
        currency, size,
        departure_city__country_id=departure.country_id,
        destination_city__country_id=destination.country_id,
    ):
        ad_km = _distance_km(ad.departure_city, ad.destination_city)
        if ad_km and 0.6 <= ad_km / km <= 1.6:
            amounts.append(float(ad.proposed_cost) / ad_km * km)
    return _drop_outliers(amounts)


def _compute(departure: City, destination: City, size: str | None, currency: str) -> dict:
    basis = 'route'
    amounts = _route_amounts(departure.id, destination.id, currency, size)
    if len(amounts) < MIN_ROUTE:
        by_distance = _distance_amounts(departure, destination, currency, size)
        if len(by_distance) >= MIN_DISTANCE:
            basis, amounts = 'distance', by_distance
    if not amounts:
        return {
            'available': False,
            'sample_count': 0,
            'currency': currency,
            'message': 'Bu yo\'nalish bo\'yicha hozircha yetarli tarixiy ma\'lumot yo\'q.',
        }

    mid = _percentile(amounts, 0.5)
    low, high = _percentile(amounts, 0.25), _percentile(amounts, 0.75)
    step = ROUND_STEP.get(currency, 1)

    def rounded(value: float) -> float:
        # small amounts (test data, short hauls) must not be rounded away
        return float(round(value / step) * step) if value >= step * 10 else float(round(value))

    count = len(amounts)
    confidence = 'low'
    if basis == 'route' and count >= MIN_ROUTE:
        confidence = 'high' if count >= 12 else 'medium'
    return {
        'available': True,
        'sample_count': count,
        'currency': currency,
        'min_amount': rounded(low),
        'max_amount': rounded(high),
        'median_amount': rounded(mid),
        'average_amount': rounded(sum(amounts) / count),
        'suggested_amount': rounded(mid),
        'price_per_kg': None,
        'confidence': confidence,
        'basis': basis,
    }


def get_lane_price_insight(
    departure_city_id: int,
    destination_city_id: int,
    weight: Decimal | None = None,
    currency: str | None = 'UZS',
) -> dict:
    """``currency`` empty: so'm inside one country, dollars between countries."""
    cities = City.objects.in_bulk([departure_city_id, destination_city_id])
    departure, destination = cities.get(departure_city_id), cities.get(destination_city_id)
    currency = str(currency or '').upper()
    if departure is None or destination is None:
        return {'available': False, 'sample_count': 0, 'currency': currency or 'UZS', 'message': ''}
    if not currency:
        currency = 'UZS' if departure.country_id == destination.country_id else 'USD'

    size = None if weight is None else _size_class(weight)
    key = f'price_insight:v2:{departure.id}:{destination.id}:{size}:{currency}'
    payload = cache.get(key)
    if payload is None:
        payload = _compute(departure, destination, size, currency)
        cache.set(key, payload, CACHE_SECONDS)
    if payload['available'] and weight and weight > 0:
        payload = {**payload, 'price_per_kg': round(payload['average_amount'] / float(weight))}
    return payload
