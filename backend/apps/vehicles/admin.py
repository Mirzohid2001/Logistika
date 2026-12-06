from django.contrib import admin, messages
from django.core.exceptions import PermissionDenied
from django.shortcuts import get_object_or_404, redirect
from django.urls import path, reverse
from django.utils.html import format_html, format_html_join

from apps.common.admin_mixins import OperatorMixin
from apps.common.admin_review import (
    photo_gallery,
    reject_reason,
    review_buttons,
    serve_stored_file,
    status_badge,
    VerificationStatusFilter,
)
from config.admin import admin_site
from .models import Vehicle, VehiclePhoto


class VehiclePhotoInline(admin.TabularInline):
    model = VehiclePhoto
    extra = 0
    fields = ['image', 'position']
    verbose_name = 'Фото'
    verbose_name_plural = 'Фото машины (ракурсы)'


@admin.register(Vehicle, site=admin_site)
class VehicleAdmin(OperatorMixin, admin.ModelAdmin):
    list_display = ['number', 'make', 'model', 'user', 'verification_badge', 'body_type', 'load_capacity', 'cargo_volume', 'photo_thumb', 'created_at']
    list_filter = [VerificationStatusFilter, 'body_type', 'created_at', 'make']
    search_fields = ['number', 'make', 'model', 'user__phone', 'user__first_name', 'user__last_name']
    list_select_related = ['user']
    inlines = [VehiclePhotoInline]
    actions = ['approve_vehicles', 'reject_vehicles']
    readonly_fields = [
        'created_at', 'updated_at', 'verification_status_display', 'photo_display',
        'document_photos_display', 'driver_link', 'verification_actions',
    ]

    fieldsets = (
        ('Проверка', {
            'fields': ('verification_status_display', 'driver_link', 'photo_display', 'document_photos_display', 'verification_actions'),
        }),
        ('Asosiy ma\'lumotlar', {
            'fields': ('user', 'make', 'model', 'number')
        }),
        ('Texnik xususiyatlar', {
            'fields': ('body_type', 'load_capacity', 'cargo_volume', 'has_adr', 'is_reefer', 'is_heavy_haul')
        }),
        ('Vaqt', {
            'fields': ('created_at', 'updated_at')
        }),
    )

    def save_related(self, request, form, formsets, change):
        super().save_related(request, form, formsets, change)
        from .serializers import sync_cover_photo

        sync_cover_photo(form.instance)

    @admin.display(description='Проверка', ordering='verification_status')
    def verification_badge(self, obj):
        return status_badge(obj.verification_status)

    @admin.display(description='Статус проверки')
    def verification_status_display(self, obj):
        return status_badge(obj.verification_status) if obj and obj.pk else '—'

    @admin.display(description='Фото')
    def photo_thumb(self, obj):
        if obj.photo:
            return format_html('<img src="{}" style="width:48px;height:48px;object-fit:cover;border-radius:4px" />', obj.photo.url)
        return '—'

    @admin.display(description='Фото машины')
    def photo_display(self, obj):
        if not obj or not obj.pk:
            return '—'
        photos = list(obj.photos.all())
        urls = [p.image.url for p in photos] or ([obj.photo.url] if obj.photo else [])
        if not urls:
            return format_html('<span style="color:#999">{}</span>', 'Фото нет')
        return format_html(
            '<div style="display:flex;flex-wrap:wrap;gap:8px">{}</div>',
            format_html_join(
                '',
                '<a href="{0}" target="_blank" rel="noopener"><img src="{0}" alt="" style="width:180px;height:180px;'
                'object-fit:cover;border:1px solid #ccc;border-radius:6px"></a>',
                ((url,) for url in urls),
            ),
        )

    @admin.display(description='Документы машины')
    def document_photos_display(self, obj):
        if not obj or not obj.pk:
            return '—'
        return photo_gallery(
            obj.document_photos,
            lambda i: reverse('admin:vehicles_vehicle_document', args=[obj.pk, i]),
            empty='Документы не загружены',
        )

    @admin.display(description='Водитель')
    def driver_link(self, obj):
        if not obj or not obj.user_id:
            return '—'
        driver = obj.user
        name = f'{driver.first_name} {driver.last_name}'.strip() or driver.phone
        return format_html(
            '<a href="{}">{} ({})</a> {}',
            reverse('admin:users_user_change', args=[driver.pk]),
            name,
            driver.phone,
            status_badge(driver.verification_status),
        )

    @admin.display(description='Решение')
    def verification_actions(self, obj):
        if not obj or not obj.pk:
            return '—'
        return review_buttons(
            reverse('admin:vehicles_vehicle_verification_approve', args=[obj.pk]),
            reverse('admin:vehicles_vehicle_verification_reject', args=[obj.pk]),
            obj.verification_status,
        )

    def get_urls(self):
        view = self.admin_site.admin_view
        return [
            path('<int:vehicle_id>/verification/approve/', view(self.approve_view), name='vehicles_vehicle_verification_approve'),
            path('<int:vehicle_id>/verification/reject/', view(self.reject_view), name='vehicles_vehicle_verification_reject'),
            path('<int:vehicle_id>/documents/<int:index>/', view(self.document_view), name='vehicles_vehicle_document'),
        ] + super().get_urls()

    def _vehicle_for_review(self, request, vehicle_id):
        vehicle = get_object_or_404(Vehicle.objects.select_related('user'), pk=vehicle_id)
        if not self.has_change_permission(request, vehicle):
            raise PermissionDenied
        return vehicle

    @staticmethod
    def _next_pending_redirect():
        return redirect(reverse('admin:vehicles_vehicle_changelist') + '?verification_status__exact=pending')

    def document_view(self, request, vehicle_id, index):
        vehicle = get_object_or_404(Vehicle, pk=vehicle_id)
        if not self.has_view_permission(request, vehicle):
            raise PermissionDenied
        return serve_stored_file(vehicle.document_photos, index)

    def approve_view(self, request, vehicle_id):
        from apps.users.verification import mark_vehicle_verification_approved

        if request.method != 'POST':
            return redirect('admin:vehicles_vehicle_change', vehicle_id)
        vehicle = self._vehicle_for_review(request, vehicle_id)
        mark_vehicle_verification_approved(vehicle)
        self.log_change(request, vehicle, 'Машина одобрена')
        messages.success(request, f'{vehicle.number}: машина одобрена, водитель получил уведомление.')
        return self._next_pending_redirect()

    def reject_view(self, request, vehicle_id):
        from apps.users.verification import mark_vehicle_verification_rejected

        if request.method != 'POST':
            return redirect('admin:vehicles_vehicle_change', vehicle_id)
        vehicle = self._vehicle_for_review(request, vehicle_id)
        reason = reject_reason(request)
        mark_vehicle_verification_rejected(vehicle, reason=reason)
        self.log_change(request, vehicle, f'Машина отклонена. {reason}'.strip())
        messages.warning(request, f'{vehicle.number}: машина отклонена, водитель получил уведомление.')
        return self._next_pending_redirect()

    @admin.action(description='Одобрить выбранные машины')
    def approve_vehicles(self, request, queryset):
        from apps.users.verification import mark_vehicle_verification_approved

        count = 0
        for vehicle in queryset.select_related('user'):
            mark_vehicle_verification_approved(vehicle)
            self.log_change(request, vehicle, 'Машина одобрена')
            count += 1
        messages.success(request, f'Одобрено машин: {count}.')

    @admin.action(description='Отклонить выбранные машины')
    def reject_vehicles(self, request, queryset):
        from apps.users.verification import mark_vehicle_verification_rejected

        count = 0
        for vehicle in queryset.select_related('user'):
            mark_vehicle_verification_rejected(vehicle)
            self.log_change(request, vehicle, 'Машина отклонена')
            count += 1
        messages.warning(request, f'Отклонено машин: {count}.')
