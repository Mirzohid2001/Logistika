"""Shared order status transitions used by views and route-stop actions."""

from __future__ import annotations

import logging
from dataclasses import dataclass

from django.db import transaction
from django.utils import timezone

from apps.orders.models import Order, OrderStatus
from apps.orders.services import TERMINAL_ORDER_STATUS_CODES

logger = logging.getLogger(__name__)


class OrderTransitionError(ValueError):
    """Raised when a status change is not allowed or cannot be settled."""

    def __init__(self, message: str, *, code: str | None = None):
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class BulkTransitionResult:
    success_ids: list[int]
    failures: list[dict]

    @property
    def success_count(self) -> int:
        return len(self.success_ids)

    @property
    def failure_count(self) -> int:
        return len(self.failures)


def _get_or_create_status(code: str, *, name_ru: str, name_en: str, name_uz: str) -> OrderStatus:
    status = OrderStatus.objects.filter(code=code).first()
    if status:
        return status
    return OrderStatus.objects.create(
        code=code,
        name_ru=name_ru,
        name_en=name_en,
        name_uz=name_uz,
    )


def _lock_order(order: Order | int) -> Order:
    order_id = order.pk if isinstance(order, Order) else int(order)
    return (
        Order.objects.select_for_update()
        .select_related('driver', 'client', 'status', 'advertisement')
        .get(pk=order_id)
    )


def settle_order_completion_funds(order: Order) -> None:
    """Credit the driver / capture prepaid hold. Safe to call repeatedly."""
    from apps.payments.balances import settle_prepaid_order
    from apps.payments.escrow import settle_driver_on_complete
    from apps.payments.ledger import ensure_wallet

    if not order.driver_id:
        raise OrderTransitionError(
            'Haydovchisiz buyurtmani moliyaviy yakunlab bo\'lmaydi.',
            code='driver_required',
        )

    ensure_wallet(order.driver)
    prepaid_settlement = settle_prepaid_order(order)
    if prepaid_settlement is None:
        settle_driver_on_complete(order)


@transaction.atomic
def complete_order_with_settlement(
    order: Order | int,
    *,
    actor: str = 'admin',
    generate_documents: bool = True,
) -> Order:
    """
    Mark an order completed and run the same settlement path as the driver API.

    Also repairs orders that were previously marked completed without settlement
    (held prepaid reserve, missing completed_at).
    """
    order = _lock_order(order)
    current = order.status.code if order.status_id else ''

    if current in TERMINAL_ORDER_STATUS_CODES and current != 'completed':
        raise OrderTransitionError(
            f'Buyurtma allaqachon yakuniy statusda: {current}',
            code='already_terminal',
        )

    if not order.driver_id:
        raise OrderTransitionError(
            'Haydovchisiz buyurtmani yakunlab bo\'lmaydi.',
            code='driver_required',
        )

    completed_status = _get_or_create_status(
        'completed',
        name_ru='Завершён',
        name_en='Completed',
        name_uz='Yakunlangan',
    )

    update_fields: list[str] = []
    if current != 'completed':
        order.status = completed_status
        update_fields.append('status')
    if order.completed_at is None:
        order.completed_at = timezone.now()
        update_fields.append('completed_at')
    if update_fields:
        update_fields.append('updated_at')
        order.save(update_fields=update_fields)

    from apps.orders.distance_tracking import on_order_completed

    on_order_completed(order)
    order.refresh_from_db()
    settle_order_completion_funds(order)

    if generate_documents:
        try:
            from apps.orders.documents import ensure_order_documents

            ensure_order_documents(order)
        except Exception:
            logger.exception(
                'Failed to generate order documents after settlement transition',
                extra={
                    'event': 'order_documents_failed',
                    'order_id': order.id,
                    'actor': actor,
                },
            )

    logger.info(
        'Order completed with settlement',
        extra={
            'event': 'order_completed_settled',
            'order_id': order.id,
            'actor': actor,
        },
    )
    return order


@transaction.atomic
def cancel_order_with_settlement(
    order: Order | int,
    *,
    actor: str = 'dispatcher',
    reopen_marketplace: bool = True,
) -> Order:
    """Cancel an order and release/refund funds the same way as API cancel paths."""
    order = _lock_order(order)
    current = order.status.code if order.status_id else ''

    if current == 'cancelled':
        return order
    if current == 'completed':
        raise OrderTransitionError(
            'Yakunlangan buyurtmani bekor qilib bo\'lmaydi.',
            code='already_completed',
        )

    settlement_actor = actor if actor in {'client', 'driver', 'dispatcher'} else 'dispatcher'
    from apps.payments.escrow import settle_order_cancellation

    settle_order_cancellation(order, actor=settlement_actor)

    cancelled_status = _get_or_create_status(
        'cancelled',
        name_ru='Отменён',
        name_en='Cancelled',
        name_uz='Bekor qilingan',
    )
    order.status = cancelled_status
    order.save(update_fields=['status', 'updated_at'])

    if reopen_marketplace and order.advertisement_id:
        from apps.orders.marketplace_recovery import reopen_advertisement_marketplace

        reopen_advertisement_marketplace(order.advertisement)

    logger.info(
        'Order cancelled with settlement',
        extra={
            'event': 'order_cancelled_settled',
            'order_id': order.id,
            'actor': actor,
        },
    )
    return order


@transaction.atomic
def apply_order_status_transition(
    order: Order | int,
    target_status_code: str,
    *,
    actor: str = 'admin',
) -> Order:
    """
    Apply a status change with money side-effects for terminal transitions.

    Non-terminal status updates only change the status field.
    """
    target = (target_status_code or '').strip()
    if not target:
        raise OrderTransitionError('Status tanlanmadi.', code='status_required')

    if target == 'completed':
        return complete_order_with_settlement(order, actor=actor)
    if target == 'cancelled':
        return cancel_order_with_settlement(order, actor=actor)

    order = _lock_order(order)
    current = order.status.code if order.status_id else ''
    if current == target:
        return order

    if current in TERMINAL_ORDER_STATUS_CODES:
        raise OrderTransitionError(
            f'Yakuniy statusdan ({current}) oddiy statusga o\'tkazib bo\'lmaydi.',
            code='terminal_locked',
        )

    new_status = OrderStatus.objects.filter(code=target).first()
    if not new_status:
        raise OrderTransitionError(f'Status topilmadi: {target}', code='status_not_found')

    order.status = new_status
    order.save(update_fields=['status', 'updated_at'])
    return order


def apply_order_status_transitions_bulk(
    order_ids: list[int],
    target_status_code: str,
    *,
    actor: str = 'admin',
) -> BulkTransitionResult:
    """Per-order transitions so one failure does not leave money half-applied."""
    success_ids: list[int] = []
    failures: list[dict] = []

    for order_id in order_ids:
        try:
            apply_order_status_transition(order_id, target_status_code, actor=actor)
            success_ids.append(order_id)
        except Order.DoesNotExist:
            failures.append({'order_id': order_id, 'error': 'Order topilmadi'})
        except OrderTransitionError as exc:
            failures.append({'order_id': order_id, 'error': str(exc), 'code': exc.code})
        except Exception as exc:
            logger.exception(
                'Bulk order status transition failed',
                extra={
                    'event': 'bulk_order_transition_failed',
                    'order_id': order_id,
                    'target_status': target_status_code,
                    'actor': actor,
                },
            )
            failures.append({'order_id': order_id, 'error': str(exc)})

    return BulkTransitionResult(success_ids=success_ids, failures=failures)


def transition_order_to_in_transit(order: Order, *, notify: bool = True) -> Order:
    """Cargo loaded — driver departs toward delivery (in_progress → in_transit)."""
    order.refresh_from_db()
    if order.status.code == 'in_transit':
        return order
    if order.status.code != 'in_progress':
        raise ValueError(f'Order cannot depart from status: {order.status.code}')

    in_transit_status = OrderStatus.objects.filter(code='in_transit').first()
    if not in_transit_status:
        in_transit_status = OrderStatus.objects.create(
            code='in_transit',
            name_ru='В пути',
            name_en='In Transit',
            name_uz="Yo'lda",
        )
    order.status = in_transit_status
    update_fields = ['status', 'updated_at']
    if order.in_transit_at is None:
        from django.utils import timezone

        order.in_transit_at = timezone.now()
        update_fields.append('in_transit_at')
    order.save(update_fields=update_fields)

    if notify:
        from apps.orders.views import _invalidate_order_list_cache
        from apps.common.services import send_notification_sms
        from apps.notifications.services import create_notification
        from apps.orders.realtime import broadcast_order_status_changed

        _invalidate_order_list_cache(order)
        driver_name = f'{order.driver.first_name} {order.driver.last_name}'
        message = (
            f"Haydovchi {driver_name} yuk bilan yo'lga chiqdi. "
            f"Buyurtma #{order.id} manzilga yo'nalmoqda."
        )
        try:
            send_notification_sms(order.client.phone, message)
            create_notification(
                user=order.client,
                notification_type='order_in_transit',
                title="Yuk yo'lda",
                message=message,
                order=order,
            )
        except Exception:
            logger.exception(
                'Failed to notify client about in-transit status',
                extra={'event': 'order_in_transit_notify_failed', 'order_id': order.id},
            )
        broadcast_order_status_changed(order, message=message)

    return order


def prepare_and_depart(order: Order, user) -> Order:
    """Require pickup arrival (when geocoded), then mark cargo loaded and go in_transit."""
    from apps.orders.models import OrderRouteStop
    from apps.orders.route_stops import (
        complete_route_stop,
        ensure_default_route_stops,
        first_pickup_stop,
        stop_has_coords,
    )

    ensure_default_route_stops(order)
    pickup = first_pickup_stop(order)
    if pickup and stop_has_coords(pickup):
        if pickup.status == OrderRouteStop.STATUS_PENDING:
            raise ValueError('Avval yuklash manziliga yetib boring.')
        if pickup.status == OrderRouteStop.STATUS_ARRIVED:
            complete_route_stop(order, pickup.id, user, skip=False)
            order.refresh_from_db()
            if order.status.code == 'in_transit':
                return order
    return transition_order_to_in_transit(order)
