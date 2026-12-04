from django.contrib import admin

from config.admin import admin_site

from .models import CargoImportAccount, CargoImportSource, ImportedCargoPost


@admin.register(CargoImportAccount, site=admin_site)
class CargoImportAccountAdmin(admin.ModelAdmin):
    # The session is a login secret: never shown or edited here (cargo_import_login sets it).
    fields = ('phone', 'is_enabled', 'logged_in', 'last_run_at', 'last_error', 'updated_at')
    readonly_fields = ('phone', 'logged_in', 'last_run_at', 'last_error', 'updated_at')

    @admin.display(boolean=True, description='Logged in')
    def logged_in(self, obj):
        return bool(obj.session)

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(CargoImportSource, site=admin_site)
class CargoImportSourceAdmin(admin.ModelAdmin):
    list_display = ('username', 'title', 'is_active', 'imported_count', 'skipped_count', 'last_checked_at', 'last_error')
    list_editable = ('is_active',)
    search_fields = ('username', 'title')
    readonly_fields = ('last_message_id', 'last_checked_at', 'imported_count', 'skipped_count', 'last_error', 'created_at')


@admin.register(ImportedCargoPost, site=admin_site)
class ImportedCargoPostAdmin(admin.ModelAdmin):
    list_display = ('source', 'message_id', 'status', 'reason', 'advertisement', 'posted_at')
    list_filter = ('status', 'reason', 'source')
    search_fields = ('text',)
    readonly_fields = [f.name for f in ImportedCargoPost._meta.fields]
    list_select_related = ('source', 'advertisement')

    def has_add_permission(self, request):
        return False
