import secrets
import requests
import logging
from django.conf import settings
from django.core.cache import cache

logger = logging.getLogger(__name__)

SMS_PURPOSE_REGISTER = 'register'
SMS_PURPOSE_RESET_PASSWORD = 'reset_password'
SMS_PURPOSES = (SMS_PURPOSE_REGISTER, SMS_PURPOSE_RESET_PASSWORD)
SMS_MAX_CODE_ATTEMPTS = 5


def password_sms_enabled() -> bool:
    return bool(
        not settings.TELEGRAM_ONLY_REGISTRATION
        and settings.SMS_VERIFICATION_REQUIRED
        and settings.ESKIZ_EMAIL.strip()
        and settings.ESKIZ_PASSWORD.strip()
    )


def external_http_timeout() -> tuple[float, float]:
    return (
        settings.EXTERNAL_HTTP_CONNECT_TIMEOUT,
        settings.EXTERNAL_HTTP_READ_TIMEOUT,
    )


def generate_sms_code(length=6):
    return ''.join(str(secrets.randbelow(10)) for _ in range(length))


def send_sms_code(phone, code):
    try:
        token = get_eskiz_token()
        if not token:
            return False
        url = f"{settings.ESKIZ_API_URL}/message/sms/send"
        data = {
            'mobile_phone': phone,
            'message': f'Your verification code: {code}',
            'from': '4546',
        }
        headers = {
            'Authorization': f'Bearer {token}',
            'Content-Type': 'application/json',
        }
        response = requests.post(url, json=data, headers=headers, timeout=external_http_timeout())
        return response.status_code == 200
    except Exception:
        logger.exception('Failed to send SMS code', extra={'event': 'sms_code_failed'})
        return False


def send_notification_sms(phone, message):
    if not phone:
        return False
    try:
        url = f"{settings.ESKIZ_API_URL}/message/sms/send"
        data = {
            'mobile_phone': phone,
            'message': message,
            'from': '4546',
        }
        headers = {
            'Authorization': f'Bearer {get_eskiz_token()}',
            'Content-Type': 'application/json',
        }
        response = requests.post(url, json=data, headers=headers, timeout=external_http_timeout())
        return response.status_code == 200
    except Exception:
        logger.exception('Failed to send notification SMS', extra={'event': 'sms_notify_failed'})
        return False


def get_eskiz_token():
    cache_key = 'eskiz_token'
    token = cache.get(cache_key)
    
    if token:
        return token
    
    try:
        url = f"{settings.ESKIZ_API_URL}/auth/login"
        data = {
            'email': settings.ESKIZ_EMAIL,
            'password': settings.ESKIZ_PASSWORD,
        }
        response = requests.post(url, json=data, timeout=external_http_timeout())
        if response.status_code == 200:
            token = response.json().get('data', {}).get('token')
            cache.set(cache_key, token, 3600 * 24)
            return token
    except Exception:
        logger.exception('Failed to obtain Eskiz token', extra={'event': 'eskiz_token_failed'})
    
    return None


def _sms_code_key(phone: str, purpose: str) -> str:
    from apps.users.phone import normalize_phone

    return f'sms_code_{purpose}_{normalize_phone(phone)}'


def save_sms_code(phone: str, code: str, purpose: str) -> None:
    code_key = _sms_code_key(phone, purpose)
    generation = secrets.token_hex(16)
    cache.set(code_key, (code, generation), settings.SMS_CODE_EXPIRATION_MINUTES * 60)


def verify_sms_code(phone: str, code: str, purpose: str, *, consume: bool = True) -> bool:
    code_key = _sms_code_key(phone, purpose)
    challenge = cache.get(code_key)
    if challenge is None:
        return False

    expected_code, generation = challenge
    if not isinstance(code, str) or not code.isascii() or not code.isdigit():
        return False

    timeout = settings.SMS_CODE_EXPIRATION_MINUTES * 60
    used_key = f'{code_key}_{generation}_used'
    if cache.get(used_key):
        return False

    attempts_key = f'{code_key}_{generation}_attempts'
    cache.add(attempts_key, 0, timeout)
    try:
        attempts = cache.incr(attempts_key)
    except ValueError:
        return False
    if attempts > SMS_MAX_CODE_ATTEMPTS or not secrets.compare_digest(expected_code, code):
        return False

    # The first successful consumer claims this generation atomically.
    return not consume or cache.add(used_key, True, timeout)


def get_language_from_request(request):
    lang = request.query_params.get('lang', '').lower()
    if lang in ['ru', 'en', 'uz']:
        return lang
    
    accept_language = request.META.get('HTTP_ACCEPT_LANGUAGE', '')
    if accept_language:
        lang = accept_language.split(',')[0].split('-')[0].lower()
        if lang in ['ru', 'en', 'uz']:
            return lang
    
    return 'ru'
