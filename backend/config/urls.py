import re

from django.contrib import admin
from django.urls import path, include, re_path
from django.conf import settings
from django.conf.urls.static import static
from django.contrib.staticfiles.urls import staticfiles_urlpatterns
from django.views.static import serve as serve_static_file
from apps.users.sms_views import SendSMSCodeView, VerifySMSView
from apps.users.admin_views import DriverEarningsStatisticsView
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView, SpectacularRedocView
from config.admin import admin_site

from apps.common.health_views import health, ready
from apps.notifications.bot_webhook import TelegramWebhookView

urlpatterns = [
    path('health/', health, name='health'),
    path('ready/', ready, name='ready'),
    path('i18n/', include('django.conf.urls.i18n')),
    path('admin/', admin_site.urls),
    path('api/schema/', SpectacularAPIView.as_view(), name='schema'),
    path('api/docs/', SpectacularSwaggerView.as_view(url_name='schema'), name='swagger-ui'),
    path('api/redoc/', SpectacularRedocView.as_view(url_name='schema'), name='redoc'),
    path('api/auth/', include(('apps.users.urls', 'auth'))),
    path('api/auth/send-sms-code/', SendSMSCodeView.as_view(), name='send-sms-code'),
    path('api/auth/verify-sms/', VerifySMSView.as_view(), name='verify-sms'),
    # vehicles must be registered before api/users/ (prefix include would shadow it)
    path('api/users/vehicles/', include('apps.vehicles.urls')),
    path('api/users/', include(('apps.users.urls', 'users'))),
    path('api/locations/', include('apps.locations.urls')),
    path('api/advertisements/', include('apps.advertisements.urls')),
    path('api/bids/', include('apps.bids.urls')),
    path('api/orders/', include('apps.orders.urls')),
    path('api/news/', include('apps.news.urls')),
    path('api/content/', include('apps.content.urls')),
    path('api/payments/', include('apps.payments.urls')),
    path('api/chats/', include('apps.chats.urls')),
    path('api/moderation/', include('apps.common.moderation_urls')),
    path('api/ratings/', include('apps.ratings.urls')),
    path('api/dispatcher/', include('apps.dispatcher.urls')),
    path('api/updater/', include('apps.updater.urls')),
    path('api/notifications/', include('apps.notifications.urls')),
    path('api/telegram/webhook/', TelegramWebhookView.as_view(), name='telegram-webhook'),
    path('api/subscriptions/', include('apps.subscriptions.urls')),
    path('api/admin/driver-earnings-statistics/', DriverEarningsStatisticsView.as_view(), name='driver-earnings-statistics'),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
    urlpatterns += static(settings.STATIC_URL, document_root=settings.STATIC_ROOT)
    urlpatterns += staticfiles_urlpatterns()
elif getattr(settings, 'SERVE_LOCAL_MEDIA', False) and not getattr(settings, 'AWS_STORAGE_BUCKET_NAME', ''):
    media_prefix = re.escape(settings.MEDIA_URL.lstrip('/'))
    urlpatterns += [
        re_path(
            rf'^{media_prefix}(?P<path>.*)$',
            serve_static_file,
            {'document_root': settings.MEDIA_ROOT},
        ),
    ]
