import re

from django.core.exceptions import ValidationError


LOGIN_NAME_PATTERN = re.compile(r'[a-z][a-z0-9._-]{3,23}', re.ASCII | re.IGNORECASE)


def normalize_login_name(value: str) -> str:
    name = value.strip()
    if not LOGIN_NAME_PATTERN.fullmatch(name):
        raise ValidationError(
            'Use 4–24 Latin letters, digits, dots, underscores or hyphens, starting with a letter.',
            code='invalid_username',
        )
    return name.lower()
