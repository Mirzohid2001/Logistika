"""Helpers for anonymous order tracking share links (HTTP + WebSocket)."""

from __future__ import annotations

from typing import TYPE_CHECKING, Literal

if TYPE_CHECKING:
    from apps.orders.models import OrderTrackingShareLink

ShareLookupStatus = Literal['ok', 'missing', 'expired']


def lookup_public_share(token) -> tuple[OrderTrackingShareLink | None, ShareLookupStatus]:
    """Validate an anonymous tracking-share token.

    On success touches ``last_accessed_at`` so HTTP and WebSocket share the same
    access accounting. Distinguishes missing vs expired for HTTP status codes.
    """
    from django.utils import timezone

    from apps.orders.models import OrderTrackingShareLink

    try:
        share = OrderTrackingShareLink.objects.select_related(
            'order',
            'order__status',
        ).get(token=token)
    except (OrderTrackingShareLink.DoesNotExist, ValueError, TypeError):
        return None, 'missing'
    if (not share.is_active) or share.expires_at <= timezone.now():
        return None, 'expired'
    share.last_accessed_at = timezone.now()
    share.save(update_fields=['last_accessed_at', 'updated_at'])
    return share, 'ok'


def get_active_public_share(token) -> OrderTrackingShareLink | None:
    """Return an active share link, or None if missing/expired."""
    share, status = lookup_public_share(token)
    return share if status == 'ok' else None


def resolve_public_share_order_id(token) -> int | None:
    """Validate an anonymous tracking-share token; return order id or None."""
    share = get_active_public_share(token)
    return share.order_id if share else None
