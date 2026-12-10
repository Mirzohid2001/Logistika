from django.contrib import admin, messages
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.core.exceptions import PermissionDenied
from django.shortcuts import get_object_or_404, redirect
from django.urls import path, reverse
from django.utils.html import format_html, format_html_join
from django.utils.translation import gettext_lazy as _

from apps.common.admin_mixins import OperatorUserMixin
from apps.common.admin_review import (
    photo_gallery,
    reject_reason,
    review_buttons,
    serve_stored_file,
    status_badge,
    VerificationStatusFilter,
)
from config.admin import admin_site
from .models import AccountDeletionRequest, User, DriverDocument, DeviceFcmToken, Company

REVIEW_FIELDSET = (
    'Проверка документов',
    {'fields': ('verification_status_display', 'document_photos_display', 'vehicles_overview', 'verification_actions')},
)
PENDING_DRIVERS_URL = 'admin:users_user_changelist'


@admin.register(User, site=admin_site)
class UserAdmin(OperatorUserMixin, BaseUserAdmin):
    list_display = ['phone', 'first_name', 'last_name', 'verification_badge', 'company_inn', 'email', 'is_driver', 'is_client', 'is_operator', 'is_admin', 'is_dispatcher', 'is_updater', 'is_blocked', 'is_staff', 'referral_code', 'invited_count', 'created_at']
    list_filter = [VerificationStatusFilter, 'is_driver', 'is_client', 'is_operator', 'is_admin', 'is_dispatcher', 'is_updater', 'is_verified', 'is_blocked', 'is_staff', 'is_superuser']
    search_fields = ['phone', 'company_inn', 'first_name', 'last_name', 'email', 'referral_code']
    ordering = ['-created_at']
    actions = ['approve_drivers', 'reject_drivers']

    fieldsets = (
        (None, {'fields': ('phone', 'password')}),
        REVIEW_FIELDSET,
        (_('Personal info'), {'fields': ('first_name', 'last_name', 'email', 'company_inn', 'avatar')}),
        (_('Permissions'), {
            'fields': ('is_active', 'is_staff', 'is_superuser', 'is_driver', 'is_client', 'is_operator', 'is_admin', 'is_dispatcher', 'is_updater', 'is_verified', 'is_blocked', 'groups', 'user_permissions'),
        }),
        (_('Referral'), {'fields': ('referral_code', 'referred_by', 'invited_count')}),
        (_('Important dates'), {'fields': ('last_login', 'date_joined', 'created_at', 'updated_at')}),
    )

    add_fieldsets = (
        (None, {
            'classes': ('wide',),
            'fields': ('phone', 'first_name', 'last_name', 'email', 'password1', 'password2'),
        }),
    )

    readonly_fields = [
        'created_at', 'updated_at', 'last_login', 'date_joined',
        'verification_status_display', 'document_photos_display', 'vehicles_overview', 'verification_actions',
        'referral_code', 'referred_by', 'invited_count',
    ]

    def get_queryset(self, request):
        from django.db.models import Count

        return super().get_queryset(request).annotate(_invited_count=Count('referrals', distinct=True))

    @admin.display(description='Taklif qilganlar', ordering='_invited_count')
    def invited_count(self, obj):
        value = getattr(obj, '_invited_count', None)
        return value if value is not None else obj.referrals.count()

    # ---- document review ----

    @admin.display(description='Проверка', ordering='verification_status')
    def verification_badge(self, obj):
        if not obj.is_driver:
            return '—'
        return status_badge(obj.verification_status)

    @admin.display(description='Статус проверки')
    def verification_status_display(self, obj):
        if not obj or not obj.is_driver:
            return 'Не водитель'
        return status_badge(obj.verification_status)

    @admin.display(description='Фото документов')
    def document_photos_display(self, obj):
        if not obj or not obj.pk:
            return '—'
        return photo_gallery(
            obj.document_photos,
            lambda i: reverse('admin:users_user_document', args=[obj.pk, i]),
            empty='Водитель ещё не загрузил документы',
        )

    @admin.display(description='Машины водителя')
    def vehicles_overview(self, obj):
        if not obj or not obj.pk or not obj.is_driver:
            return '—'
        vehicles = list(obj.vehicles.all().order_by('-created_at'))
        if not vehicles:
            return format_html('<span style="color:#999">{}</span>', 'Машин нет')
        return format_html(
            '<ul style="margin:0;padding-left:0;list-style:none">{}</ul>',
            format_html_join(
                '',
                '<li style="margin-bottom:6px">{} <a href="{}">{} {} ({})</a></li>',
                (
                    (
                        status_badge(v.verification_status),
                        reverse('admin:vehicles_vehicle_change', args=[v.pk]),
                        v.make,
                        v.model,
                        v.number,
                    )
                    for v in vehicles
                ),
            ),
        )

    @admin.display(description='Решение')
    def verification_actions(self, obj):
        if not obj or not obj.pk or not obj.is_driver:
            return '—'
        return review_buttons(
            reverse('admin:users_user_verification_approve', args=[obj.pk]),
            reverse('admin:users_user_verification_reject', args=[obj.pk]),
            obj.verification_status,
        )

    def get_urls(self):
        urls = super().get_urls()
        view = self.admin_site.admin_view
        custom_urls = [
            path('<int:user_id>/verification/approve/', view(self.approve_view), name='users_user_verification_approve'),
            path('<int:user_id>/verification/reject/', view(self.reject_view), name='users_user_verification_reject'),
            path('<int:user_id>/verify/', view(self.approve_view), name='users_user_verify'),
            path('<int:user_id>/documents/<int:index>/', view(self.document_view), name='users_user_document'),
        ]
        return custom_urls + urls

    def _driver_for_review(self, request, user_id):
        driver = get_object_or_404(User, pk=user_id, is_driver=True)
        if not self.has_change_permission(request, driver):
            raise PermissionDenied
        return driver

    @staticmethod
    def _next_pending_redirect():
        return redirect(reverse(PENDING_DRIVERS_URL) + '?verification_status__exact=pending&is_driver__exact=1')

    def document_view(self, request, user_id, index):
        user = get_object_or_404(User, pk=user_id)
        if not self.has_view_permission(request, user):
            raise PermissionDenied
        return serve_stored_file(user.document_photos, index)

    @staticmethod
    def _label(driver):
        return f'{driver.first_name} {driver.last_name}'.strip() or driver.phone

    def approve_view(self, request, user_id):
        from apps.users.verification import mark_driver_verification_approved

        if request.method != 'POST':
            return redirect('admin:users_user_change', user_id)
        driver = self._driver_for_review(request, user_id)
        mark_driver_verification_approved(driver)
        self.log_change(request, driver, 'Документы одобрены')
        messages.success(request, f'{self._label(driver)}: документы одобрены, водитель получил уведомление.')
        return self._next_pending_redirect()

    def reject_view(self, request, user_id):
        from apps.users.verification import mark_driver_verification_rejected

        if request.method != 'POST':
            return redirect('admin:users_user_change', user_id)
        driver = self._driver_for_review(request, user_id)
        reason = reject_reason(request)
        mark_driver_verification_rejected(driver, reason=reason)
        self.log_change(request, driver, f'Документы отклонены. {reason}'.strip())
        messages.warning(request, f'{self._label(driver)}: документы отклонены, водитель получил уведомление.')
        return self._next_pending_redirect()

    @admin.action(description='Одобрить документы выбранных водителей')
    def approve_drivers(self, request, queryset):
        from apps.users.verification import mark_driver_verification_approved

        count = 0
        for driver in queryset.filter(is_driver=True):
            mark_driver_verification_approved(driver)
            self.log_change(request, driver, 'Документы одобрены')
            count += 1
        messages.success(request, f'Одобрено водителей: {count}.')

    @admin.action(description='Отклонить документы выбранных водителей')
    def reject_drivers(self, request, queryset):
        from apps.users.verification import mark_driver_verification_rejected

        count = 0
        for driver in queryset.filter(is_driver=True):
            mark_driver_verification_rejected(driver)
            self.log_change(request, driver, 'Документы отклонены')
            count += 1
        messages.warning(request, f'Отклонено водителей: {count}.')

    def has_add_permission(self, request):
        if request.user.is_authenticated and request.user.is_operator and not request.user.is_admin and not request.user.is_superuser:
            return False
        return super().has_add_permission(request)

    def has_delete_permission(self, request, obj=None):
        if request.user.is_authenticated and request.user.is_operator and not request.user.is_admin and not request.user.is_superuser:
            return False
        return super().has_delete_permission(request, obj)


@admin.register(DriverDocument, site=admin_site)
class DriverDocumentAdmin(admin.ModelAdmin):
    list_display = ['user', 'document_type', 'document_number', 'expires_at', 'is_active', 'reminder_sent_at']
    list_filter = ['document_type', 'is_active', 'expires_at']
    search_fields = ['user__phone', 'document_number']
    readonly_fields = ['created_at', 'updated_at', 'reminder_sent_at']


@admin.register(DeviceFcmToken, site=admin_site)
class DeviceFcmTokenAdmin(admin.ModelAdmin):
    list_display = ['user', 'platform', 'device_id', 'is_active', 'last_seen_at']
    list_filter = ['platform', 'is_active']
    search_fields = ['user__phone', 'device_id', 'token']
    readonly_fields = ['created_at', 'updated_at', 'last_seen_at']


@admin.register(Company, site=admin_site)
class CompanyAdmin(admin.ModelAdmin):
    list_display = ['inn', 'name', 'director_name', 'phone', 'mfo']
    search_fields = ['inn', 'name', 'director_name', 'bank_account']
    readonly_fields = ['created_at', 'updated_at']



@admin.register(AccountDeletionRequest, site=admin_site)
class AccountDeletionRequestAdmin(admin.ModelAdmin):
    list_display = ('id', 'user', 'requested_at', 'blockers', 'account_removed_at', 'completed_at')
    list_filter = ('requested_at', 'account_removed_at', 'completed_at')
    readonly_fields = ('user', 'requested_at', 'blockers', 'account_removed_at', 'completed_at')
    fields = readonly_fields
    actions = ('retry_deletion',)

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    @admin.action(
        permissions=['change'],
        description='Retry selected account deletions after resolving any listed blockers',
    )
    def retry_deletion(self, request, queryset):
        from .account_deletion import retry_account_deletion

        completed = sum(retry_account_deletion(item).completed_at is not None for item in queryset)
        self.message_user(request, f'Completed account deletions: {completed}')
