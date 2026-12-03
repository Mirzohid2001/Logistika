import json
import time
from unittest.mock import AsyncMock, patch

from asgiref.sync import async_to_sync
from django.test import SimpleTestCase

from apps.dispatcher.consumers import (
    DispatcherTrackingConsumer,
    OrderTrackingConsumer,
    PublicOrderTrackingConsumer,
)


class LocationConsumerPayloadTests(SimpleTestCase):
    def _assert_motion_payload(self, consumer_class):
        consumer = consumer_class()
        consumer.send = AsyncMock()
        event = {
            'type': 'location_update',
            'order_id': 7,
            'driver_id': 11,
            'lat': 41.3,
            'lng': 69.24,
            'speed_mps': 12.5,
            'heading': 91.0,
            'raw_lat': 41.3002,
            'raw_lng': 69.2402,
            'snapped': True,
            'route_offset_meters': 4.2,
            'route_progress_m': 230.0,
            'updated_at': '2026-08-25T10:00:00Z',
            'status_code': 'in_transit',
            'tracking_summary': {},
            'estimated_eta_minutes': 12,
            'driver_last_seen_at': '2026-08-25T10:00:00Z',
            'driver_app_state': 'foreground',
            'driver_presence': {'status': 'online'},
        }

        async_to_sync(consumer.location_update)(event)

        consumer.send.assert_awaited_once()
        payload = json.loads(consumer.send.await_args.kwargs['text_data'])
        self.assertEqual(payload['speed_mps'], 12.5)
        self.assertEqual(payload['heading'], 91.0)
        self.assertTrue(payload['snapped'])
        self.assertEqual(payload['route_progress_m'], 230.0)
        self.assertEqual(payload['route_offset_meters'], 4.2)

    def test_dispatcher_consumer_forwards_motion_fields(self):
        self._assert_motion_payload(DispatcherTrackingConsumer)

    def test_order_consumer_forwards_motion_fields(self):
        self._assert_motion_payload(OrderTrackingConsumer)

    def test_order_consumer_forwards_payment_and_pod_events(self):
        consumer = OrderTrackingConsumer()
        consumer.send = AsyncMock()
        cases = [
            (
                'order_client_payment_reported',
                {
                    'type': 'order_client_payment_reported',
                    'order_id': 7,
                    'client_paid_reported': True,
                    'client_paid_reported_at': '2026-08-25T10:00:00Z',
                    'updated_at': '2026-08-25T10:00:00Z',
                },
            ),
            (
                'order_pod_submitted',
                {
                    'type': 'order_pod_submitted',
                    'order_id': 7,
                    'has_proof_of_delivery': True,
                    'updated_at': '2026-08-25T10:00:00Z',
                },
            ),
            (
                'order_delivery_confirmed',
                {
                    'type': 'order_delivery_confirmed',
                    'order_id': 7,
                    'client_delivery_confirmed': True,
                    'client_delivery_confirmed_at': '2026-08-25T10:01:00Z',
                    'updated_at': '2026-08-25T10:01:00Z',
                },
            ),
        ]
        for method_name, event in cases:
            consumer.send.reset_mock()
            async_to_sync(getattr(consumer, method_name))(event)
            payload = json.loads(consumer.send.await_args.kwargs['text_data'])
            self.assertEqual(payload['type'], event['type'])
            self.assertEqual(payload['order_id'], 7)

    def test_public_consumer_strips_private_location_fields(self):
        consumer = PublicOrderTrackingConsumer()
        consumer.token = '11111111-2222-3333-4444-555555555555'
        consumer._share_ok_until = time.monotonic() + 60
        consumer.send = AsyncMock()
        consumer.close = AsyncMock()
        event = {
            'type': 'location_update',
            'order_id': 7,
            'driver_id': 11,
            'lat': 41.3,
            'lng': 69.24,
            'speed_mps': 12.5,
            'heading': 91.0,
            'raw_lat': 41.3002,
            'raw_lng': 69.2402,
            'snapped': True,
            'tracking_summary': {'secret': True},
            'updated_at': '2026-08-25T10:00:00Z',
            'status_code': 'in_transit',
            'estimated_eta_minutes': 12,
            'driver_last_seen_at': '2026-08-25T10:00:00Z',
            'driver_app_state': 'foreground',
            'driver_presence': {'status': 'online'},
        }
        async_to_sync(consumer.location_update)(event)
        payload = json.loads(consumer.send.await_args.kwargs['text_data'])
        self.assertEqual(payload['type'], 'location_update')
        self.assertEqual(payload['lat'], 41.3)
        self.assertNotIn('driver_id', payload)
        self.assertNotIn('tracking_summary', payload)
        self.assertNotIn('driver_presence', payload)
        self.assertNotIn('raw_lat', payload)

    def test_public_consumer_ignores_internal_alerts(self):
        consumer = PublicOrderTrackingConsumer()
        consumer.send = AsyncMock()
        async_to_sync(consumer.stop_alert)({'type': 'stop_alert', 'order_id': 7})
        async_to_sync(consumer.driver_sos)({'type': 'driver_sos', 'order_id': 7, 'driver_id': 1})
        consumer.send.assert_not_awaited()

    def test_public_consumer_closes_when_share_expires(self):
        consumer = PublicOrderTrackingConsumer()
        consumer.token = '11111111-2222-3333-4444-555555555555'
        consumer._share_ok_until = 0
        consumer.send = AsyncMock()
        consumer.close = AsyncMock()
        with patch(
            'apps.orders.share_tracking.resolve_public_share_order_id',
            return_value=None,
        ):
            async_to_sync(consumer.location_update)({
                'type': 'location_update',
                'order_id': 7,
                'lat': 41.3,
                'lng': 69.24,
            })
        consumer.send.assert_not_awaited()
        consumer.close.assert_awaited()
