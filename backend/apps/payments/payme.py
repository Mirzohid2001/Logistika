"""Payme Subscribe API helpers (receipts.create / receipts.cancel)."""

from __future__ import annotations

import base64
import logging
import time
from decimal import Decimal, ROUND_HALF_UP
from typing import Any
from urllib.parse import urlparse

import requests
from django.conf import settings

from apps.common.services import external_http_timeout

logger = logging.getLogger(__name__)


def amount_to_tiyin(amount) -> int:
    value = (Decimal(str(amount)) * Decimal('100')).quantize(Decimal('1'), rounding=ROUND_HALF_UP)
    return int(value)


def payme_api_url() -> str:
    url = (getattr(settings, 'PAYME_API_URL', None) or 'https://checkout.paycom.uz/api').rstrip('/')
    for suffix in ('/create', '/refund'):
        if url.endswith(suffix):
            url = url[: -len(suffix)]
    return url or 'https://checkout.paycom.uz/api'


def payme_checkout_base_url() -> str:
    configured = (getattr(settings, 'PAYME_CHECKOUT_URL', None) or '').rstrip('/')
    if configured:
        return configured
    parsed = urlparse(payme_api_url())
    if parsed.scheme and parsed.netloc:
        return f'{parsed.scheme}://{parsed.netloc}'
    return 'https://checkout.paycom.uz'


def payme_x_auth() -> str | None:
    merchant_id = (getattr(settings, 'PAYME_MERCHANT_ID', None) or '').strip()
    password = (getattr(settings, 'PAYME_KEY', None) or getattr(settings, 'PAYME_SECRET_KEY', None) or '').strip()
    if not merchant_id or not password:
        return None
    return f'{merchant_id}:{password}'


def build_checkout_url(*, merchant_id: str, amount_tiyin: int, account: dict[str, Any]) -> str:
    parts = [f'm={merchant_id}', f'a={int(amount_tiyin)}']
    for key, value in account.items():
        if value is None or value == '':
            continue
        parts.append(f'ac.{key}={value}')
    token = base64.b64encode(';'.join(parts).encode('utf-8')).decode('ascii')
    return f'{payme_checkout_base_url()}/{token}'


def call_subscribe_api(method: str, params: dict[str, Any]) -> dict[str, Any]:
    """
    JSON-RPC call to Payme Subscribe API.

    Success: {'success': True, 'data': <body>}
    Failure: {'success': False, 'error': <message>, 'data': <body-or-none>}
    """
    auth = payme_x_auth()
    if not auth:
        return {'success': False, 'error': 'Payme credentials are not configured', 'data': None}

    payload = {
        'id': int(time.time() * 1000) % 2_000_000_000,
        'method': method,
        'params': params,
    }
    try:
        response = requests.post(
            payme_api_url(),
            json=payload,
            headers={
                'X-Auth': auth,
                'Content-Type': 'application/json',
            },
            timeout=external_http_timeout(),
        )
    except Exception:
        logger.exception('Payme RPC transport failed', extra={'event': 'payme_rpc_transport', 'method': method})
        return {'success': False, 'error': 'Payment provider unavailable', 'data': None}

    try:
        body = response.json()
    except ValueError:
        logger.warning(
            'Payme RPC returned non-JSON',
            extra={'event': 'payme_rpc_non_json', 'method': method, 'status_code': response.status_code},
        )
        return {
            'success': False,
            'error': f'Payme returned HTTP {response.status_code}',
            'data': {'status_code': response.status_code, 'text': (response.text or '')[:500]},
        }

    if not isinstance(body, dict):
        return {'success': False, 'error': 'Payme returned an invalid payload', 'data': body}

    # JSON-RPC errors arrive with HTTP 200 — never treat status alone as success.
    rpc_error = body.get('error')
    if rpc_error:
        if isinstance(rpc_error, dict):
            message = rpc_error.get('message') or rpc_error.get('code') or 'Payme RPC error'
        else:
            message = str(rpc_error)
        return {'success': False, 'error': message, 'data': body}

    if response.status_code != 200:
        return {
            'success': False,
            'error': f'Payme returned HTTP {response.status_code}',
            'data': body,
        }

    if 'result' not in body:
        return {'success': False, 'error': 'Payme response missing result', 'data': body}

    return {'success': True, 'data': body}
