"""Shared admin pieces for reviewing driver and vehicle documents.

Document photos are passports and licences, so the admin shows them through a
staff-only view that streams the stored file instead of linking to public media.
"""
from __future__ import annotations

import mimetypes

from django.contrib import admin
from django.core.files.storage import default_storage
from django.http import FileResponse, Http404, HttpResponseRedirect
from django.utils.html import format_html, format_html_join

STATUS_LABELS = {
    'not_submitted': ('Не загружены', '#8a8f98'),
    'pending': ('На проверке', '#d97706'),
    'approved': ('Одобрено', '#16a34a'),
    'rejected': ('Отклонено', '#dc2626'),
}

REJECT_REASON_FIELD = 'reject_reason'
BUTTON_STYLE = (
    'color:#fff;border:0;border-radius:4px;padding:10px 18px;margin:0;'
    'font-weight:600;font-size:14px;cursor:pointer;'
)


def status_badge(status: str):
    label, color = STATUS_LABELS.get(status or 'not_submitted', (status, '#8a8f98'))
    return format_html(
        '<span style="display:inline-block;padding:2px 10px;border-radius:12px;'
        'background:{};color:#fff;font-weight:600;white-space:nowrap">{}</span>',
        color,
        label,
    )


def photo_gallery(paths, url_for_index, empty='Фото нет'):
    """Thumbnails that open the full image in a new tab."""
    paths = paths if isinstance(paths, list) else []
    if not paths:
        return format_html('<span style="color:#999">{}</span>', empty)
    return format_html(
        '<div style="display:flex;flex-wrap:wrap;gap:8px">{}</div>',
        format_html_join(
            '',
            '<a href="{0}" target="_blank" rel="noopener" title="Открыть в полном размере">'
            '<img src="{0}" alt="" style="width:180px;height:180px;object-fit:cover;'
            'border:1px solid #ccc;border-radius:6px"></a>',
            ((url_for_index(i),) for i in range(len(paths))),
        ),
    )


def review_buttons(approve_url: str, reject_url: str, status: str):
    """Approve / reject buttons for a change form.

    They sit inside the admin's own <form> and use ``formaction`` so the CSRF
    token is submitted with them; the target views only read the reason field.
    """
    hint = ''
    if status == 'approved':
        hint = 'Уже одобрено. Отклонение снова закроет доступ к ставкам.'
    elif status == 'rejected':
        hint = 'Уже отклонено. Водитель получил уведомление.'
    return format_html(
        '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">'
        '<button type="submit" formaction="{}" formnovalidate style="{}background:#16a34a">Одобрить</button>'
        '<input type="text" name="{}" placeholder="Причина отказа (увидит водитель)" '
        'style="min-width:280px" maxlength="200">'
        '<button type="submit" formaction="{}" formnovalidate style="{}background:#dc2626">Отклонить</button>'
        '</div>'
        '<div class="help" style="margin-top:6px">{}</div>',
        approve_url,
        BUTTON_STYLE,
        REJECT_REASON_FIELD,
        reject_url,
        BUTTON_STYLE,
        hint,
    )


def serve_stored_file(paths, index: int):
    """Stream one stored document photo; ``index`` keeps callers off arbitrary paths."""
    paths = paths if isinstance(paths, list) else []
    if index < 0 or index >= len(paths):
        raise Http404('Файл не найден')
    path = str(paths[index])
    if path.startswith(('http://', 'https://')):
        return HttpResponseRedirect(path)
    if not default_storage.exists(path):
        raise Http404('Файл не найден')
    content_type = mimetypes.guess_type(path)[0] or 'application/octet-stream'
    response = FileResponse(default_storage.open(path, 'rb'), content_type=content_type)
    response['Cache-Control'] = 'private, no-store'
    response['X-Content-Type-Options'] = 'nosniff'
    return response


def reject_reason(request) -> str:
    return (request.POST.get(REJECT_REASON_FIELD) or '').strip()[:200]


class VerificationStatusFilter(admin.SimpleListFilter):
    """Russian labels for the review queue; keeps the ``__exact`` query used in links."""

    title = 'Статус проверки'
    parameter_name = 'verification_status__exact'

    def lookups(self, request, model_admin):
        return [(key, label) for key, (label, _color) in STATUS_LABELS.items()]

    def queryset(self, request, queryset):
        if self.value():
            return queryset.filter(verification_status=self.value())
        return queryset
