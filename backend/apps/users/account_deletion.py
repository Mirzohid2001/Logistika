import hashlib
import logging
import secrets
from datetime import timedelta
from pathlib import PurePosixPath

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.core.files.storage import default_storage
from django.db import transaction
from django.db.models import Q
from django.db.models.deletion import ProtectedError
from django.utils import timezone
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken

from apps.advertisements.models import Advertisement, DriverAvailability
from apps.bids.models import Bid
from apps.chats.models import Message
from apps.chats.ws_auth import account_ws_group
from apps.common.cache_utils import bump_cache_version
from apps.notifications.models import UserNotificationSettings
from apps.orders.models import Order, OrderTrackingShareLink
from apps.orders.services import TERMINAL_ORDER_STATUS_CODES
from apps.payments.models import AccountBalance, LedgerEntry, OrderCompletionFee, OrderEscrow, Payment, Wallet
from apps.ratings.models import Rating
from apps.users.models import AccountDeletionReceipt, AccountDeletionRequest, DriverPayoutRequest, User
from apps.vehicles.models import Vehicle

logger = logging.getLogger(__name__)
DELETION_RECEIPT_TTL = timedelta(days=90)
ACCOUNT_UPLOAD_DIRECTORIES = ('avatars', 'documents', 'vehicles', 'advertisements', 'chat')


def deletion_receipt_digest(receipt):
    return hashlib.sha256(receipt.encode('ascii')).hexdigest()


def issue_deletion_receipt(deletion_id):
    receipt = secrets.token_urlsafe(32)
    AccountDeletionReceipt.objects.filter(deletion_id=deletion_id, expires_at__lte=timezone.now()).delete()
    AccountDeletionReceipt.objects.create(
        deletion_id=deletion_id,
        digest=deletion_receipt_digest(receipt),
        expires_at=timezone.now() + DELETION_RECEIPT_TTL,
    )
    return receipt


def _storage_name(value):
    name = str(getattr(value, 'name', value) or '').removeprefix('/media/').removeprefix('media/')
    path = PurePosixPath(name)
    if len(path.parts) < 2 or path.parts[0] not in ACCOUNT_UPLOAD_DIRECTORIES:
        return None
    if '..' not in path.parts and '://' not in name and '\\' not in name:
        return name
    return None


def _account_has_open_balance(user_id, orders):
    owner = Q(user_id=user_id)
    return (
        AccountBalance.objects.filter(owner).exclude(available=0, reserved=0).exists()
        or Wallet.objects.filter(owner).exclude(available=0, held=0).exists()
        or Payment.objects.filter(owner, payment_status__in=('pending', 'processing')).exists()
        or DriverPayoutRequest.objects.filter(owner, status=DriverPayoutRequest.STATUS_PENDING).exists()
        or OrderCompletionFee.objects.filter(owner, status=OrderCompletionFee.STATUS_PENDING).exists()
        or OrderEscrow.objects.filter(order__in=orders, status__in=(OrderEscrow.STATUS_FUNDED, OrderEscrow.STATUS_HELD)).exists()
    )


def _remove_personal_data(user, orders):
    user_id = user.pk
    listings = Advertisement.objects.filter(client_id=user_id)
    listings_with_orders = listings.filter(orders__isnull=False)
    vehicles = Vehicle.objects.filter(user_id=user_id)
    messages = Message.objects.filter(sender_id=user_id)

    files = [user.avatar, *(user.document_photos or [])]
    files.extend(listings.values_list('photo', flat=True))
    for photo, document_photos in vehicles.values_list('photo', 'document_photos'):
        files.append(photo)
        files.extend(document_photos or [])
    for attachments in messages.values_list('image', 'file', 'voice'):
        files.extend(attachments)

    # Keep the transactional listing reference without the user's public content.
    listings_with_orders.update(
        is_closed=True,
        photo='',
        title_ru='Архивный груз',
        title_en='Archived cargo',
        title_uz='Arxivlangan yuk',
        description_ru='',
        description_en='',
        description_uz='',
        contact_name='',
        contact_phone='',
        receiver_name='',
        receiver_phone='',
    )
    listings.filter(orders__isnull=True).delete()
    OrderTrackingShareLink.objects.filter(Q(created_by_id=user_id) | Q(order__in=orders)).delete()
    orders.update(eta_share_enabled=False, eta_share_expires_at=None)
    orders.filter(driver_id=user_id).update(
        current_location_lat=None, current_location_lng=None, current_speed_mps=None,
        current_heading=None, driver_last_seen_at=None, driver_app_state=None,
    )
    messages.delete()
    Bid.objects.filter(Q(client_id=user_id) | Q(driver_id=user_id), orders__isnull=True).delete()
    Rating.objects.filter(Q(from_user_id=user_id) | Q(to_user_id=user_id)).delete()
    vehicles.delete()
    user.driver_documents.all().delete()
    user.favorite_advertisements.all().delete()
    user.saved_searches.all().delete()
    user.driver_lanes.all().delete()
    DriverAvailability.objects.filter(user_id=user_id).delete()
    UserNotificationSettings.objects.filter(user_id=user_id).delete()
    user.notifications.all().delete()
    user.notification_preferences.all().delete()
    user.push_queue_items.all().delete()
    user.device_fcm_tokens.all().delete()
    user.company_memberships.all().delete()
    User.objects.filter(referred_by_id=user_id).update(referred_by=None)
    DriverPayoutRequest.objects.filter(user_id=user_id).update(bank_details='')

    # Keep blacklist JTIs until normal expiry without retaining raw token strings.
    outstanding = OutstandingToken.objects.filter(user_id=user_id)
    BlacklistedToken.objects.bulk_create(
        [BlacklistedToken(token_id=token_id) for token_id in outstanding.values_list('id', flat=True)],
        ignore_conflicts=True,
    )
    outstanding.update(token='', user=None)
    file_names = {_storage_name(value) for value in files}
    file_names.discard(None)
    return sorted(file_names)


def _keep_transaction_reference(user, orders):
    user_id = user.pk
    return (
        orders.exists()
        or user.payments.exists()
        or user.balance_entries.exists()
        or user.balance_reservations.exists()
        or user.order_completion_fees.exists()
        or user.payout_requests.exists()
        or LedgerEntry.objects.filter(wallet__user_id=user_id).exists()
    )


def _anonymize_user(user):
    user.phone = None
    user.login_name = None
    user.set_unusable_password()
    for field in ('first_name', 'last_name', 'email', 'telegram_username', 'telegram_photo_url', 'avatar'):
        setattr(user, field, '')
    for field in (
        'telegram_id', 'telegram_linked_at', 'company_inn', 'fcm_token', 'referral_code',
        'referred_by', 'dispatcher_code', 'updater_code', 'last_login', 'suspended_until',
    ):
        setattr(user, field, None)
    user.document_photos = []
    user.is_active = False
    user.is_client = False
    user.is_driver = False
    user.is_verified = False
    user.is_blocked = True
    user.verification_status = 'not_submitted'
    user.save()
    user.groups.clear()
    user.user_permissions.clear()


def _finish_file_removal(deletion_id):
    with transaction.atomic():
        deletion = AccountDeletionRequest.objects.select_for_update().get(pk=deletion_id)
        if deletion.account_removed_at is None or deletion.completed_at is not None:
            return

        remaining = []
        for path in deletion.pending_files:
            try:
                default_storage.delete(path)
            except Exception:
                logger.exception('Could not remove account deletion media', extra={
                    'event': 'account_deletion_media_failed',
                    'deletion_request_id': deletion_id,
                })
                remaining.append(path)
        deletion.pending_files = remaining
        if not remaining:
            deletion.completed_at = timezone.now()
        deletion.save(update_fields=['pending_files', 'completed_at'])


def _after_account_removal(deletion_id, user_id):
    try:
        layer = get_channel_layer()
        if layer is not None:
            async_to_sync(layer.group_send)(account_ws_group(user_id), {'type': 'account_deleted'})
    except Exception:
        logger.exception('Could not disconnect deleted account sockets', extra={'deletion_request_id': deletion_id})
    try:
        bump_cache_version('chats_list', 'global')
        bump_cache_version('orders_list', 'global')
    finally:
        _finish_file_removal(deletion_id)


def process_account_deletion(user_id, *, confirm_password=None, check_password=False):
    with transaction.atomic():
        user = User.objects.select_for_update().filter(pk=user_id).first()
        if user is None or not user.is_active:
            return None, 'account_unavailable'
        if user.is_staff or user.is_superuser or user.is_admin or user.is_operator or user.is_dispatcher or user.is_updater:
            return None, 'managed_account'
        if check_password and user.has_usable_password() and not user.check_password(confirm_password or ''):
            return None, 'invalid_password'

        # Serialize against normal listing acceptance paths before testing for open orders.
        list(Advertisement.objects.select_for_update().filter(client_id=user_id).values_list('pk', flat=True))
        orders = Order.objects.filter(Q(client_id=user_id) | Q(driver_id=user_id))
        blockers = []
        if orders.exclude(status__code__in=TERMINAL_ORDER_STATUS_CODES).exists():
            blockers.append('active_orders')
        if _account_has_open_balance(user_id, orders):
            blockers.append('financial_activity')

        deletion, _ = AccountDeletionRequest.objects.get_or_create(user=user)
        if blockers:
            deletion.blockers = blockers
            deletion.save(update_fields=['blockers'])
            return deletion, None

        keep_reference = _keep_transaction_reference(user, orders)
        deletion.pending_files = _remove_personal_data(user, orders)
        deletion.blockers = []
        deletion.account_removed_at = timezone.now()
        deletion.save(update_fields=['pending_files', 'blockers', 'account_removed_at'])
        if keep_reference:
            _anonymize_user(user)
        else:
            try:
                with transaction.atomic():
                    user.delete()
            except ProtectedError:
                _anonymize_user(user)

        transaction.on_commit(lambda: _after_account_removal(deletion.pk, user_id), robust=True)
    deletion.refresh_from_db()
    return deletion, None


def retry_account_deletion(deletion):
    if deletion.account_removed_at is not None:
        _finish_file_removal(deletion.pk)
    elif deletion.user_id is not None:
        process_account_deletion(deletion.user_id)
    deletion.refresh_from_db()
    return deletion
