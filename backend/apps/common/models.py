from django.conf import settings
from django.db import models


class IdempotentRequest(models.Model):
    """Stores the first successful response for a client Idempotency-Key."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='idempotent_requests',
    )
    key = models.CharField(max_length=128)
    path = models.CharField(max_length=255, blank=True, default='')
    response_status = models.PositiveSmallIntegerField()
    response_body = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'idempotent_requests'
        constraints = [
            models.UniqueConstraint(fields=['user', 'key'], name='unique_user_idempotency_key'),
        ]
        indexes = [
            models.Index(fields=['user', 'created_at'], name='idempotent_user_created_idx'),
        ]

    def __str__(self):
        return f'{self.user_id}:{self.key} -> {self.response_status}'


class UserBlock(models.Model):
    blocker = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='user_blocks')
    blocked = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='blocked_by_users')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=('blocker', 'blocked'), name='unique_moderation_user_block'),
            models.CheckConstraint(condition=~models.Q(blocker=models.F('blocked')), name='moderation_block_distinct_users'),
        ]


class ContentReport(models.Model):
    class Kind(models.TextChoices):
        MESSAGE = 'message', 'Chat message'
        REVIEW = 'review', 'Review'
        LISTING = 'listing', 'Freight listing'

    class Status(models.TextChoices):
        PENDING = 'pending', 'Pending'
        DISMISSED = 'dismissed', 'Dismissed'
        REMOVED = 'removed', 'Content removed'
        ACCOUNT_BLOCKED = 'account_blocked', 'Content removed and account blocked'

    reporter = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='content_reports',
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+',
    )
    kind = models.CharField(max_length=12, choices=Kind.choices)
    target_id = models.PositiveBigIntegerField()
    excerpt = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+',
    )

    class Meta:
        ordering = ('created_at', 'id')
        constraints = [
            models.UniqueConstraint(fields=('reporter', 'kind', 'target_id'), name='unique_moderation_report_target'),
        ]

    def __str__(self):
        return f'{self.get_kind_display()} #{self.target_id}'
