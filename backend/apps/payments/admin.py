from decimal import InvalidOperation

from django import forms
from django.contrib import admin, messages
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import path, reverse
from django.utils import timezone
from django.utils.html import format_html

from apps.common.admin_mixins import OperatorMixin
from config.admin import admin_site
from .models import (
    AccountBalance,
    BalanceExchangeRateSettings,
    BalanceEntry,
    BalanceReservation,
    LedgerEntry,
    OrderCompletionFee,
    OrderCompletionFeeSettings,
    OrderEscrow,
    Payment,
    PaymentHistory,
    Wallet,
)


class ReadOnlyFinanceMixin:
    """Posted money records are view-only; corrections go through audited helpers."""

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def get_readonly_fields(self, request, obj=None):
        model_fields = [field.name for field in self.model._meta.fields]
        extra = list(super().get_readonly_fields(request, obj) or [])
        return list(dict.fromkeys([*model_fields, *extra]))


class BalanceAdjustmentForm(forms.Form):
    available_delta = forms.DecimalField(
        max_digits=14,
        decimal_places=2,
        help_text='Musbat — kredit, manfiy — debit',
    )
    reason = forms.CharField(
        min_length=3,
        max_length=255,
        widget=forms.Textarea(attrs={'rows': 3}),
    )
    related_payment_id = forms.IntegerField(required=False, min_value=1)
    related_order_id = forms.IntegerField(required=False, min_value=1)
    related_entry_id = forms.IntegerField(
        required=False,
        min_value=1,
        help_text='Tuzatilayotgan asl yozuv ID (ixtiyoriy)',
    )


@admin.register(BalanceExchangeRateSettings, site=admin_site)
class BalanceExchangeRateSettingsAdmin(OperatorMixin, admin.ModelAdmin):
    fields = ['usd_to_uzs', 'updated_at']
    readonly_fields = ['updated_at']

    def has_add_permission(self, request):
        return not BalanceExchangeRateSettings.objects.exists() and super().has_add_permission(request)

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(AccountBalance, site=admin_site)
class AccountBalanceAdmin(OperatorMixin, ReadOnlyFinanceMixin, admin.ModelAdmin):
    list_display = ['id', 'user', 'balance_type', 'currency', 'available', 'reserved', 'adjust_link', 'updated_at']
    list_filter = ['balance_type']
    search_fields = ['user__phone', 'user__first_name', 'user__last_name']
    readonly_fields = ['user', 'balance_type', 'currency', 'available', 'reserved', 'created_at', 'updated_at', 'adjust_link']

    def adjust_link(self, obj):
        if not obj or not obj.pk:
            return '—'
        url = reverse('admin:payments_accountbalance_adjust', args=[obj.pk])
        return format_html('<a class="button" href="{}">Tuzatish</a>', url)

    adjust_link.short_description = 'Tuzatish'

    def get_urls(self):
        urls = super().get_urls()
        custom = [
            path(
                '<path:object_id>/adjust/',
                self.admin_site.admin_view(self.adjust_view),
                name='payments_accountbalance_adjust',
            ),
        ]
        return custom + urls

    def adjust_view(self, request, object_id):
        balance = get_object_or_404(AccountBalance, pk=object_id)
        if not self.has_view_permission(request, balance):
            from django.core.exceptions import PermissionDenied
            raise PermissionDenied

        form = BalanceAdjustmentForm(request.POST or None)
        if request.method == 'POST' and form.is_valid():
            from apps.orders.models import Order
            from apps.payments.balances import admin_adjust_account_balance

            related_payment = None
            related_order = None
            payment_id = form.cleaned_data.get('related_payment_id')
            order_id = form.cleaned_data.get('related_order_id')
            if payment_id:
                related_payment = Payment.objects.filter(pk=payment_id).first()
                if related_payment is None:
                    form.add_error('related_payment_id', 'Payment topilmadi')
            if order_id:
                related_order = Order.objects.filter(pk=order_id).first()
                if related_order is None:
                    form.add_error('related_order_id', 'Order topilmadi')

            if not form.errors:
                try:
                    entry = admin_adjust_account_balance(
                        user=balance.user,
                        balance_type=balance.balance_type,
                        available_delta=form.cleaned_data['available_delta'],
                        actor=request.user,
                        reason=form.cleaned_data['reason'],
                        related_payment=related_payment,
                        related_order=related_order,
                        related_entry_id=form.cleaned_data.get('related_entry_id'),
                    )
                except (ValueError, InvalidOperation) as exc:
                    form.add_error(None, str(exc))
                else:
                    self.message_user(
                        request,
                        f'Balans tuzatildi: {entry.available_delta} ({entry.idempotency_key})',
                        messages.SUCCESS,
                    )
                    return redirect(
                        reverse('admin:payments_accountbalance_change', args=[balance.pk])
                    )

        context = {
            **self.admin_site.each_context(request),
            'opts': self.model._meta,
            'title': f'Balans tuzatish #{balance.pk}',
            'balance': balance,
            'form': form,
            'original': balance,
        }
        return render(request, 'admin/payments/accountbalance_adjust.html', context)


@admin.register(BalanceReservation, site=admin_site)
class BalanceReservationAdmin(OperatorMixin, ReadOnlyFinanceMixin, admin.ModelAdmin):
    list_display = [
        'id', 'purpose', 'user', 'advertisement', 'order', 'amount', 'currency',
        'balance_amount', 'status',
    ]
    list_filter = ['purpose', 'status', 'currency']
    search_fields = ['user__phone', 'advertisement__id', 'order__id']


@admin.register(BalanceEntry, site=admin_site)
class BalanceEntryAdmin(OperatorMixin, ReadOnlyFinanceMixin, admin.ModelAdmin):
    list_display = ['id', 'entry_type', 'user', 'amount', 'available_delta', 'reserved_delta', 'created_at']
    list_filter = ['entry_type', 'balance__currency', 'created_at']
    search_fields = ['user__phone', 'idempotency_key', 'note']


@admin.register(Payment, site=admin_site)
class PaymentAdmin(OperatorMixin, ReadOnlyFinanceMixin, admin.ModelAdmin):
    list_display = ['id', 'user', 'order', 'completion_fee', 'amount', 'currency', 'payment_method', 'payment_status', 'created_at']
    list_filter = ['payment_method', 'payment_status', 'created_at', 'currency']
    search_fields = ['user__phone', 'transaction_id', 'user__first_name', 'user__last_name']
    actions = ['finalize_selected_payments']

    fieldsets = (
        ('Asosiy ma\'lumotlar', {
            'fields': ('user', 'order', 'completion_fee', 'amount', 'currency')
        }),
        ('To\'lov ma\'lumotlari', {
            'fields': ('payment_method', 'payment_status', 'transaction_id')
        }),
        ('Gateway javob', {
            'fields': ('gateway_response',)
        }),
        ('Vaqt', {
            'fields': ('created_at', 'updated_at', 'paid_at', 'refunded_at', 'refund_amount', 'refund_reason')
        }),
    )

    @admin.action(description='Tanlangan to\'lovlarni settlement orqali yakunlash')
    def finalize_selected_payments(self, request, queryset):
        from django.db import transaction

        from apps.payments.order_payment import mark_payment_completed

        completed = 0
        skipped = 0
        for payment in queryset.order_by('id'):
            if payment.payment_status not in ('pending', 'processing', 'failed'):
                skipped += 1
                continue
            with transaction.atomic():
                mark_payment_completed(payment)
            completed += 1
        self.message_user(
            request,
            f'{completed} ta to\'lov yakunlandi, {skipped} tasi o\'tkazib yuborildi.',
            messages.SUCCESS if completed else messages.WARNING,
        )


@admin.register(Wallet, site=admin_site)
class WalletAdmin(OperatorMixin, ReadOnlyFinanceMixin, admin.ModelAdmin):
    list_display = ['id', 'user', 'available', 'held', 'legacy_seeded', 'adjust_link', 'updated_at']
    search_fields = ['user__phone']
    readonly_fields = ['user', 'available', 'held', 'legacy_seeded', 'created_at', 'updated_at', 'adjust_link']

    def adjust_link(self, obj):
        if not obj or not obj.pk:
            return '—'
        url = reverse('admin:payments_wallet_adjust', args=[obj.pk])
        return format_html('<a class="button" href="{}">Tuzatish</a>', url)

    adjust_link.short_description = 'Tuzatish'

    def get_urls(self):
        urls = super().get_urls()
        custom = [
            path(
                '<path:object_id>/adjust/',
                self.admin_site.admin_view(self.adjust_view),
                name='payments_wallet_adjust',
            ),
        ]
        return custom + urls

    def adjust_view(self, request, object_id):
        wallet = get_object_or_404(Wallet, pk=object_id)
        if not self.has_view_permission(request, wallet):
            from django.core.exceptions import PermissionDenied
            raise PermissionDenied

        form = BalanceAdjustmentForm(request.POST or None)
        if request.method == 'POST' and form.is_valid():
            from apps.orders.models import Order
            from apps.payments.ledger import admin_adjust_wallet

            related_payment = None
            related_order = None
            payment_id = form.cleaned_data.get('related_payment_id')
            order_id = form.cleaned_data.get('related_order_id')
            if payment_id:
                related_payment = Payment.objects.filter(pk=payment_id).first()
                if related_payment is None:
                    form.add_error('related_payment_id', 'Payment topilmadi')
            if order_id:
                related_order = Order.objects.filter(pk=order_id).first()
                if related_order is None:
                    form.add_error('related_order_id', 'Order topilmadi')

            if not form.errors:
                try:
                    entry = admin_adjust_wallet(
                        wallet.user,
                        form.cleaned_data['available_delta'],
                        actor=request.user,
                        reason=form.cleaned_data['reason'],
                        related_payment=related_payment,
                        related_order=related_order,
                        related_entry_id=form.cleaned_data.get('related_entry_id'),
                    )
                except (ValueError, InvalidOperation) as exc:
                    form.add_error(None, str(exc))
                else:
                    self.message_user(
                        request,
                        f'Hamyon tuzatildi: {entry.available_delta if entry else 0}',
                        messages.SUCCESS,
                    )
                    return redirect(reverse('admin:payments_wallet_change', args=[wallet.pk]))

        context = {
            **self.admin_site.each_context(request),
            'opts': self.model._meta,
            'title': f'Hamyon tuzatish #{wallet.pk}',
            'wallet': wallet,
            'form': form,
            'original': wallet,
        }
        return render(request, 'admin/payments/wallet_adjust.html', context)


@admin.register(LedgerEntry, site=admin_site)
class LedgerEntryAdmin(OperatorMixin, ReadOnlyFinanceMixin, admin.ModelAdmin):
    list_display = ['id', 'entry_type', 'user', 'order', 'amount', 'available_delta', 'held_delta', 'created_at']
    list_filter = ['entry_type', 'created_at']
    search_fields = ['idempotency_key', 'user__phone', 'note']


@admin.register(OrderEscrow, site=admin_site)
class OrderEscrowAdmin(OperatorMixin, ReadOnlyFinanceMixin, admin.ModelAdmin):
    list_display = ['id', 'order', 'status', 'funded_amount', 'released_to_driver', 'commission_amount', 'refunded_amount']
    list_filter = ['status']


@admin.register(PaymentHistory, site=admin_site)
class PaymentHistoryAdmin(OperatorMixin, ReadOnlyFinanceMixin, admin.ModelAdmin):
    list_display = ['payment', 'status', 'status_new', 'created_at']
    list_filter = ['status', 'status_new', 'created_at']
    search_fields = ['payment__id', 'payment__transaction_id']


@admin.register(OrderCompletionFeeSettings, site=admin_site)
class OrderCompletionFeeSettingsAdmin(OperatorMixin, admin.ModelAdmin):
    fieldsets = (
        ('Oldindan to\'lanadigan komissiya', {
            'fields': ('is_enabled', 'currency', 'updated_at'),
        }),
        ('Mijoz uchun (har bir buyurtma)', {
            'fields': ('client_fee_enabled', 'client_fee_amount'),
        }),
        ('Haydovchi uchun (har bir buyurtma)', {
            'fields': ('driver_fee_enabled', 'driver_fee_amount'),
        }),
    )
    readonly_fields = ['updated_at']

    def has_add_permission(self, request):
        return not OrderCompletionFeeSettings.objects.exists() and super().has_add_permission(request)

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(OrderCompletionFee, site=admin_site)
class OrderCompletionFeeAdmin(OperatorMixin, admin.ModelAdmin):
    list_display = [
        'id', 'order', 'user', 'role', 'amount', 'currency', 'status', 'paid_payment', 'created_at',
    ]
    list_filter = ['status', 'role', 'currency', 'created_at']
    search_fields = ['user__phone', 'user__first_name', 'user__last_name', 'order__id']
    readonly_fields = [
        'order', 'user', 'role', 'amount', 'currency', 'status', 'paid_payment',
        'paid_at', 'waived_at', 'created_at', 'updated_at',
    ]
    actions = ['waive_selected_fees']

    @admin.action(description='Tanlangan kutilayotgan xizmat to\'lovlarini bekor qilish')
    def waive_selected_fees(self, request, queryset):
        updated = queryset.filter(status=OrderCompletionFee.STATUS_PENDING).update(
            status=OrderCompletionFee.STATUS_WAIVED,
            waived_at=timezone.now(),
            updated_at=timezone.now(),
        )
        self.message_user(request, f'{updated} ta xizmat to\'lovi bekor qilindi.')

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
