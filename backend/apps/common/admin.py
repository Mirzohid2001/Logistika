from django.contrib import admin, messages
from django.db import transaction
from django.urls import reverse
from django.utils import timezone
from django.utils.html import format_html

from apps.advertisements.models import Advertisement
from apps.chats.models import Message
from apps.chats.views import _invalidate_chat_list_cache
from apps.notifications.services import create_notification
from apps.orders.services import advertisement_has_active_order
from apps.payments.balances import release_advertisement_reservations
from apps.ratings.models import Rating
from apps.users.models import User
from config.admin import admin_site

from .models import ContentReport


def _delete_media_after_commit(field):
    if field:
        name = field.name
        transaction.on_commit(lambda: field.storage.delete(name), robust=True)


def _remove_report_content(report):
    if report.kind == ContentReport.Kind.MESSAGE:
        message = Message.objects.select_for_update().filter(pk=report.target_id).first()
        if message:
            for field in (message.image, message.file, message.voice):
                _delete_media_after_commit(field)
            Message.objects.filter(pk=message.pk).update(
                is_deleted=True,
                text='',
                image=None,
                file=None,
                voice=None,
                file_name=None,
                file_size=None,
                location_lat=None,
                location_lng=None,
                location_address=None,
                contact_name=None,
                contact_phone=None,
                reactions={},
            )
            transaction.on_commit(lambda: _invalidate_chat_list_cache(message.chat), robust=True)
    elif report.kind == ContentReport.Kind.REVIEW:
        Rating.objects.filter(pk=report.target_id).update(comment='')
    else:
        listing = Advertisement.objects.select_for_update().filter(pk=report.target_id).first()
        if listing and not listing.moderation_removed:
            if not advertisement_has_active_order(listing.pk):
                release_advertisement_reservations(listing, reason='Listing removed by moderation')
            _delete_media_after_commit(listing.photo)
            Advertisement.objects.filter(pk=listing.pk).update(
                moderation_removed=True,
                is_closed=True,
                title_en='Listing removed',
                title_ru='Объявление снято',
                title_uz="E'lon olib tashlandi",
                description_en='',
                description_ru='',
                description_uz='',
                special_requirements=[],
                photo=None,
            )


def _notify_reporter(report):
    create_notification(
        user=report.reporter,
        notification_type='system',
        title='Shikoyat ko‘rib chiqildi',
        message=(
            'Tekshiruv yakunlandi. Qoidabuzarlik aniqlanmadi.'
            if report.status == ContentReport.Status.DISMISSED else
            'Tekshiruv yakunlandi. Qoidani buzgan kontent olib tashlandi.'
        ),
    )


@admin.register(ContentReport, site=admin_site)
class ContentReportAdmin(admin.ModelAdmin):
    list_display = ('id', 'kind', 'target_id', 'status', 'reporter', 'author', 'created_at', 'resolved_at')
    list_filter = ('status', 'kind', 'created_at')
    search_fields = ('target_id', 'excerpt', 'reporter__phone', 'author__phone')
    list_select_related = ('reporter', 'author')
    readonly_fields = (
        'reporter', 'author', 'kind', 'target_id', 'target_record', 'excerpt',
        'status', 'created_at', 'resolved_at', 'resolved_by',
    )
    actions = ('dismiss_reports', 'remove_content', 'remove_content_and_block_accounts')

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    @admin.display(description='Reported record')
    def target_record(self, report):
        model = {
            ContentReport.Kind.MESSAGE: Message,
            ContentReport.Kind.REVIEW: Rating,
            ContentReport.Kind.LISTING: Advertisement,
        }[report.kind]
        return format_html(
            '<a href="{}">{} #{}</a>',
            reverse(f'{self.admin_site.name}:{model._meta.app_label}_{model._meta.model_name}_change',
                    args=[report.target_id]),
            report.get_kind_display(),
            report.target_id,
        )

    def _resolve(self, request, queryset, outcome):
        count = 0
        for report_id in queryset.filter(status=ContentReport.Status.PENDING).values_list('pk', flat=True):
            with transaction.atomic():
                report = ContentReport.objects.select_for_update().get(pk=report_id)
                if report.status != ContentReport.Status.PENDING:
                    continue
                report.status = outcome
                if outcome != ContentReport.Status.DISMISSED:
                    _remove_report_content(report)
                if outcome == ContentReport.Status.ACCOUNT_BLOCKED:
                    if report.author_id:
                        User.objects.filter(pk=report.author_id).update(is_blocked=True)
                    else:
                        report.status = ContentReport.Status.REMOVED
                report.resolved_by = request.user
                report.resolved_at = timezone.now()
                report.save(update_fields=['status', 'resolved_by', 'resolved_at'])
                transaction.on_commit(lambda resolved=report: _notify_reporter(resolved), robust=True)
                count += 1
        self.message_user(request, f'Resolved {count} content report(s).', messages.SUCCESS)

    @admin.action(description='Dismiss and notify reporter')
    def dismiss_reports(self, request, queryset):
        self._resolve(request, queryset, ContentReport.Status.DISMISSED)

    @admin.action(description='Remove content and notify reporter')
    def remove_content(self, request, queryset):
        self._resolve(request, queryset, ContentReport.Status.REMOVED)

    @admin.action(description='Remove content, block author account and notify reporter')
    def remove_content_and_block_accounts(self, request, queryset):
        self._resolve(request, queryset, ContentReport.Status.ACCOUNT_BLOCKED)
