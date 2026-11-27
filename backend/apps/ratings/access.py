"""Authorization helpers for rating list/history endpoints."""

from __future__ import annotations

from apps.users.roles import is_staff_account


def can_view_order_ratings(user, order) -> bool:
    if not user or not getattr(user, 'is_authenticated', False):
        return False
    if is_staff_account(user):
        return True
    return order.client_id == user.id or order.driver_id == user.id


def can_view_user_rating_history(viewer, target_user_id: int) -> bool:
    """Personal history (given+received) is self/staff only."""
    if not viewer or not getattr(viewer, 'is_authenticated', False):
        return False
    if is_staff_account(viewer):
        return True
    return int(target_user_id) == int(viewer.id)
