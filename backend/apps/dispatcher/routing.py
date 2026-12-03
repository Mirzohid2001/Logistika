from django.urls import re_path
from . import consumers

websocket_urlpatterns = [
    re_path(r'ws/dispatcher/tracking/$', consumers.DispatcherTrackingConsumer.as_asgi()),
    re_path(r'ws/orders/(?P<order_id>\d+)/tracking/$', consumers.OrderTrackingConsumer.as_asgi()),
    re_path(
        r'ws/orders/share/(?P<token>[0-9a-fA-F-]{36})/tracking/$',
        consumers.PublicOrderTrackingConsumer.as_asgi(),
    ),
]
