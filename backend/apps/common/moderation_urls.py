from django.urls import path

from .moderation_views import ContentReportView

urlpatterns = [
    path('reports/', ContentReportView.as_view(), name='content-report'),
]
