"""Client Idempotency-Key helpers for create endpoints (ads, payments)."""

from __future__ import annotations

from typing import Any

from django.db import IntegrityError, transaction
from rest_framework.response import Response

from .models import IdempotentRequest


def extract_idempotency_key(request) -> str:
    raw = (
        request.headers.get('Idempotency-Key')
        or request.META.get('HTTP_IDEMPOTENCY_KEY')
        or ''
    )
    return str(raw).strip()[:128]


def get_cached_idempotent_response(user, key: str) -> Response | None:
    if not key or user is None or not getattr(user, 'is_authenticated', False):
        return None
    existing = IdempotentRequest.objects.filter(user=user, key=key).first()
    if existing is None:
        return None
    return Response(existing.response_body, status=existing.response_status)


def store_idempotent_response(
    *,
    user,
    key: str,
    path: str,
    status_code: int,
    body: Any,
) -> None:
    if not key or user is None or not getattr(user, 'is_authenticated', False):
        return
    try:
        with transaction.atomic():
            IdempotentRequest.objects.create(
                user=user,
                key=key,
                path=(path or '')[:255],
                response_status=int(status_code),
                response_body=body if body is not None else {},
            )
    except IntegrityError:
        # Concurrent duplicate — first writer wins; caller can re-read.
        return
