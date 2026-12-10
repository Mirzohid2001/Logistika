import re
import unicodedata

from django.db.models import Q
from rest_framework import status
from rest_framework.response import Response

from apps.users.enforcement import user_is_marketplace_banned

from .models import UserBlock


# Match whole words and distinctive threats to avoid blocking legitimate cargo names.
_OBJECTIONABLE_TEXT = re.compile(
    r"(?<!\w)(?:fuck(?:er|ing)?|bitch|motherfucker|nigger|kill\s+yourself|i\s+will\s+kill\s+you"
    r"|пидорас|мудак|пизда|нахуй|я\s+тебя\s+убью|сдохни"
    r"|jalab|qotoq|haromi|seni\s+o'ldiraman)(?!\w)"
)
_APOSTROPHES = str.maketrans({"’": "'", "‘": "'", "ʻ": "'", "ʼ": "'", "`": "'"})


def objectionable_text(*values: str) -> bool:
    for value in values:
        if not isinstance(value, str):
            continue
        normalized = unicodedata.normalize('NFKC', value).casefold().translate(_APOSTROPHES)
        normalized = ''.join(char for char in normalized if unicodedata.category(char) != 'Cf')
        if _OBJECTIONABLE_TEXT.search(normalized):
            return True
    return False


def content_rejected_response():
    return Response(
        {'code': 'objectionable_content', 'error': 'Remove the offensive language and try again.'},
        status=status.HTTP_400_BAD_REQUEST,
    )


def pair_blocked(first_id, second_id) -> bool:
    return UserBlock.objects.filter(
        Q(blocker_id=first_id, blocked_id=second_id) | Q(blocker_id=second_id, blocked_id=first_id),
    ).exists()


def chat_block_state(chat, user_id):
    if user_id not in (chat.client_id, chat.driver_id):
        return {'blocked_by_me': False, 'messaging_blocked': False}
    blocker_ids = UserBlock.objects.filter(
        Q(blocker_id=chat.client_id, blocked_id=chat.driver_id)
        | Q(blocker_id=chat.driver_id, blocked_id=chat.client_id),
    ).values_list('blocker_id', flat=True)
    blockers = set(blocker_ids)
    return {'blocked_by_me': user_id in blockers, 'messaging_blocked': bool(blockers)}


def chat_write_blocked(chat, user):
    if user_is_marketplace_banned(user):
        return Response({'code': 'account_restricted', 'error': 'Account restricted.'}, status=status.HTTP_403_FORBIDDEN)
    if chat_block_state(chat, user.id)['messaging_blocked']:
        return Response(
            {'code': 'chat_blocked', 'error': 'Messaging is disabled in this conversation.'},
            status=status.HTTP_403_FORBIDDEN,
        )
    return None
