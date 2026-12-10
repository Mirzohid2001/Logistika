"""Lane price hint for the "post a load" form.

Prefers agreed prices of completed orders on the same city pair; falls back to
proposed prices of advertisements on that pair when there are fewer than
``MIN_SAMPLES`` completed orders. When a weight is given, samples are narrowed
to a 0.5x-2x weight band if that still leaves enough data.
"""
from __future__ import annotations

from decimal import Decimal, ROUND_HALF_UP

from django.core.cache import cache

from apps.advertisements.models import Advertisement
from apps.orders.models import Order

MIN_SAMPLES = 3
MAX_SAMPLES = 300
WEIGHT_BAND_LOW = Decimal('0.5')
WEIGHT_BAND_HIGH = Decimal('2')
CACHE_TTL_SECONDS = 300
CURRENCIES = ('UZS', 'USD')


def _quantize(value: Decimal | None, currency: str) -> float | int | None:
    if value is None:
        return None
    if currency == 'USD':
        return float(value.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP))
    return int(value.quantize(Decimal('1'), rounding=ROUND_HALF_UP))


def _percentile(sorted_values: list[Decimal], fraction: float) -> Decimal:
    """Linear-interpolated percentile (same as numpy's default)."""
    if len(sorted_values) == 1:
        return sorted_values[0]
    position = Decimal(str(fraction)) * (len(sorted_values) - 1)
    lower = int(position)
    upper = min(lower + 1, len(sorted_values) - 1)
    weight = position - lower
    return sorted_values[lower] + (sorted_values[upper] - sorted_values[lower]) * weight


def _order_samples(departure_city_id: int, destination_city_id: int, currency: str) -> list[tuple[Decimal, Decimal]]:
    orders = (
        Order.objects.filter(
            advertisement__departure_city_id=departure_city_id,
            advertisement__destination_city_id=destination_city_id,
            advertisement__currency=currency,
            status__code='completed',
        )
        .select_related('advertisement', 'source_bid')
        .order_by('-completed_at', '-created_at')[:MAX_SAMPLES]
    )
    samples = []
    for order in orders:
        try:
            amount = order.total_amount
        except Exception:
            continue
        if amount is None:
            continue
        amount = Decimal(str(amount))
        if amount > 0:
            samples.append((amount, Decimal(str(order.advertisement.weight or 0))))
    return samples


def _ad_samples(departure_city_id: int, destination_city_id: int, currency: str) -> list[tuple[Decimal, Decimal]]:
    rows = (
        Advertisement.objects.filter(
            departure_city_id=departure_city_id,
            destination_city_id=destination_city_id,
            currency=currency,
            proposed_cost__gt=0,
        )
        .order_by('-created_at')
        .values_list('proposed_cost', 'weight')[:MAX_SAMPLES]
    )
    return [(Decimal(str(cost)), Decimal(str(weight or 0))) for cost, weight in rows]


def _empty(currency: str) -> dict:
    return {
        'count': 0,
        'currency': currency,
        'median': None,
        'p25': None,
        'p75': None,
        'basis': 'none',
        'weight_from': None,
        'weight_to': None,
    }


def compute_price_hint(
    departure_city_id: int,
    destination_city_id: int,
    weight: Decimal | None = None,
    currency: str = 'UZS',
) -> dict:
    currency = str(currency or 'UZS').upper()

    basis = 'orders'
    samples = _order_samples(departure_city_id, destination_city_id, currency)
    if len(samples) < MIN_SAMPLES:
        basis = 'ads'
        samples = _ad_samples(departure_city_id, destination_city_id, currency)
    if not samples:
        return _empty(currency)

    weight_from = weight_to = None
    if weight is not None and weight > 0:
        low = weight * WEIGHT_BAND_LOW
        high = weight * WEIGHT_BAND_HIGH
        banded = [s for s in samples if low <= s[1] <= high]
        if len(banded) >= MIN_SAMPLES:
            samples = banded
            weight_from = float(low.quantize(Decimal('0.01')))
            weight_to = float(high.quantize(Decimal('0.01')))

    amounts = sorted(amount for amount, _ in samples)
    return {
        'count': len(amounts),
        'currency': currency,
        'median': _quantize(_percentile(amounts, 0.5), currency),
        'p25': _quantize(_percentile(amounts, 0.25), currency),
        'p75': _quantize(_percentile(amounts, 0.75), currency),
        'basis': basis,
        'weight_from': weight_from,
        'weight_to': weight_to,
    }


def get_price_hint(
    departure_city_id: int,
    destination_city_id: int,
    weight: Decimal | None = None,
    currency: str = 'UZS',
) -> dict:
    currency = str(currency or 'UZS').upper()
    weight_key = str(weight.normalize()) if weight is not None else '-'
    key = f'price_hint:v1:{departure_city_id}:{destination_city_id}:{weight_key}:{currency}'
    cached = cache.get(key)
    if cached is not None:
        return cached
    payload = compute_price_hint(departure_city_id, destination_city_id, weight, currency)
    cache.set(key, payload, CACHE_TTL_SECONDS)
    return payload
